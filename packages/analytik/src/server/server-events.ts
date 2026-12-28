import { isId } from '../shared/ids'
import { DAY, HOUR, MINUTE } from '../shared/time'
import { clip } from '../shared/url'
import { AnalytikError, type Context, type ErrorCode } from './context'
import { cleanProps, ingest, type ServerInput } from './ingest'
import type { SiteRecord } from './sites'
import type { IngestFiltered, IngestInput } from './types'

/** Events one request may carry. */
export const MAX_BATCH = 100
/** How far back an event may be dated, and how far ahead (clock skew). */
const MAX_AGE = DAY
const MAX_AHEAD = 5 * MINUTE

export type EventOutcome =
  | { status: 'accepted'; visitorId: string | null; sessionId: string | null }
  | { status: 'duplicate' }
  | { status: 'filtered'; filtered: IngestFiltered }
  | { status: 'error'; error: string; code: ErrorCode; http: number }

interface ParsedEvent {
  input: ServerInput
  key: string | null
}

const fail = (error: string): EventOutcome => ({ status: 'error', error, code: 'invalid_request', http: 400 })

/** When the event happened, from milliseconds or an ISO 8601 string; null when absent. */
function timestampOf(value: unknown, now: number): number | null | string {
  if (value === undefined || value === null || value === '') return null
  const at = typeof value === 'number' ? value : typeof value === 'string' ? Date.parse(value) : Number.NaN
  if (!Number.isFinite(at)) return 'timestamp must be milliseconds or an ISO 8601 date'
  if (at > now + MAX_AHEAD) return 'timestamp is in the future'
  if (at < now - MAX_AGE) return 'timestamp is more than a day old'
  return Math.round(at)
}

function parseEvent(raw: unknown, site: SiteRecord, now: number): ParsedEvent | EventOutcome {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fail('an event must be an object')
  const event = raw as Record<string, unknown>
  const type = event.type ?? 'pageview'
  if (type !== 'pageview' && type !== 'goal') return fail('type must be pageview or goal')
  if (typeof event.url !== 'string') return fail('url is required')
  if (type === 'goal' && !clip(event.name, 100)) return fail('name is required for a goal')
  const at = timestampOf(event.timestamp, now)
  if (typeof at === 'string') return fail(at)
  const key = clip(event.idempotencyKey, 128) ?? null
  const userAgent = typeof event.userAgent === 'string' ? event.userAgent.slice(0, 500) : null
  // Both ids make a visit of a `persistent` site; without them the event counts as `strict`.
  const ids =
    isId(event.visitorId) && isId(event.sessionId)
      ? { m: 'persistent', vid: event.visitorId, sid: event.sessionId }
      : {}
  return {
    key,
    input: {
      payload: {
        w: site.id,
        t: type,
        u: event.url,
        r: typeof event.referrer === 'string' ? event.referrer : undefined,
        n: type === 'goal' ? event.name : undefined,
        p: cleanProps(event.props) ?? undefined,
        ...ids,
      },
      ip: typeof event.ip === 'string' ? event.ip.slice(0, 64) : null,
      userAgent,
      // A call with no browser behind it has no user agent to take for a crawler.
      server: userAgent === null,
      backend: true,
      ...(typeof event.visitorKey === 'string' && { visitorKey: event.visitorKey }),
      doNotTrack: event.doNotTrack === true,
      ...(at !== null && { at }),
    },
  }
}

/** When each server last dropped old keys: once an hour is enough. */
const pruned = new WeakMap<Context, number>()

/** Takes the key for a day; false when it was taken already. */
async function claim(ctx: Context, siteId: string, key: string): Promise<boolean> {
  const now = ctx.now()
  const [row] = await ctx.storage.query<{ key: string }>(
    `INSERT INTO event_keys (site_id, key, ts) VALUES (?, ?, ?)
     ON CONFLICT (site_id, key) DO UPDATE SET ts = excluded.ts WHERE event_keys.ts < ?
     RETURNING key`,
    [siteId, key, now, now - DAY],
  )
  if (now - (pruned.get(ctx) ?? 0) >= HOUR) {
    pruned.set(ctx, now)
    await ctx.storage.run('DELETE FROM event_keys WHERE ts < ?', [now - DAY])
  }
  return row !== undefined
}

/** Records the events of one `POST /v1/events` request, one after the other; the outcomes keep the order. */
export async function recordEvents(
  ctx: Context,
  site: SiteRecord,
  body: unknown,
  defer?: IngestInput['defer'],
): Promise<{ single: boolean; outcomes: EventOutcome[] }> {
  const single = !Array.isArray(body)
  const list: unknown[] = single ? [body] : (body as unknown[])
  if (list.length === 0) throw new AnalytikError('send at least one event')
  if (list.length > MAX_BATCH) throw new AnalytikError(`at most ${MAX_BATCH} events in one request`)
  const outcomes: EventOutcome[] = []
  for (const raw of list) {
    const parsed = parseEvent(raw, site, ctx.now())
    if ('status' in parsed) {
      outcomes.push(parsed)
      continue
    }
    if (parsed.key && !(await claim(ctx, site.id, parsed.key))) {
      outcomes.push({ status: 'duplicate' })
      continue
    }
    const result = await ingest(ctx, { ...parsed.input, defer })
    if ('error' in result) {
      // Nothing was stored, so a retry with the same key has to be accepted.
      if (parsed.key)
        await ctx.storage.run('DELETE FROM event_keys WHERE site_id = ? AND key = ?', [site.id, parsed.key])
      outcomes.push({ status: 'error', error: result.error, code: result.code, http: result.status })
    } else if (result.filtered) {
      outcomes.push({ status: 'filtered', filtered: result.filtered })
    } else {
      outcomes.push({ status: 'accepted', visitorId: result.visitorId, sessionId: result.sessionId })
    }
  }
  return { single, outcomes }
}
