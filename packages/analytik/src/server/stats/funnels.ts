import { randomId } from '../../shared/ids'
import type { Funnel, FunnelResult, FunnelStep } from '../../shared/types'
import { AnalytikError, type Context } from '../context'
import type { SiteRecord } from '../sites'
import { type StatsQuery, filterSql, prefixMatch } from './query'

interface FunnelRow {
  id: string
  name: string
  steps: string
}

const toFunnel = (row: FunnelRow): Funnel => ({
  id: row.id,
  name: row.name,
  steps: JSON.parse(row.steps) as FunnelStep[],
})

export function validateFunnel(input: unknown): { name: string; steps: FunnelStep[] } {
  const body = (input ?? {}) as { name?: unknown; steps?: unknown }
  if (typeof body.name !== 'string' || !body.name.trim()) throw new AnalytikError('name is required')
  if (!Array.isArray(body.steps) || body.steps.length < 2 || body.steps.length > 10) {
    throw new AnalytikError('steps must list 2 to 10 steps')
  }
  const steps = body.steps.map((step: unknown): FunnelStep => {
    const { type, match } = (step ?? {}) as { type?: unknown; match?: unknown }
    if ((type !== 'page' && type !== 'goal') || typeof match !== 'string' || !match || match.length > 500) {
      throw new AnalytikError('each step needs type "page" or "goal" and a match')
    }
    return { type, match }
  })
  return { name: body.name.trim().slice(0, 100), steps }
}

export async function listFunnels(ctx: Context, siteId: string): Promise<Funnel[]> {
  const rows = await ctx.storage.query<FunnelRow>('SELECT * FROM funnels WHERE site_id = ? ORDER BY created_at, id', [
    siteId,
  ])
  return rows.map(toFunnel)
}

export async function getFunnel(ctx: Context, siteId: string, id: string): Promise<Funnel | null> {
  const [row] = await ctx.storage.query<FunnelRow>('SELECT * FROM funnels WHERE site_id = ? AND id = ?', [siteId, id])
  return row ? toFunnel(row) : null
}

export async function createFunnel(ctx: Context, siteId: string, input: unknown): Promise<Funnel> {
  const { name, steps } = validateFunnel(input)
  const funnel = { id: randomId(12, ctx.random), name, steps }
  await ctx.storage.run('INSERT INTO funnels (id, site_id, name, steps, created_at) VALUES (?, ?, ?, ?, ?)', [
    funnel.id,
    siteId,
    name,
    JSON.stringify(steps),
    ctx.now(),
  ])
  return funnel
}

export async function deleteFunnel(ctx: Context, siteId: string, id: string): Promise<boolean> {
  const { changes } = await ctx.storage.run('DELETE FROM funnels WHERE site_id = ? AND id = ?', [siteId, id])
  return changes > 0
}

/** The SQL condition that picks the events of one step, and its values. */
function stepCondition(step: FunnelStep): { sql: string; params: unknown[] } {
  if (step.type === 'goal') return { sql: `(e.type = 'goal' AND e.name = ?)`, params: [step.match] }
  if (step.match.endsWith('*')) {
    const prefix = prefixMatch('e.path', step.match.slice(0, -1))
    return { sql: `(e.type = 'pageview' AND ${prefix.sql})`, params: prefix.params }
  }
  return { sql: `(e.type = 'pageview' AND e.path = ?)`, params: [step.match] }
}

/**
 * Visitors who completed the steps in order within the range, and how many dropped off at each step. The database
 * does the work: for each step, the first matching event of each visitor that comes after the visitor's event of the
 * step before (events are ordered by time, then id), so no row cap applies and `truncated` is always false.
 */
export async function funnelResult(
  ctx: Context,
  site: SiteRecord,
  funnel: Funnel,
  query: StatsQuery,
): Promise<FunnelResult> {
  const filters = filterSql(query.filters, query.dialect, query.channelRules)
  const params: unknown[] = []
  const stages = funnel.steps.map((step, index) => {
    const condition = stepCondition(step)
    // The first event of each visitor for this step, after the event the visitor reached the step before with.
    const after =
      index === 0
        ? ''
        : `JOIN step${index - 1} p ON p.visitor_id = e.visitor_id AND (e.ts > p.ts OR (e.ts = p.ts AND e.id > p.id))`
    params.push(site.id, query.from, query.to, ...condition.params, ...filters.params)
    // MATERIALIZED: each step is computed once, not again for every step after it.
    return `step${index} AS MATERIALIZED (
      SELECT visitor_id, ts, id FROM (
        SELECT e.visitor_id, e.ts, e.id, ROW_NUMBER() OVER (PARTITION BY e.visitor_id ORDER BY e.ts, e.id) AS rn
        FROM events e
        JOIN sessions s ON s.site_id = e.site_id AND s.id = e.session_id
        ${after}
        WHERE e.site_id = ? AND e.ts >= ? AND e.ts < ? AND ${condition.sql}${filters.sql}
      ) ranked WHERE rn = 1
    )`
  })
  const rows = await ctx.storage.query<{ step: number | string; n: number | string }>(
    `WITH ${stages.join(',\n')}
     ${funnel.steps.map((_, index) => `SELECT ${index} AS step, COUNT(*) AS n FROM step${index}`).join('\n UNION ALL ')}`,
    params,
  )
  const counts = funnel.steps.map((_, index) => Number(rows.find((row) => Number(row.step) === index)?.n ?? 0))
  return {
    funnel,
    truncated: false,
    steps: funnel.steps.map((step, index) => {
      const previous = index === 0 ? undefined : counts[index - 1]
      const visitors = counts[index] ?? 0
      return {
        match: step.match,
        visitors,
        dropOff: previous === undefined || previous === 0 ? null : (previous - visitors) / previous,
      }
    }),
  }
}
