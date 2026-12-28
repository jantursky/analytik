import type { BreakdownRow, Dimension } from '../../shared/types'
import type { Context } from '../context'
import type { SiteRecord } from '../sites'
import { jsonText } from '../../storage/sql/json'
import { REVENUE_COLUMNS } from './overview'
import {
  EVENT_DIMENSIONS,
  sessionColumn,
  type StatsQuery,
  comparisonWindow,
  filterSql,
  pageLimit,
  ratio,
  sessionWhere,
} from './query'
import { goalRows } from './goal-rows'

interface TrafficRow {
  key: string | null
  visitors: number
  sessions: number
  pageviews: number
}

interface MoneyRow {
  key: string | null
  revenue: number
  orders: number
  customers: number
}

const ORDER = 'ORDER BY visitors DESC, sessions DESC, key'

function merge(traffic: TrafficRow[], money: MoneyRow[], limit: number, offset: number): BreakdownRow[] {
  const moneyBy = new Map(money.map((row) => [row.key ?? '', row]))
  const rows: BreakdownRow[] = traffic.map((row) => {
    const paid = moneyBy.get(row.key ?? '')
    return {
      key: row.key ?? '',
      visitors: row.visitors,
      sessions: row.sessions,
      pageviews: row.pageviews,
      revenue: paid?.revenue ?? 0,
      orders: paid?.orders ?? 0,
      conversionRate: ratio(paid?.customers ?? 0, row.visitors),
    }
  })
  // Keys that earned money in the range but had no visits in it (paid later) still show up, on the first page.
  if (offset > 0) return rows
  const seen = new Set(rows.map((row) => row.key))
  for (const row of money) {
    const key = row.key ?? ''
    if (seen.has(key) || rows.length >= limit) continue
    rows.push({
      key,
      visitors: 0,
      sessions: 0,
      pageviews: 0,
      revenue: row.revenue,
      orders: row.orders,
      conversionRate: 0,
    })
  }
  return rows
}

/** Session attributes: traffic by session start, revenue (site currency) from payments credited to those sessions. */
async function bySession(
  ctx: Context,
  site: SiteRecord,
  column: string,
  query: StatsQuery,
  limit: number,
  offset: number,
) {
  const where = sessionWhere(site.id, query)
  const filters = filterSql(query.filters, query.dialect, query.channelRules, query.pageGoals)
  const [traffic, money] = await Promise.all([
    ctx.storage.query<TrafficRow>(
      `SELECT ${column} AS key, COUNT(DISTINCT s.visitor_id) AS visitors, COUNT(*) AS sessions,
         COALESCE(SUM(s.pageviews), 0) AS pageviews
       FROM sessions s WHERE ${where.sql} GROUP BY ${column} ${ORDER} LIMIT ${limit} OFFSET ${offset}`,
      where.params,
    ),
    ctx.storage.query<MoneyRow>(
      `SELECT ${column} AS key, ${REVENUE_COLUMNS}
       FROM payments p JOIN sessions s ON s.site_id = p.site_id AND s.id = p.session_id
       WHERE p.site_id = ? AND p.ts >= ? AND p.ts < ? AND p.currency = ?${filters.sql}
       GROUP BY ${column}`,
      [site.id, query.from, query.to, site.currency, ...filters.params],
    ),
  ])
  return merge(traffic, money, limit, offset)
}

/**
 * Where the events of an event dimension come from, filtered: the events table, or, for the goals of a site with page
 * goals, the goal rows that include their page views.
 */
function eventSource(
  site: SiteRecord,
  dimension: Dimension,
  type: string,
  query: StatsQuery,
  filters: { sql: string; params: unknown[] },
): { sql: string; base: string; params: unknown[] } {
  if (dimension === 'goal' && query.pageGoals) {
    const rows = goalRows(site.id, query.pageGoals, query.from, query.to)
    return {
      sql: rows.sql,
      base: `FROM goal_rows e JOIN sessions s ON s.site_id = e.site_id AND s.id = e.session_id
        WHERE e.site_id IS NOT NULL${filters.sql}`,
      params: [...rows.params, ...filters.params],
    }
  }
  return {
    sql: '',
    base: `FROM events e JOIN sessions s ON s.site_id = e.site_id AND s.id = e.session_id
      WHERE e.site_id = ? AND e.type = ? AND e.ts >= ? AND e.ts < ?${filters.sql}`,
    params: [site.id, type, query.from, query.to, ...filters.params],
  }
}

/** Pages, goals and outbound links: traffic from events, revenue from visitors who had a matching event. */
async function byEvent(
  ctx: Context,
  site: SiteRecord,
  dimension: Dimension,
  query: StatsQuery,
  limit: number,
  offset: number,
) {
  const { type, column } = EVENT_DIMENSIONS[dimension] as { type: string; column: string }
  const filters = filterSql(query.filters, query.dialect, query.channelRules, query.pageGoals)
  const { sql: withRows, params, base } = eventSource(site, dimension, type, query, filters)
  const [traffic, money] = await Promise.all([
    ctx.storage.query<TrafficRow>(
      `${withRows} SELECT e.${column} AS key, COUNT(DISTINCT e.visitor_id) AS visitors, COUNT(DISTINCT e.session_id) AS sessions,
         COUNT(*) AS pageviews
       ${base} GROUP BY e.${column} ${ORDER} LIMIT ${limit} OFFSET ${offset}`,
      params,
    ),
    ctx.storage.query<MoneyRow>(
      `${withRows} SELECT v.key, ${REVENUE_COLUMNS}
       FROM (SELECT DISTINCT e.${column} AS key, e.visitor_id ${base}) v
       JOIN payments p ON p.site_id = ? AND p.visitor_id = v.visitor_id AND p.ts >= ? AND p.ts < ? AND p.currency = ?
       GROUP BY v.key`,
      [...params, site.id, query.from, query.to, site.currency],
    ),
  ])
  return merge(traffic, money, limit, offset)
}

/** A page counts at most this long per view, so a tab left open does not decide the average. */
const MAX_PAGE_MS = 30 * 60_000

/** D1 refuses a statement with more bound values than this. */
const MAX_BOUND_VALUES = 100

/**
 * Time on page and scroll depth of the given pages. Pings only extend the session, so a page's time is the gap to the
 * next page view of the session, and for the last page the time until the session was last seen (which pings keep
 * current); a last page nobody pinged has no time. Scroll depth is the `depth` the extras script sends with its
 * `scroll` goal. A page with neither is absent from the result.
 */
async function pageEngagement(
  ctx: Context,
  site: SiteRecord,
  query: StatsQuery,
  paths: string[],
): Promise<Map<string, { avgTimeOnPage?: number; avgScrollDepth?: number }>> {
  const filters = filterSql(query.filters, query.dialect, query.channelRules, query.pageGoals)
  const depth = jsonText('e.props', 'depth', query.dialect)
  // The scroll query binds the most besides the paths: site, range, filters and the depth expression twice.
  const room = Math.max(1, MAX_BOUND_VALUES - 3 - filters.params.length - 2 * depth.params.length)
  const result = new Map<string, { avgTimeOnPage?: number; avgScrollDepth?: number }>()
  for (let start = 0; start < paths.length; start += room) {
    const part = paths.slice(start, start + room)
    const where = `FROM events e JOIN sessions s ON s.site_id = e.site_id AND s.id = e.session_id
      WHERE e.site_id = ? AND e.ts >= ? AND e.ts < ? AND e.path IN (${part.map(() => '?').join(', ')})${filters.sql}`
    const window = [site.id, query.from, query.to, ...part, ...filters.params]
    const [time, scroll] = await Promise.all([
      ctx.storage.query<{ key: string; seconds: number }>(
        `SELECT capped.path AS key, AVG(capped.spent) / 1000.0 AS seconds FROM (
           SELECT timed.path, CASE WHEN timed.spent > ${MAX_PAGE_MS} THEN ${MAX_PAGE_MS} ELSE timed.spent END AS spent FROM (
             SELECT e.path AS path, COALESCE(LEAD(e.ts) OVER (PARTITION BY e.session_id ORDER BY e.ts), s.last_seen_at) - e.ts AS spent
             ${where} AND e.type = 'pageview'
           ) timed WHERE timed.spent > 0
         ) capped GROUP BY capped.path`,
        window,
      ),
      ctx.storage.query<{ key: string; depth: number }>(
        `SELECT e.path AS key, AVG(CAST(${depth.sql} AS REAL)) AS depth ${where} AND e.type = 'goal' AND e.name = 'scroll'
         AND ${depth.sql} IS NOT NULL GROUP BY e.path`,
        [...depth.params, ...window, ...depth.params],
      ),
    ])
    // Under half a second rounds to nothing, which is no measurement.
    for (const row of time)
      if (Math.round(row.seconds) > 0) result.set(row.key, { avgTimeOnPage: Math.round(row.seconds) })
    for (const row of scroll) result.set(row.key, { ...result.get(row.key), avgScrollDepth: Math.round(row.depth) })
  }
  return result
}

/**
 * Top values of a dimension. For pages, goals and outbound links `pageviews` counts the events
 * themselves; `conversionRate` is paying visitors over visitors. `offset` skips rows of the same ordering.
 */
export async function breakdown(
  ctx: Context,
  site: SiteRecord,
  dimension: Dimension,
  query: StatsQuery,
  limit: number,
  offset = 0,
): Promise<BreakdownRow[]> {
  const { compare, ...own } = query
  const rows = await rowsFor(ctx, site, dimension, own, limit, offset)
  if (dimension === 'page' && rows.length > 0) {
    const engagement = await pageEngagement(
      ctx,
      site,
      own,
      rows.map((row) => row.key),
    )
    for (const row of rows) Object.assign(row, engagement.get(row.key))
  }
  if (!compare || rows.length === 0) return rows
  // The same values over the comparison window, matched by key. Asked for at the largest page, so a value that was
  // small before still has its number; one that is missing had no visits then.
  const earlier = new Map(
    (await rowsFor(ctx, site, dimension, { ...own, ...comparisonWindow(own, compare) }, pageLimit(500), 0)).map(
      (row) => [row.key, row],
    ),
  )
  return rows.map((row) => {
    const { key: _key, ...before } = earlier.get(row.key) ?? {
      key: row.key,
      visitors: 0,
      sessions: 0,
      pageviews: 0,
      revenue: 0,
      orders: 0,
      conversionRate: 0,
    }
    return { ...row, previous: before }
  })
}

function rowsFor(
  ctx: Context,
  site: SiteRecord,
  dimension: Dimension,
  query: StatsQuery,
  limit: number,
  offset: number,
) {
  const column = sessionColumn(dimension, query)
  return column
    ? bySession(ctx, site, column, query, limit, offset)
    : byEvent(ctx, site, dimension, query, limit, offset)
}

/** How many rows the dimension has in the range, whatever the page. */
export async function breakdownTotal(
  ctx: Context,
  site: SiteRecord,
  dimension: Dimension,
  query: StatsQuery,
): Promise<number> {
  const column = sessionColumn(dimension, query)
  const filters = filterSql(query.filters, query.dialect, query.channelRules, query.pageGoals)
  let sql: string
  let params: unknown[]
  if (column) {
    const where = sessionWhere(site.id, query)
    sql = `SELECT COUNT(*) AS total FROM (SELECT 1 FROM sessions s WHERE ${where.sql} GROUP BY ${column}) t`
    params = where.params
  } else {
    const { type, column: eventColumn } = EVENT_DIMENSIONS[dimension] as { type: string; column: string }
    const source = eventSource(site, dimension, type, query, filters)
    sql = `${source.sql} SELECT COUNT(*) AS total FROM (SELECT 1 ${source.base} GROUP BY e.${eventColumn}) t`
    params = source.params
  }
  const [row] = await ctx.storage.query<{ total: number }>(sql, params)
  return row?.total ?? 0
}
