import type { Context } from '../context'
import { AnalytikError } from '../context'
import { requireSite, type SiteRecord } from '../sites'
import type { StatsApi } from '../types'
import { events, payments, realtime, sessionDetail, sessions } from './activity'
import { botStats } from './bots'
import { cachedRead } from './cache'
import { breakdown } from './breakdown'
import { properties } from './properties'
import { EXPORT_TABLES, exportCsv, exportJson } from './export'
import { funnelResult, getFunnel } from './funnels'
import { overview, timeseries } from './overview'
import { purgeChunked } from './purge'
import { retention } from './retention'
import { targetProgress } from './targets'
import { heatmap } from './heatmap'
import { journeys } from './journeys'
import { vitalsResult } from './vitals'
import { isDimension, pageLimit, type StatsQuery, toStatsQuery } from './query'

export function createStatsApi(ctx: Context, ready: () => Promise<unknown>): StatsApi {
  const load = async (siteId: string) => {
    await ready()
    return requireSite(ctx, siteId)
  }
  // Aggregate reads go through the stats cache, keyed by the normalised query.
  const read = <T>(
    kind: string,
    site: SiteRecord,
    query: Parameters<typeof toStatsQuery>[1],
    extra: unknown,
    compute: (q: StatsQuery) => Promise<T>,
  ) => {
    const q = toStatsQuery(site, query, ctx.storage.dialect)
    return cachedRead(ctx, { kind, siteId: site.id, query: q, extra }, () => compute(q))
  }
  return {
    async overview(siteId, query) {
      const site = await load(siteId)
      return read('overview', site, query, undefined, (q) => overview(ctx, site, q))
    },
    async timeseries(siteId, query) {
      const site = await load(siteId)
      return read('timeseries', site, query, undefined, (q) => timeseries(ctx, site, q))
    },
    async breakdown(siteId, dimension, query, options = {}) {
      if (!isDimension(dimension)) throw new AnalytikError(`unknown dimension ${String(dimension)}`)
      const site = await load(siteId)
      const limit = pageLimit(options.limit ?? 100)
      const offset = Math.max(0, Math.trunc(options.offset ?? 0) || 0)
      // The offset is part of the key, so two pages of one breakdown never share a cached result.
      return read('breakdown', site, query, [dimension, limit, offset], (q) =>
        breakdown(ctx, site, dimension, q, limit, offset),
      )
    },
    async properties(siteId, query, options) {
      const site = await load(siteId)
      return read('properties', site, query, options, (q) => properties(ctx, site, q, options))
    },
    async realtime(siteId) {
      return realtime(ctx, await load(siteId))
    },
    async sessions(siteId, query, options) {
      const site = await load(siteId)
      return sessions(ctx, site, toStatsQuery(site, query, ctx.storage.dialect), options)
    },
    async session(siteId, sessionId) {
      return sessionDetail(ctx, await load(siteId), sessionId)
    },
    async events(siteId, query, options) {
      const site = await load(siteId)
      return events(ctx, site, toStatsQuery(site, query, ctx.storage.dialect), options)
    },
    async funnel(siteId, funnelId, query) {
      const site = await load(siteId)
      const funnel = await getFunnel(ctx, siteId, funnelId)
      return funnel ? read('funnel', site, query, funnel, (q) => funnelResult(ctx, site, funnel, q)) : null
    },
    async payments(siteId, query, options) {
      const site = await load(siteId)
      return payments(ctx, site, toStatsQuery(site, query, ctx.storage.dialect), options)
    },
    async bots(siteId, query, filters = {}) {
      const site = await load(siteId)
      return read('bots', site, query, filters, (q) => botStats(ctx, site, q, filters))
    },
    async vitals(siteId, query) {
      const site = await load(siteId)
      return read('vitals', site, query, undefined, (q) => vitalsResult(ctx, site, q))
    },
    async journeys(siteId, query) {
      const site = await load(siteId)
      return read('journeys', site, query, undefined, (q) => journeys(ctx, site, q))
    },
    async heatmap(siteId, query) {
      const site = await load(siteId)
      return read('heatmap', site, query, undefined, (q) => heatmap(ctx, site, q))
    },
    async retention(siteId, query) {
      const site = await load(siteId)
      return read('retention', site, query, undefined, (q) => retention(ctx, site, q))
    },
    async targets(siteId) {
      return targetProgress(ctx, await load(siteId))
    },
    async export(siteId, format, table = 'events') {
      const site = await load(siteId)
      if (format === 'json') return exportJson(ctx, site)
      if (EXPORT_TABLES.includes(table)) return exportCsv(ctx, site, table)
      throw new AnalytikError('unknown export format or table')
    },
    async purge(siteId, before) {
      await load(siteId)
      if (!Number.isFinite(before)) throw new AnalytikError('before must be a timestamp')
      // No time budget: server code has no response to hurry, and every statement stays bounded.
      return purgeChunked(ctx, siteId, before)
    },
  }
}
