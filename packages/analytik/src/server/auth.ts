import type { Context as HonoContext, MiddlewareHandler } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'

import { hmacSha256, sha256Hex, timingSafeEqual, toBase64Url } from '../shared/crypto'
import { DAY, MINUTE } from '../shared/time'
import { AnalytikError, type Context } from './context'
import { authorizeKey, bearerOf } from './key-access'
import { looksLikeKey } from './api-keys'
import { hashedKey } from './privacy'
import { hit, reset } from './ratelimit'
import type { AdminPasswordAuth } from './types'

export const SESSION_COOKIE = 'analytik_session'
const SESSION_LIFETIME = 30 * DAY
const LOGIN_WINDOW = 15 * MINUTE
const LOGIN_ATTEMPTS = 10

const isPasswordAuth = (admin: Context['admin']): admin is AdminPasswordAuth =>
  !!admin && 'password' in admin && 'secret' in admin

/**
 * Compares a submitted admin password with the configured one. Both are reduced to SHA-256 digests first, so the
 * comparison always runs over the same length and the configured password's length does not show in the timing.
 */
async function passwordMatches(given: string, expected: string): Promise<boolean> {
  return timingSafeEqual(await sha256Hex(given), await sha256Hex(expected))
}

async function sign(secret: string, value: string): Promise<string> {
  return `${value}.${toBase64Url(await hmacSha256(secret, value))}`
}

/** Session token: `admin.<expiry>.<HMAC-SHA256 signature>`. */
export function sessionToken(secret: string, expiresAt: number): Promise<string> {
  return sign(secret, `admin.${expiresAt}`)
}

export async function verifySessionToken(secret: string, token: string | undefined, now: number): Promise<boolean> {
  const match = token ? /^admin\.(\d{1,15})\.[\w-]+$/.exec(token) : null
  if (!token || !match || Number(match[1]) <= now) return false
  return timingSafeEqual(token, await sessionToken(secret, Number(match[1])))
}

export type AdminMethod = 'cookie' | 'bearer' | 'custom'

/** How the request proves it comes from an admin, or null. */
export async function adminMethod(ctx: Context, c: HonoContext): Promise<AdminMethod | null> {
  const { admin } = ctx
  if (!admin) return null
  if (!isPasswordAuth(admin)) return (await admin.verify(c.req.raw)) ? 'custom' : null
  const bearer = /^Bearer\s+(.+)$/i.exec(c.req.header('authorization') ?? '')?.[1]
  if (bearer) return (await verifySessionToken(admin.secret, bearer, ctx.now())) ? 'bearer' : null
  return (await verifySessionToken(admin.secret, getCookie(c, SESSION_COOKIE), ctx.now())) ? 'cookie' : null
}

/**
 * Rejects non-admins. Cookie-authenticated writes must also come from the same origin: SameSite=Lax
 * already blocks most cross-site posts, this closes the rest.
 */
export function requireAdmin(ctx: Context): MiddlewareHandler {
  return async (c, next) => {
    // An API key is checked against its scope, sites and limits instead of being treated as an admin.
    const secret = bearerOf(c)
    if (secret && looksLikeKey(secret)) {
      const { key, rate } = await authorizeKey(ctx, c, secret)
      c.set('apiKey', key)
      c.set('keyRate', rate)
      await next()
      // Whatever a route says about caching, an answer to a key is for that caller only.
      c.res.headers.set('cache-control', 'no-store')
      return
    }
    c.set('apiKey', null)
    c.set('keyRate', null)
    const method = await adminMethod(ctx, c)
    if (!method) throw new AnalytikError('login required', 401)
    const origin = c.req.header('origin')
    if (method === 'cookie' && c.req.method !== 'GET' && origin && !sameHost(origin, c.req.url)) {
      throw new AnalytikError('cross-origin request refused', 403)
    }
    await next()
  }
}

function sameHost(origin: string, url: string): boolean {
  try {
    return new URL(origin).host === new URL(url).host
  } catch {
    return false
  }
}

/** POST /auth/login: password in, signed cookie (and the same token for Bearer use) out. */
export async function login(ctx: Context, c: HonoContext, password: unknown): Promise<Response> {
  const { admin } = ctx
  if (!admin) throw new AnalytikError('admin login is not configured', 401)
  if (!isPasswordAuth(admin)) throw new AnalytikError('login is handled by the verify() option', 400)
  // Without a trusted client IP every caller shares one counter: stricter, but it can't be dodged.
  const key = await hashedKey(ctx, 'login', ctx.clientIp(c.req.raw) ?? '')
  // Count the attempt before checking the password, so a burst of parallel guesses cannot all slip under the limit.
  if ((await hit(ctx, key, LOGIN_WINDOW)) > LOGIN_ATTEMPTS) {
    throw new AnalytikError('too many failed logins, try again in 15 minutes', 429)
  }
  if (typeof password !== 'string' || !(await passwordMatches(password, admin.password))) {
    throw new AnalytikError('wrong password', 401)
  }
  await reset(ctx, key)
  const expiresAt = ctx.now() + SESSION_LIFETIME
  const token = await sessionToken(admin.secret, expiresAt)
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: c.req.url.startsWith('https:'),
    sameSite: 'Lax',
    path: ctx.basePath || '/',
    maxAge: SESSION_LIFETIME / 1000,
  })
  return c.json({ ok: true, token, expiresAt })
}

export function logout(ctx: Context, c: HonoContext): Response {
  deleteCookie(c, SESSION_COOKIE, { path: ctx.basePath || '/' })
  return c.json({ ok: true })
}

/** GET /auth/me: whether the caller is logged in and how the dashboard should offer login. */
export async function me(ctx: Context, c: HonoContext): Promise<Response> {
  const login = !ctx.admin ? 'none' : isPasswordAuth(ctx.admin) ? 'password' : 'custom'
  return c.json({
    loggedIn: (await adminMethod(ctx, c)) !== null,
    login,
    // The dashboard shows the keyword report only where the server has a Google client.
    ...(ctx.searchConsole && { searchConsole: true }),
  })
}

/**
 * Asks for the admin password before a step that is hard to undo, so a session left open isn't enough. Skipped when
 * admins sign in through the `verify()` option, which has no password. Wrong passwords count toward the login limit.
 */
export async function confirmPassword(ctx: Context, c: HonoContext, password: unknown): Promise<void> {
  const { admin } = ctx
  if (!isPasswordAuth(admin)) return
  const key = await hashedKey(ctx, 'login', ctx.clientIp(c.req.raw) ?? '')
  if ((await hit(ctx, key, LOGIN_WINDOW)) > LOGIN_ATTEMPTS) {
    throw new AnalytikError('too many wrong passwords, try again in 15 minutes', 429)
  }
  if (typeof password !== 'string' || !(await passwordMatches(password, admin.password))) {
    // Not 401: the session is fine, and the dashboard signs out on a 401.
    throw new AnalytikError('wrong password', 403)
  }
  // The right password ends the streak, like a successful sign-in, so a run of legitimate steps never locks the admin out.
  await reset(ctx, key)
}

/** Asks for proof before a site is deleted: the site's domain typed out, and the admin password too. */
export async function confirmDeletion(
  ctx: Context,
  c: HonoContext,
  domain: string,
  input: Record<string, unknown>,
): Promise<void> {
  if (input.confirm !== domain) throw new AnalytikError(`type the site's domain (${domain}) to confirm`)
  await confirmPassword(ctx, c, input.password)
}

/**
 * Whether the request carries a valid admin session cookie. Browsers send it to the tracker's endpoint only when the
 * dashboard and the tracker share an origin, so this is how the `ignoreAdmins` switch tells admins apart.
 */
export async function hasAdminSession(ctx: Context, c: HonoContext): Promise<boolean> {
  const { admin } = ctx
  const cookie = getCookie(c, SESSION_COOKIE)
  return !!cookie && isPasswordAuth(admin) && (await verifySessionToken(admin.secret, cookie, ctx.now()))
}
