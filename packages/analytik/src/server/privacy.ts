import { hmacSha256, toHex } from '../shared/crypto'
import { parseIp } from '../shared/cidr'
import { randomId } from '../shared/ids'
import { monthKey } from '../shared/time'
import type { PrivacyMode } from '../shared/types'
import type { Context } from './context'

const LEVEL: Record<PrivacyMode, number> = { strict: 0, enriched: 1, persistent: 2 }

/**
 * The mode an event is processed in: never more than the site allows, never more than the tracker
 * asked for (no `m` means `strict`), and `strict` when the browser sent Do Not Track or Global Privacy Control.
 */
export function effectiveMode(site: PrivacyMode, requested: PrivacyMode | undefined, doNotTrack: boolean): PrivacyMode {
  if (doNotTrack || !requested) return 'strict'
  return LEVEL[requested] < LEVEL[site] ? requested : site
}

const DAY_PREFIX = 'd:'

/** The salt stored under `key`, created on first use; the table's other keys of the same kind older than it are deleted. */
async function saltFor(ctx: Context, key: string, at: number): Promise<string> {
  const cached = ctx.salts.get(key)
  if (cached) return cached
  const { storage } = ctx
  const daily = key.startsWith(DAY_PREFIX)
  await storage.run('INSERT INTO salts (month, value, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', [
    key,
    randomId(32, ctx.random),
    at,
  ])
  // Month keys (`2026-11`) sort before day keys (`d:2026-11-30`), so each kind is purged on its own.
  await storage.run(
    daily
      ? `DELETE FROM salts WHERE substr(month, 1, 2) = '${DAY_PREFIX}' AND month < ?`
      : 'DELETE FROM salts WHERE month < ?',
    [key],
  )
  const [row] = await storage.query<{ value: string }>('SELECT value FROM salts WHERE month = ?', [key])
  // Another instance may have purged the row in between; one more insert settles it.
  const value = row?.value ?? (await saltFor(ctx, key, at))
  for (const cachedKey of ctx.salts.keys()) if (cachedKey.startsWith(DAY_PREFIX) === daily) ctx.salts.delete(cachedKey)
  ctx.salts.set(key, value)
  return value
}

/**
 * The salt for the UTC month containing `at`, created on first use. Loading a new month's salt also
 * deletes every older one, which makes the previous month's visitor ids impossible to link again.
 * Newer months are left alone, so an instance whose clock lags can't delete the current salt.
 */
export const monthSalt = (ctx: Context, at: number): Promise<string> => saltFor(ctx, monthKey(at), at)

/** The salt for the UTC day containing `at`, for `privacy.visitorWindow: 'day'`; older days' salts are deleted. */
export const daySalt = (ctx: Context, at: number): Promise<string> =>
  saltFor(ctx, `${DAY_PREFIX}${new Date(at).toISOString().slice(0, 10)}`, at)

/**
 * The part of a client address that identifies a visitor. IPv6 privacy addresses rotate inside one /64, so an IPv6
 * address counts by its /64 prefix; IPv4 (also `::ffff:` mapped) and anything unparseable are returned unchanged.
 */
export function visitorAddress(ip: string): string {
  const parsed = parseIp(ip)
  if (parsed?.family !== 6) return ip
  return `${(parsed.value >> 64n)
    .toString(16)
    .padStart(16, '0')
    .replace(/(.{4})(?!$)/g, '$1:')}/64`
}

/** Strict-mode visitor id: HMAC of site, network address and user agent under the month salt (the day salt with `visitorWindow: 'day'`). Nothing is stored on the device. */
export async function strictVisitorId(
  ctx: Context,
  siteId: string,
  ip: string,
  userAgent: string,
  at: number,
): Promise<string> {
  const salt = await (ctx.visitorWindow === 'day' ? daySalt(ctx, at) : monthSalt(ctx, at))
  return toHex(await hmacSha256(salt, `${siteId}\n${visitorAddress(ip)}\n${userAgent}`)).slice(0, 32)
}

/** A one-way key for rate limits, so IPs never reach the database. */
export async function hashedKey(ctx: Context, scope: string, value: string): Promise<string> {
  const salt = await monthSalt(ctx, ctx.now())
  return `${scope}:${toHex(await hmacSha256(salt, value)).slice(0, 32)}`
}
