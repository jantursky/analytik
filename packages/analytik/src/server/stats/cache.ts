import type { Context } from '../context'
import type { StatsQuery } from './query'

/** Entries one server keeps; the oldest go first. */
const MAX_ENTRIES = 500

export interface StatsCache {
  ttlMs: number
  entries: Map<string, { at: number; value: unknown }>
}

export const createStatsCache = (ttlMs: number): StatsCache => ({ ttlMs, entries: new Map() })

/**
 * The part of a query that decides its answer. A range that ends about now (a dashboard's "last 30 days", asked every
 * few seconds with a `to` a few milliseconds later each time) is keyed by its length, so repeats share one entry; any
 * other range is keyed by its dates. The site's channel rules are part of the key, so a change to them shows at once.
 */
function queryKey(ctx: Context, query: StatsQuery): unknown {
  const { from, to, interval, tz, filters, locked, compare, channelRules, pageGoals } = query
  const live = to >= ctx.now() - 2 * ctx.statsCache.ttlMs
  return [
    live ? ['live', to - from] : [from, to],
    interval,
    tz,
    filters,
    locked ?? null,
    compare ?? null,
    channelRules ?? null,
    pageGoals ?? null,
  ]
}

/**
 * Answers a read from the cache when the same one was computed less than `ttlMs` ago, else computes and keeps it. The
 * key is the kind of read, the site, who asks (`scope`: a share link or API key id, else the admin) and the normalised
 * query, plus `extra` for what else changes the answer. A write does not clear it: the time bounds how stale a result
 * is. Nothing is kept when `ttlMs` is 0.
 */
export async function cachedRead<T>(
  ctx: Context,
  parts: { kind: string; siteId: string; scope?: string | undefined; query: StatsQuery; extra?: unknown },
  compute: () => Promise<T>,
): Promise<T> {
  const cache = ctx.statsCache
  if (cache.ttlMs <= 0) return compute()
  const key = JSON.stringify([
    parts.kind,
    parts.siteId,
    parts.scope ?? 'admin',
    queryKey(ctx, parts.query),
    parts.extra ?? null,
  ])
  const now = ctx.now()
  const hit = cache.entries.get(key)
  if (hit && now - hit.at < cache.ttlMs && now >= hit.at) return structuredClone(hit.value as T)
  const value = await compute()
  cache.entries.delete(key)
  cache.entries.set(key, { at: now, value: structuredClone(value) })
  if (cache.entries.size > MAX_ENTRIES) {
    const oldest = cache.entries.keys().next().value
    if (oldest !== undefined) cache.entries.delete(oldest)
  }
  return value
}
