import { classify } from '../shared/channels'
import { ipMatcher } from '../shared/cidr'
import { isId, isSiteId, randomId } from '../shared/ids'
import { DAY, HOUR, MINUTE } from '../shared/time'
import type { EventType, PrivacyMode, Props } from '../shared/types'
import { isBot, parseUserAgent } from '../shared/ua'
import { clip, extractCampaign, hostBelongsTo, isLocalhost, pagePath, parseReferrer, stripWww } from '../shared/url'
import type { Statement } from '../storage/types'
import type { Context } from './context'
import { claimStatements } from './attribution'
import { applyPathRules } from './path-rules'
import { recordPayment } from './payments'
import { effectiveMode, strictVisitorId } from './privacy'
import { purgeChunked } from './stats/purge'
import { getSite, type SiteRecord } from './sites'
import { after, eventStored, runHook } from './hooks'
import type { Geo, HookEvent, IngestInput, IngestResult } from './types'

const TYPES: ReadonlySet<EventType> = new Set(['pageview', 'goal', 'outbound', 'ping', 'identify', 'revenue'])
const MODES: ReadonlySet<PrivacyMode> = new Set(['strict', 'enriched', 'persistent'])
export const SESSION_WINDOW = 30 * MINUTE
// One update can carry a whole half-hour visit when the page sends its time only on leaving.
const MAX_PING = 30 * MINUTE

interface Payload {
  w: string
  t: EventType
  url: URL
  r: string | undefined
  vid: unknown
  sid: unknown
  sw: number | undefined
  lg: string | undefined
  n: unknown
  p: unknown
  d: unknown
  a: unknown
  c: unknown
  o: unknown
  v: unknown
  m: PrivacyMode | undefined
}

function parsePayload(raw: unknown): Payload | string {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 'payload must be an object'
  const body = raw as Record<string, unknown>
  if (!isSiteId(body.w)) return 'w (site id) is required'
  if (!TYPES.has(body.t as EventType)) return 't (event type) is invalid'
  if (typeof body.u !== 'string' || body.u.length > 2000) return 'u (page url) is required'
  let url: URL
  try {
    url = new URL(body.u)
  } catch {
    return 'u (page url) is invalid'
  }
  if (!/^https?:$/.test(url.protocol)) return 'u (page url) must be http(s)'
  return {
    w: body.w,
    t: body.t as EventType,
    url,
    r: typeof body.r === 'string' ? body.r.slice(0, 2000) : undefined,
    vid: body.vid,
    sid: body.sid,
    sw: typeof body.sw === 'number' && Number.isFinite(body.sw) ? body.sw : undefined,
    lg: typeof body.lg === 'string' && /^[a-z]{2,3}$/i.test(body.lg) ? body.lg.toLowerCase() : undefined,
    n: body.n,
    p: body.p,
    d: body.d,
    a: body.a,
    c: body.c,
    o: body.o,
    v: body.v,
    m: MODES.has(body.m as PrivacyMode) ? (body.m as PrivacyMode) : undefined,
  }
}

/** Keeps flat props only: up to 30 keys, scalar values, strings clipped. */
export function cleanProps(raw: unknown): Props | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const props: Props = {}
  let count = 0
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= 30 || !key || key.length > 64) continue
    if (typeof value === 'string') props[key] = value.slice(0, 500)
    else if ((typeof value === 'number' && Number.isFinite(value)) || typeof value === 'boolean' || value === null) {
      props[key] = value
    } else continue
    count++
  }
  return count > 0 ? props : null
}

/** Largest value kept for a metric: a page load that took a minute is a broken measurement, not a slow page. */
const MAX_VITAL_MS = 60_000
const MAX_CLS = 10

/** The metrics of a vitals report that are numbers in range, rounded; null when none is. */
export function cleanVitals(raw: unknown): { lcp: number | null; inp: number | null; cls: number | null } | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const { l, i, c } = raw as Record<string, unknown>
  const within = (value: unknown, max: number): value is number =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max
  const lcp = within(l, MAX_VITAL_MS) ? Math.round(l) : null
  const inp = within(i, MAX_VITAL_MS) ? Math.round(i) : null
  const cls = within(c, MAX_CLS) ? Math.round(c * 1000) / 1000 : null
  return lcp === null && inp === null && cls === null ? null : { lcp, inp, cls }
}

function originAllowed(ctx: Context, site: SiteRecord, hostname: string): boolean {
  if (ctx.allowedOrigins === 'any') return true
  if (hostBelongsTo(hostname, site.domain)) return true
  if (site.allowLocalhost && isLocalhost(hostname)) return true
  return Array.isArray(ctx.allowedOrigins) && ctx.allowedOrigins.some((allowed) => hostBelongsTo(hostname, allowed))
}

function hostnameOf(origin: string): string | null {
  try {
    return new URL(origin).hostname
  } catch {
    return null
  }
}

/** Minor units from a major-unit amount (29.99 USD → 2999), using the currency's decimals. */
export function toMinorUnits(amount: number, currency: string): number {
  let decimals = 2
  try {
    decimals = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2
  } catch {
    // Unknown currency code: assume cents.
  }
  return Math.round(amount * 10 ** decimals)
}

interface Visit {
  visitorId: string
  sessionId: string
  /** The session row exists already. */
  known: boolean
  /** What the existing session holds, for the caps on events and engaged time. */
  session?: { startedAt: number; duration: number; events: number }
}

interface SessionRow {
  id: string
  visitor_id: string
  started_at: number | string
  duration: number | string
  pageviews: number | string
  goals: number | string
}

const sessionOf = (row: SessionRow): NonNullable<Visit['session']> => ({
  startedAt: Number(row.started_at),
  duration: Number(row.duration),
  events: Number(row.pageviews) + Number(row.goals),
})

/** An input as the server itself builds it: `backend` marks an event of `POST /v1/events`, which has no request. */
export type ServerInput = IngestInput & { backend?: boolean }

const MAX_VISITOR_KEY = 200

/** Finds or opens the visit an event belongs to. */
async function resolveVisit(
  ctx: Context,
  site: SiteRecord,
  mode: PrivacyMode,
  payload: Payload,
  input: ServerInput,
  now: number,
): Promise<Visit | string> {
  if (mode === 'persistent') {
    if (!isId(payload.vid) || !isId(payload.sid)) return 'vid and sid are required in persistent mode'
    return continueSession(ctx, site.id, payload.vid, payload.sid)
  }
  const key = clip(input.visitorKey, MAX_VISITOR_KEY)
  // A backend that names nobody: hashing the empty address would make all such events one visitor.
  if (!key && !input.ip && (input.server || input.backend)) {
    return { visitorId: randomId(32, ctx.random), sessionId: randomId(20, ctx.random), known: false }
  }
  // The newline keeps a key apart from every address: a header value cannot hold one.
  const visitorId = key
    ? await strictVisitorId(ctx, site.id, `key\n${key}`, '', now)
    : await strictVisitorId(ctx, site.id, input.ip ?? '', input.userAgent ?? '', now)
  if (mode === 'enriched' && isId(payload.sid)) {
    return continueSession(ctx, site.id, visitorId, payload.sid)
  }
  const [recent] = await ctx.storage.query<SessionRow>(
    `SELECT id, visitor_id, started_at, duration, pageviews, goals FROM sessions
     WHERE site_id = ? AND visitor_id = ? AND last_seen_at > ? ORDER BY last_seen_at DESC LIMIT 1`,
    [site.id, visitorId, now - SESSION_WINDOW],
  )
  return recent
    ? { visitorId, sessionId: recent.id, known: true, session: sessionOf(recent) }
    : { visitorId, sessionId: randomId(20, ctx.random), known: false }
}

/**
 * The session a client-supplied id names, when it is the sender's own. An id that does not exist yet is taken as
 * the new session's id; one that belongs to another visitor is never continued or reused: the sender gets a new
 * session, so nobody can add pings and goals to a session they only know the id of.
 */
async function continueSession(ctx: Context, siteId: string, visitorId: string, sid: string): Promise<Visit> {
  const [row] = await ctx.storage.query<SessionRow>(
    'SELECT id, visitor_id, started_at, duration, pageviews, goals FROM sessions WHERE site_id = ? AND id = ?',
    [siteId, sid],
  )
  if (!row) return { visitorId, sessionId: sid, known: false }
  if (row.visitor_id === visitorId) return { visitorId, sessionId: sid, known: true, session: sessionOf(row) }
  return { visitorId, sessionId: randomId(20, ctx.random), known: false }
}

/** What one hit changes on its session's counters. */
export interface SessionChange {
  pageviews?: number
  goals?: number
  /** Engaged milliseconds to add. */
  duration?: number
  exitPage?: string
  /** Moves `last_seen_at` forward. */
  seenAt?: number
}

const CHANGE_COLUMNS = {
  pageviews: 'pageviews = pageviews + ?',
  goals: 'goals = goals + ?',
  duration: 'duration = duration + ?',
  exitPage: 'exit_page = ?',
  seenAt: 'last_seen_at = ?',
} as const satisfies Record<keyof SessionChange, string>

/** One UPDATE for every counter a hit moves on its session. */
export function sessionUpdate(siteId: string, sessionId: string, change: SessionChange): Statement {
  const keys = (Object.keys(CHANGE_COLUMNS) as (keyof SessionChange)[]).filter((key) => change[key] !== undefined)
  return {
    sql: `UPDATE sessions SET ${keys.map((key) => CHANGE_COLUMNS[key]).join(', ')} WHERE site_id = ? AND id = ?`,
    params: [...keys.map((key) => change[key]), siteId, sessionId],
  }
}

/** Width of the screen as a size class: xs under 576 px, sm, md, lg, and xl from 1400 px. */
export function screenBucket(width: number | undefined): string | null {
  if (width === undefined || !(width > 0)) return null
  return width < 576 ? 'xs' : width < 768 ? 'sm' : width < 1200 ? 'md' : width < 1400 ? 'lg' : 'xl'
}

function newSessionStatements(
  site: SiteRecord,
  visit: Visit,
  payload: Payload,
  path: string,
  input: IngestInput,
  now: number,
): Statement[] {
  const { referrer, referrerDomain } = parseReferrer(payload.r, site.domain)
  const campaign = extractCampaign(payload.url)
  const { source, channel } = classify({
    referrerDomain,
    utmSource: campaign.utmSource,
    utmMedium: campaign.utmMedium,
    ref: campaign.ref,
  })
  const { browser, os, device, browserVersion, osVersion } = parseUserAgent(input.userAgent ?? '', payload.sw)
  const geo: Geo = input.geo ?? { country: null, region: null, city: null, lat: null, lon: null }
  return [
    {
      sql: 'INSERT INTO visitors (site_id, id, first_seen) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
      params: [site.id, visit.visitorId, now],
    },
    {
      sql: `INSERT INTO sessions (site_id, id, visitor_id, started_at, last_seen_at, hostname, entry_page, exit_page,
              referrer, referrer_domain, source, channel, utm_source, utm_medium, utm_campaign, utm_term, utm_content,
              ref, country, region, city, browser, os, device, lat, lon, language, screen_bucket, browser_version,
              os_version)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
      params: [
        site.id,
        visit.sessionId,
        visit.visitorId,
        now,
        now,
        stripWww(payload.url.hostname),
        path,
        path,
        referrer,
        referrerDomain,
        source,
        channel,
        campaign.utmSource,
        campaign.utmMedium,
        campaign.utmCampaign,
        campaign.utmTerm,
        campaign.utmContent,
        campaign.ref,
        geo.country,
        geo.region,
        geo.city,
        browser,
        os,
        device,
        geo.lat,
        geo.lon,
        payload.lg ?? null,
        screenBucket(payload.sw),
        browserVersion,
        osVersion,
      ],
    },
  ]
}

function eventStatement(
  ctx: Context,
  site: SiteRecord,
  visit: Visit,
  now: number,
  type: EventType,
  name: string | null,
  path: string,
  props: Props | null,
): Statement {
  return {
    sql: `INSERT INTO events (id, site_id, session_id, visitor_id, ts, type, name, path, props)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    params: [
      randomId(20, ctx.random),
      site.id,
      visit.sessionId,
      visit.visitorId,
      now,
      type,
      name,
      path,
      props ? JSON.stringify(props) : null,
    ],
  }
}

/** How long the purge one event starts may run, after its response and before it. */
const INGEST_PURGE_MS = 10_000
const AWAITED_PURGE_MS = 1000

/**
 * Enforces the site's retention setting: at most once an hour per instance, sooner while a run left something behind.
 */
async function enforceRetention(
  ctx: Context,
  site: SiteRecord,
  now: number,
  defer?: IngestInput['defer'],
): Promise<void> {
  // With a cron secret the schedule enforces retention (`/v1/cron`, `scheduled()`), so an event never starts a purge.
  if (ctx.cronSecret || !site.retentionDays || now - (ctx.retentionRuns.get(site.id) ?? 0) < HOUR) return
  // Recorded before the run, so events that arrive meanwhile don't start another one.
  ctx.retentionRuns.set(site.id, now)
  // An event that waits for the purge gets a shorter run than one that hands it over.
  const budget = Math.min(ctx.retentionBudgetMs, defer ? INGEST_PURGE_MS : AWAITED_PURGE_MS)
  const purge = purgeChunked(ctx, site.id, now - site.retentionDays * DAY, budget).then(({ done }) => {
    // Something is left: the next event carries on instead of waiting an hour.
    if (!done) ctx.retentionRuns.delete(site.id)
  })
  if (!defer) {
    await purge
    return
  }
  // The event is stored either way; a failed purge is tried again by the next hourly run.
  defer(purge.catch((error: unknown) => console.error('analytik: retention purge failed', error)))
}

// Parsed lists by their text: an event costs one lookup, not a parse of up to 100 entries.
const matchers = new Map<string, (ip: string) => boolean>()

function ignoresIp(entries: readonly string[], ip: string): boolean {
  if (entries.length === 0) return false
  const key = entries.join(',')
  let match = matchers.get(key)
  if (!match) {
    if (matchers.size >= 200) matchers.clear()
    match = ipMatcher(entries)
    matchers.set(key, match)
  }
  return match(ip)
}

const HOOKED: ReadonlySet<EventType> = new Set(['pageview', 'goal', 'outbound', 'revenue'])

function hookEvent(site: SiteRecord, payload: Payload, path: string, ts: number): HookEvent {
  return {
    siteId: site.id,
    type: payload.t as HookEvent['type'],
    name: payload.t === 'pageview' ? null : (clip(payload.n, 500) ?? null),
    path,
    props: cleanProps(payload.p),
    ts,
  }
}

/** Takes the name, path and props a `beforeIngest` hook changed; they go through the same cleaning as client input. */
function applyHookChanges(payload: Payload, changed: Partial<HookEvent>, path: string): string {
  if (payload.t !== 'pageview' && 'name' in changed)
    payload.n = typeof changed.name === 'string' ? changed.name : undefined
  if ('props' in changed) payload.p = changed.props ?? undefined
  return typeof changed.path === 'string' && changed.path.startsWith('/') ? changed.path.slice(0, 500) : path
}

/**
 * `beforeIngest` for a goal that does not come through `ingest()`: the event to store, cleaned like client input, or
 * null to drop it.
 */
export async function hookGoal(ctx: Context, event: HookEvent): Promise<HookEvent | null> {
  if (!ctx.hooks.beforeIngest) return event
  const changed = await runHook('beforeIngest', ctx.hooks.beforeIngest, { ...event })
  if (changed === null) return null
  if (!changed || typeof changed !== 'object') return event
  return {
    ...event,
    name: ('name' in changed ? clip(changed.name, 100) : null) ?? event.name,
    path: typeof changed.path === 'string' && changed.path.startsWith('/') ? changed.path.slice(0, 500) : event.path,
    props: 'props' in changed ? cleanProps(changed.props) : event.props,
  }
}

/** Validates and stores one tracker event. Shared by `POST /event` and `analytik.ingest()`. */
export async function ingest(ctx: Context, input: IngestInput): Promise<IngestResult> {
  const payload = parsePayload(input.payload)
  if (typeof payload === 'string') return { status: 400, error: payload, code: 'invalid_request' }
  if (!input.server && isBot(input.userAgent)) return { status: 202, visitorId: null, sessionId: null, filtered: 'bot' }

  const site = await getSite(ctx, payload.w)
  if (!site) return { status: 404, error: 'site not found', code: 'invalid_site' }
  const originHost = input.origin ? hostnameOf(input.origin) : null
  if (
    !originAllowed(ctx, site, payload.url.hostname) ||
    (input.origin && !originAllowed(ctx, site, originHost ?? ''))
  ) {
    return { status: 403, error: 'origin not allowed for this site', code: 'origin_not_allowed' }
  }
  if (input.ip && ignoresIp(site.ignoredIps, input.ip)) {
    return { status: 202, visitorId: null, sessionId: null, filtered: 'ignored-ip' }
  }
  const country = input.geo?.country?.toUpperCase()
  if (country && site.blockedCountries.includes(country)) {
    return { status: 202, visitorId: null, sessionId: null, filtered: 'country' }
  }
  if (site.ignoreAdmins && input.admin) return { status: 202, visitorId: null, sessionId: null, filtered: 'admin' }
  if (site.paused) return { status: 202, visitorId: null, sessionId: null, filtered: 'paused' }

  const now = input.at ?? ctx.now()
  const ruled = applyPathRules(site.pathRules, pagePath(payload.url, ctx.keepQuery))
  if (ruled === null) return { status: 202, visitorId: null, sessionId: null, filtered: 'path-rule' }
  let path = ruled
  if (HOOKED.has(payload.t) && ctx.hooks.beforeIngest) {
    const changed = await runHook('beforeIngest', ctx.hooks.beforeIngest, hookEvent(site, payload, path, now))
    if (changed === null) return { status: 202, visitorId: null, sessionId: null, filtered: 'hook' }
    if (changed && typeof changed === 'object') path = applyHookChanges(payload, changed, path)
  }
  const doNotTrack = ctx.respectDoNotTrack && input.doNotTrack === true
  const mode = effectiveMode(site.privacyMode, payload.m, doNotTrack)
  const visit = await resolveVisit(ctx, site, mode, payload, input, now)
  if (typeof visit === 'string') return { status: 400, error: visit, code: 'invalid_request' }
  await enforceRetention(ctx, site, now, input.defer)
  // A session that holds the most page views and goals a visit can have takes no more of them (pings and
  // identify still go through); the tracker is told 202 so it does not retry.
  if (
    visit.session &&
    visit.session.events >= ctx.limits.eventsPerSession &&
    (payload.t === 'pageview' || payload.t === 'goal')
  ) {
    return { status: 202, visitorId: visit.visitorId, sessionId: visit.sessionId, filtered: 'session-cap' }
  }

  const accepted: IngestResult = { status: 202, visitorId: visit.visitorId, sessionId: visit.sessionId }

  if (payload.t === 'ping') {
    // Vitals ride on the update sent when a page is left. A row holds only the path and the numbers, no visitor id,
    // so it is the same in every privacy mode. A site that did not turn them on drops them.
    const vitals = site.vitalsSample > 0 ? cleanVitals(payload.v) : null
    if (vitals) {
      await ctx.storage.run('INSERT INTO vitals (site_id, ts, path, lcp, inp, cls) VALUES (?, ?, ?, ?, ?, ?)', [
        site.id,
        now,
        path,
        vitals.lcp,
        vitals.inp,
        vitals.cls,
      ])
    }
    let ms = Math.max(0, Math.min(MAX_PING, Math.round(Number(payload.d) || 0)))
    // Engaged time cannot exceed the time the session has lasted, plus one update's worth sent on leaving.
    if (visit.session) ms = Math.min(ms, Math.max(0, now - visit.session.startedAt + MAX_PING - visit.session.duration))
    if (visit.known) {
      const update = sessionUpdate(site.id, visit.sessionId, { duration: ms, seenAt: now })
      await ctx.storage.run(update.sql, update.params)
    }
    return accepted
  }

  if (payload.t === 'identify') {
    // Strict mode has no consent to tie a person to a visitor id.
    if (mode === 'strict') return accepted
    const props = cleanProps(payload.p) ?? {}
    await ctx.storage.batch([
      {
        sql: 'INSERT INTO visitors (site_id, id, first_seen) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
        params: [site.id, visit.visitorId, now],
      },
      {
        sql: `UPDATE visitors SET user_id = COALESCE(user_id, ?), email = COALESCE(email, ?), name = COALESCE(name, ?)
              WHERE site_id = ? AND id = ?`,
        params: [
          clip(props.userId ?? props.user_id, 128),
          clip(props.email, 200)?.toLowerCase() ?? null,
          clip(props.name, 128),
          site.id,
          visit.visitorId,
        ],
      },
    ])
    return accepted
  }

  const statements: Statement[] = visit.known ? [] : newSessionStatements(site, visit, payload, path, input, now)
  // What the `onEvent` hook is told once the event is stored.
  let hooked: Pick<HookEvent, 'name' | 'props'> | null = null
  const touch = sessionUpdate(site.id, visit.sessionId, { seenAt: now })
  const stored = (type: HookEvent['type'], name: string | null, props: Props | null) => ({
    siteId: site.id,
    type,
    name,
    path,
    props,
    ts: now,
    visitorId: visit.visitorId,
    sessionId: visit.sessionId,
  })

  switch (payload.t) {
    case 'pageview':
      statements.push(
        sessionUpdate(site.id, visit.sessionId, { pageviews: 1, exitPage: path, seenAt: now }),
        eventStatement(ctx, site, visit, now, 'pageview', null, path, cleanProps(payload.p)),
        ...claimStatements(site.id, visit.visitorId, payload.url, now),
      )
      hooked = { name: null, props: cleanProps(payload.p) }
      break
    case 'goal': {
      const name = clip(payload.n, 100)
      if (!name) return { status: 400, error: 'n (goal name) is required', code: 'invalid_request' }
      statements.push(
        sessionUpdate(site.id, visit.sessionId, { goals: 1, seenAt: now }),
        eventStatement(ctx, site, visit, now, 'goal', name, path, cleanProps(payload.p)),
      )
      hooked = { name, props: cleanProps(payload.p) }
      break
    }
    case 'outbound': {
      const target = clip(payload.n, 500)
      if (!target) return { status: 400, error: 'n (link target) is required', code: 'invalid_request' }
      statements.push(touch, eventStatement(ctx, site, visit, now, 'outbound', target, path, null))
      hooked = { name: target, props: null }
      break
    }
    case 'revenue': {
      if (typeof payload.a !== 'number' || !Number.isFinite(payload.a) || payload.a <= 0) {
        return { status: 400, error: 'a (amount) must be a positive number', code: 'invalid_request' }
      }
      const currency =
        typeof payload.c === 'string' && /^[a-z]{3}$/i.test(payload.c) ? payload.c.toUpperCase() : site.currency
      const props = cleanProps(payload.p)
      statements.push(touch, eventStatement(ctx, site, visit, now, 'revenue', clip(payload.n, 100), path, props))
      await ctx.storage.batch(statements)
      if (ctx.hooks.onEvent)
        await after(input.defer, eventStored(ctx, site, stored('revenue', clip(payload.n, 100), props)))
      const orderId = clip(payload.o, 190)
      await recordPayment(
        ctx,
        site,
        {
          // Unverified, so kept apart from the ids payment providers use.
          id: `client:${orderId ?? randomId(20, ctx.random)}`,
          ...(orderId && { orderId }),
          amount: toMinorUnits(payload.a, currency),
          currency,
          visitorId: visit.visitorId,
          sessionId: visit.sessionId,
          ts: now,
        },
        'client',
      )
      return accepted
    }
  }
  await ctx.storage.batch(statements)
  // Only a goal can reach webhooks; any other event is left alone unless a hook wants it.
  if (ctx.hooks.onEvent || payload.t === 'goal')
    await after(input.defer, eventStored(ctx, site, stored(payload.t, hooked.name, hooked.props)))
  return accepted
}
