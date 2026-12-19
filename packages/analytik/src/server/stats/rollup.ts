import type { Rollup } from '../../shared/types'
import { placeholders } from '../../storage/sql/statements'
import type { Context } from '../context'
import type { SiteRecord } from '../sites'

// Sites per query: D1 binds at most 100 parameters.
const CHUNK = 50

/** Visitors and page views in `[from, to)` of each of the sites, and their sums. */
export async function rollup(ctx: Context, sites: SiteRecord[], from: number, to: number): Promise<Rollup> {
  const found = new Map<string, { visitors: number; pageviews: number }>()
  for (let start = 0; start < sites.length; start += CHUNK) {
    const ids = sites.slice(start, start + CHUNK).map((site) => site.id)
    const rows = await ctx.storage.query<{ site_id: string; visitors: number | string; pageviews: number | string }>(
      `SELECT site_id, COUNT(DISTINCT visitor_id) AS visitors, COALESCE(SUM(pageviews), 0) AS pageviews FROM sessions
       WHERE site_id IN (${placeholders(ids.length)}) AND started_at >= ? AND started_at < ? GROUP BY site_id`,
      [...ids, from, to],
    )
    for (const row of rows) {
      found.set(row.site_id, { visitors: Number(row.visitors), pageviews: Number(row.pageviews) })
    }
  }
  const rows = sites.map(({ id }) => ({ siteId: id, visitors: 0, pageviews: 0, ...found.get(id) }))
  return {
    from,
    to,
    visitors: rows.reduce((sum, row) => sum + row.visitors, 0),
    pageviews: rows.reduce((sum, row) => sum + row.pageviews, 0),
    sites: rows,
  }
}
