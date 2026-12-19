import { hmacSha256, timingSafeEqual, toBase64Url } from '../shared/crypto'
import { tzOffset } from '../shared/time'
import type { SearchConsoleStatus, SearchReport } from '../shared/types'
import { AnalytikError, type Context } from './context'
import type { SearchConsoleConfig } from './search-console-config'
import type { SiteRecord } from './sites'

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const API_URL = 'https://www.googleapis.com/webmasters/v3/sites'
const SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly'
const STATE_TTL = 10 * 60_000
const TIMEOUT = 10_000
const ROWS = 250

const encoder = new TextEncoder()

function config(ctx: Context): SearchConsoleConfig {
  if (!ctx.searchConsole) throw new AnalytikError('not found', 404)
  return ctx.searchConsole
}

const toBase64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes))
const fromBase64 = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
const fromBase64Url = (text: string): Uint8Array<ArrayBuffer> => fromBase64(text.replace(/-/g, '+').replace(/_/g, '/'))

/** AES-GCM with a key derived from the server's secret, so a copy of the database alone reads nothing. */
async function tokenKey(secret: string): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(`analytik-search-console:${secret}`))
  return crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['encrypt', 'decrypt'])
}

async function encrypt(ctx: Context, text: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await tokenKey(config(ctx).secret)
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoder.encode(text))
  return `${toBase64(iv)}.${toBase64(new Uint8Array(sealed))}`
}

async function decrypt(ctx: Context, stored: string): Promise<string> {
  const [iv = '', sealed = ''] = stored.split('.')
  try {
    const key = await tokenKey(config(ctx).secret)
    const opened = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(iv) }, key, fromBase64(sealed))
    return new TextDecoder().decode(opened)
  } catch {
    // The secret was changed since the site was linked.
    throw new AnalytikError('the stored Google token cannot be read; connect the site again', 409)
  }
}

const sign = async (secret: string, value: string): Promise<string> =>
  toBase64Url(await hmacSha256(secret, `search-console-state:${value}`))

interface State {
  site: string
  until: number
  /** Where to send the browser afterwards. */
  back: string | null
  redirect: string
}

/** The address of Google's consent page. The state names the site and is signed, so the callback needs no session. */
export async function connectUrl(ctx: Context, siteId: string, redirect: string, back: string | null): Promise<string> {
  const { clientId, secret } = config(ctx)
  const state: State = { site: siteId, until: ctx.now() + STATE_TTL, back, redirect }
  const value = toBase64Url(encoder.encode(JSON.stringify(state)))
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirect,
    response_type: 'code',
    scope: SCOPE,
    // Both are needed for Google to hand out a refresh token every time.
    access_type: 'offline',
    prompt: 'consent',
    state: `${value}.${await sign(secret, value)}`,
  })
  return `${AUTH_URL}?${params.toString()}`
}

export async function readState(ctx: Context, state: string): Promise<State> {
  const [value = '', signature = ''] = state.split('.')
  if (!value || !timingSafeEqual(signature, await sign(config(ctx).secret, value))) {
    throw new AnalytikError('this link to Google is not valid; start again from Settings', 400)
  }
  const parsed = JSON.parse(new TextDecoder().decode(fromBase64Url(value))) as State
  if (ctx.now() > parsed.until) throw new AnalytikError('this link to Google expired; start again from Settings', 400)
  return parsed
}

async function google(ctx: Context, url: string, init: RequestInit): Promise<Record<string, unknown>> {
  let response: Response
  try {
    response = await config(ctx).fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT) })
  } catch {
    throw new AnalytikError('Google could not be reached', 502)
  }
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>
  if (response.ok) return body
  if (body.error === 'invalid_grant') {
    throw new AnalytikError('Google no longer accepts the link; connect the site again', 409)
  }
  throw new AnalytikError(`Google answered ${response.status}`, 502)
}

function tokenRequest(ctx: Context, fields: Record<string, string>): Promise<Record<string, unknown>> {
  const { clientId, clientSecret } = config(ctx)
  return google(ctx, TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...fields }).toString(),
  })
}

const bearer = (token: unknown) => ({ authorization: `Bearer ${String(token)}` })

async function properties(ctx: Context, accessToken: unknown): Promise<string[]> {
  const body = await google(ctx, API_URL, { headers: bearer(accessToken) })
  const entries = Array.isArray(body.siteEntry) ? (body.siteEntry as Record<string, unknown>[]) : []
  return (
    entries
      // An unverified user sees the property's name but none of its data.
      .filter((entry) => entry.permissionLevel !== 'siteUnverifiedUser')
      .map((entry) => String(entry.siteUrl))
      .sort()
  )
}

/** The property that names the site's domain, else none: a wrong guess would show another site's numbers. */
function propertyFor(domain: string, found: string[]): string {
  const wanted = [`sc-domain:${domain}`, `https://${domain}/`, `https://www.${domain}/`, `http://${domain}/`]
  return wanted.find((property) => found.includes(property)) ?? ''
}

/** Exchanges the code Google sent back for a refresh token and stores it for the site. */
export async function linkSite(ctx: Context, site: SiteRecord, code: string, redirect: string): Promise<void> {
  const tokens = await tokenRequest(ctx, { code, redirect_uri: redirect, grant_type: 'authorization_code' })
  if (typeof tokens.refresh_token !== 'string') {
    throw new AnalytikError('Google sent no refresh token; remove the app from your Google account and try again', 502)
  }
  const property = propertyFor(site.domain, await properties(ctx, tokens.access_token))
  await ctx.storage.run(
    `INSERT INTO search_console (site_id, property, token, linked_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (site_id) DO UPDATE SET property = excluded.property, token = excluded.token, linked_at = excluded.linked_at`,
    [site.id, property, await encrypt(ctx, tokens.refresh_token), ctx.now()],
  )
}

async function link(ctx: Context, siteId: string): Promise<{ property: string; token: string } | null> {
  const [row] = await ctx.storage.query<{ property: string; token: string }>(
    'SELECT property, token FROM search_console WHERE site_id = ?',
    [siteId],
  )
  return row ?? null
}

async function accessToken(ctx: Context, stored: string): Promise<unknown> {
  const tokens = await tokenRequest(ctx, {
    refresh_token: await decrypt(ctx, stored),
    grant_type: 'refresh_token',
  })
  return tokens.access_token
}

export async function searchStatus(ctx: Context, siteId: string): Promise<SearchConsoleStatus> {
  const row = await link(ctx, siteId)
  if (!row) return { linked: false, property: '', properties: [] }
  return {
    linked: true,
    property: row.property,
    properties: await properties(ctx, await accessToken(ctx, row.token)),
  }
}

export async function chooseProperty(ctx: Context, siteId: string, property: unknown): Promise<SearchConsoleStatus> {
  const status = await searchStatus(ctx, siteId)
  if (typeof property !== 'string' || !status.properties.includes(property)) {
    throw new AnalytikError('property must be one the linked Google account can read')
  }
  await ctx.storage.run('UPDATE search_console SET property = ? WHERE site_id = ?', [property, siteId])
  return { ...status, property }
}

export async function unlinkSite(ctx: Context, siteId: string): Promise<void> {
  await ctx.storage.run('DELETE FROM search_console WHERE site_id = ?', [siteId])
}

/** Queries and their pages in `[from, to)`, as dates of the site's time zone; Google's end date is included. */
export async function searchReport(
  ctx: Context,
  site: SiteRecord,
  range: { from: number; to: number; tz: string },
): Promise<SearchReport> {
  const row = await link(ctx, site.id)
  if (!row?.property) return { property: '', rows: [] }
  const date = (at: number): string => new Date(at + tzOffset(range.tz, at)).toISOString().slice(0, 10)
  const body = await google(ctx, `${API_URL}/${encodeURIComponent(row.property)}/searchAnalytics/query`, {
    method: 'POST',
    headers: { ...bearer(await accessToken(ctx, row.token)), 'content-type': 'application/json' },
    body: JSON.stringify({
      startDate: date(range.from),
      endDate: date(range.to - 1),
      dimensions: ['query', 'page'],
      rowLimit: ROWS,
    }),
  })
  const rows = Array.isArray(body.rows) ? (body.rows as Record<string, unknown>[]) : []
  return {
    property: row.property,
    rows: rows.map((item) => {
      const [query = '', page = ''] = Array.isArray(item.keys) ? (item.keys as string[]) : []
      return {
        query,
        page,
        clicks: Number(item.clicks) || 0,
        impressions: Number(item.impressions) || 0,
        position: Number(item.position) || 0,
      }
    }),
  }
}
