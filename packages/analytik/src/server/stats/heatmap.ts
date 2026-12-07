import { weekdayAndHour } from '../../shared/time'
import type { HeatmapResult } from '../../shared/types'
import type { Context } from '../context'
import type { SiteRecord } from '../sites'
import { type StatsQuery, sessionWhere } from './query'

/** Sessions are counted per quarter of an hour in UTC, so a zone that is off by 30 or 45 minutes still lands right. */
const QUARTER = 15 * 60_000

/**
 * Visitors per weekday and hour of the day in the query's time zone, over sessions that started in the range.
 * `cells[weekday][hour]` with Monday as weekday 0. A visitor who came in two hours counts in both, so a cell is the
 * traffic of that slot, summed over the days of the range.
 */
export async function heatmap(ctx: Context, site: SiteRecord, query: StatsQuery): Promise<HeatmapResult> {
  const where = sessionWhere(site.id, query)
  const rows = await ctx.storage.query<{ quarter: number | string; visitors: number | string }>(
    `SELECT s.started_at / ${QUARTER} AS quarter, COUNT(DISTINCT s.visitor_id) AS visitors
     FROM sessions s WHERE ${where.sql} GROUP BY s.started_at / ${QUARTER}`,
    where.params,
  )
  const counts = new Array<number>(7 * 24).fill(0)
  for (const row of rows) {
    const slot = weekdayAndHour(Number(row.quarter) * QUARTER, query.tz)
    const at = slot.weekday * 24 + slot.hour
    counts[at] = (counts[at] ?? 0) + Number(row.visitors)
  }
  const cells = Array.from({ length: 7 }, (_, day) => counts.slice(day * 24, day * 24 + 24))
  return { from: query.from, to: query.to, tz: query.tz, cells }
}
