import { isPropKey } from '../../shared/dimensions'
import { randomId } from '../../shared/ids'
import type { Funnel, FunnelCondition, FunnelResult, FunnelStep, PageGoal } from '../../shared/types'
import { jsonTextInline } from '../../storage/sql/json'
import { AnalytikError, type Context } from '../context'
import type { SiteRecord } from '../sites'
import { goalCondition } from './goal-rows'
import type { Dialect } from '../../storage/types'
import { type StatsQuery, comparisonWindow, filterSql, prefixMatch } from './query'

interface FunnelRow {
  id: string
  name: string
  steps: string
  strict: number
}

const toFunnel = (row: FunnelRow): Funnel => ({
  id: row.id,
  name: row.name,
  steps: JSON.parse(row.steps) as FunnelStep[],
  ...(row.strict === 1 && { strict: true }),
})

const MAX_CONDITIONS = 3

function validateConditions(input: unknown): FunnelCondition[] {
  if (input === undefined) return []
  if (!Array.isArray(input) || input.length > MAX_CONDITIONS) {
    throw new AnalytikError(`a step takes up to ${MAX_CONDITIONS} property conditions`)
  }
  return input.map((condition: unknown): FunnelCondition => {
    const { key, value } = (condition ?? {}) as { key?: unknown; value?: unknown }
    if (typeof key !== 'string' || !isPropKey(key) || typeof value !== 'string' || !value || value.length > 500) {
      throw new AnalytikError('each property condition needs a property key and a value')
    }
    return { key, value }
  })
}

export function validateFunnel(input: unknown): { name: string; steps: FunnelStep[]; strict: boolean } {
  const body = (input ?? {}) as { name?: unknown; steps?: unknown; strict?: unknown }
  if (typeof body.name !== 'string' || !body.name.trim()) throw new AnalytikError('name is required')
  if (!Array.isArray(body.steps) || body.steps.length < 2 || body.steps.length > 10) {
    throw new AnalytikError('steps must list 2 to 10 steps')
  }
  if (body.strict !== undefined && typeof body.strict !== 'boolean') {
    throw new AnalytikError('strict must be true or false')
  }
  const steps = body.steps.map((step: unknown): FunnelStep => {
    const { type, match, props } = (step ?? {}) as { type?: unknown; match?: unknown; props?: unknown }
    if ((type !== 'page' && type !== 'goal') || typeof match !== 'string' || !match || match.length > 500) {
      throw new AnalytikError('each step needs type "page" or "goal" and a match')
    }
    const conditions = validateConditions(props)
    return { type, match, ...(conditions.length > 0 && { props: conditions }) }
  })
  return { name: body.name.trim().slice(0, 100), steps, strict: body.strict === true }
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

const funnelOf = (id: string, { name, steps, strict }: ReturnType<typeof validateFunnel>): Funnel => ({
  id,
  name,
  steps,
  ...(strict && { strict }),
})

export async function createFunnel(ctx: Context, siteId: string, input: unknown): Promise<Funnel> {
  const funnel = funnelOf(randomId(12, ctx.random), validateFunnel(input))
  await ctx.storage.run(
    'INSERT INTO funnels (id, site_id, name, steps, strict, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [funnel.id, siteId, funnel.name, JSON.stringify(funnel.steps), funnel.strict ? 1 : 0, ctx.now()],
  )
  return funnel
}

/** Changes the fields given and keeps the rest. */
export async function updateFunnel(ctx: Context, siteId: string, id: string, input: unknown): Promise<Funnel | null> {
  const current = await getFunnel(ctx, siteId, id)
  if (!current) return null
  const changes = (input ?? {}) as Partial<Record<'name' | 'steps' | 'strict', unknown>>
  const funnel = funnelOf(
    id,
    validateFunnel({
      name: changes.name ?? current.name,
      steps: changes.steps ?? current.steps,
      strict: changes.strict ?? current.strict,
    }),
  )
  await ctx.storage.run('UPDATE funnels SET name = ?, steps = ?, strict = ? WHERE site_id = ? AND id = ?', [
    funnel.name,
    JSON.stringify(funnel.steps),
    funnel.strict ? 1 : 0,
    siteId,
    id,
  ])
  return funnel
}

export async function deleteFunnel(ctx: Context, siteId: string, id: string): Promise<boolean> {
  const { changes } = await ctx.storage.run('DELETE FROM funnels WHERE site_id = ? AND id = ?', [siteId, id])
  return changes > 0
}

/** The SQL condition that picks the events of one step, and its values. */
function stepCondition(
  step: FunnelStep,
  pageGoals: readonly PageGoal[],
  dialect: Dialect,
): { sql: string; params: unknown[] } {
  let base: { sql: string; params: unknown[] }
  if (step.type === 'goal') base = goalCondition(pageGoals, step.match)
  else if (step.match.endsWith('*')) {
    const prefix = prefixMatch('e.path', step.match.slice(0, -1))
    base = { sql: `(e.type = 'pageview' AND ${prefix.sql})`, params: prefix.params }
  } else base = { sql: `(e.type = 'pageview' AND e.path = ?)`, params: [step.match] }
  const props = step.props ?? []
  return {
    sql: [base.sql, ...props.map(({ key }) => `${jsonTextInline('e.props', key, dialect)} = ?`)].join(' AND '),
    params: [...base.params, ...props.map(({ value }) => value)],
  }
}

/**
 * How many visitors reached each step within `[from, to)`. The range and filters are bound once, in the first CTE;
 * the steps read from it, which keeps ten steps under D1's limit of bound values.
 *
 * Normally a step takes each visitor's first matching event after the event they reached the step before with
 * (events are ordered by time, then id). In strict order it must be the visitor's very next page view or goal, so
 * events are numbered and every possible start is kept, as a later one may be the one that continues.
 */
async function stepCounts(
  ctx: Context,
  site: SiteRecord,
  funnel: Funnel,
  query: StatsQuery,
  { from, to }: { from: number; to: number },
): Promise<number[]> {
  const filters = filterSql(query.filters, query.dialect, query.channelRules, query.pageGoals)
  const strict = funnel.strict === true
  const params: unknown[] = [site.id, from, to, ...filters.params]
  // Filters are costly enough to run once; without them each step reads the events through their index.
  const ctes = [
    `filtered AS ${filters.sql ? '' : 'NOT '}MATERIALIZED (
      SELECT e.visitor_id, e.ts, e.id, e.type, e.name, e.path, e.props
      FROM events e
      JOIN sessions s ON s.site_id = e.site_id AND s.id = e.session_id
      WHERE e.site_id = ? AND e.ts >= ? AND e.ts < ?${filters.sql}
    )`,
  ]
  if (strict) {
    ctes.push(`ordered AS MATERIALIZED (
      SELECT *, ROW_NUMBER() OVER (PARTITION BY visitor_id ORDER BY ts, id) AS seq
      FROM filtered WHERE type IN ('pageview', 'goal')
    )`)
  }
  funnel.steps.forEach((step, index) => {
    const condition = stepCondition(step, site.pageGoals, query.dialect)
    params.push(...condition.params)
    const previous = `JOIN step${index - 1} p ON p.visitor_id = e.visitor_id`
    // MATERIALIZED: each step is computed once, not again for every step after it.
    if (strict) {
      const after = index === 0 ? '' : `${previous} AND e.seq = p.seq + 1`
      ctes.push(`step${index} AS MATERIALIZED (
        SELECT e.visitor_id, e.seq FROM ordered e ${after} WHERE ${condition.sql}
      )`)
      return
    }
    const after = index === 0 ? '' : `${previous} AND (e.ts > p.ts OR (e.ts = p.ts AND e.id > p.id))`
    ctes.push(`step${index} AS MATERIALIZED (
      SELECT visitor_id, ts, id FROM (
        SELECT e.visitor_id, e.ts, e.id, ROW_NUMBER() OVER (PARTITION BY e.visitor_id ORDER BY e.ts, e.id) AS rn
        FROM filtered e ${after} WHERE ${condition.sql}
      ) ranked WHERE rn = 1
    )`)
  })
  const people = strict ? 'COUNT(DISTINCT visitor_id)' : 'COUNT(*)'
  const rows = await ctx.storage.query<{ step: number | string; n: number | string }>(
    `WITH ${ctes.join(',\n')}
     ${funnel.steps.map((_, index) => `SELECT ${index} AS step, ${people} AS n FROM step${index}`).join('\n UNION ALL ')}`,
    params,
  )
  return funnel.steps.map((_, index) => Number(rows.find((row) => Number(row.step) === index)?.n ?? 0))
}

/**
 * Visitors who completed the steps in order within the range, and how many dropped off at each step. The database
 * does the work, so no row cap applies and `truncated` is always false.
 */
export async function funnelResult(
  ctx: Context,
  site: SiteRecord,
  funnel: Funnel,
  query: StatsQuery,
): Promise<FunnelResult> {
  const counts = await stepCounts(ctx, site, funnel, query, query)
  const earlier = query.compare
    ? await stepCounts(ctx, site, funnel, query, comparisonWindow(query, query.compare))
    : undefined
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
        ...(earlier && { previous: earlier[index] ?? 0 }),
      }
    }),
  }
}
