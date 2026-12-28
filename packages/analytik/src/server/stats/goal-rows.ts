import type { PageGoal } from '../../shared/types'

/**
 * What counts as a goal: the goal events a site sends, and the visits to the pages it named as goals. A goal event and
 * a page goal of one name are one goal.
 */

export interface GoalSql {
  sql: string
  params: unknown[]
}

const length = (text: string): number => Array.from(text).length

/** The condition that the page view `alias` is on the path of a page goal. */
function onPath(alias: string, path: string): GoalSql {
  if (!path.endsWith('*')) return { sql: `${alias}.path = ?`, params: [path] }
  const prefix = path.slice(0, -1)
  return { sql: `substr(${alias}.path, 1, ${length(prefix)}) = ?`, params: [prefix] }
}

/** The condition that the event `alias` is the goal `name`. */
export function goalCondition(pageGoals: readonly PageGoal[] | undefined, name: string, alias = 'e'): GoalSql {
  const event = { sql: `(${alias}.type = 'goal' AND ${alias}.name = ?)`, params: [name] as unknown[] }
  const page = (pageGoals ?? []).find((goal) => goal.name === name)
  if (!page) return event
  const path = onPath(alias, page.path)
  return { sql: `(${event.sql} OR (${alias}.type = 'pageview' AND ${path.sql}))`, params: [name, ...path.params] }
}

/** The page views that count towards any of these page goals, or null for none. */
export function pageViewsOf(pageGoals: readonly PageGoal[], alias: string): GoalSql | null {
  if (pageGoals.length === 0) return null
  const paths = pageGoals.map((goal) => onPath(alias, goal.path))
  return {
    sql: `(${alias}.type = 'pageview' AND (${paths.map((path) => path.sql).join(' OR ')}))`,
    params: paths.flatMap((path) => path.params),
  }
}

/**
 * The `WITH` clause of a table `goal_rows`, one row per goal reached in `[from, to)`: the goal events, and a page view
 * once for every page goal it is on, under that goal's name. The page goals are joined as a table, so twenty of them
 * cost two bound values each and the site and range are bound only twice.
 */
export function goalRows(siteId: string, pageGoals: readonly PageGoal[], from: number, to: number): GoalSql {
  const columns = 'e.site_id, e.session_id, e.visitor_id, e.ts'
  const range = 'e.site_id = ? AND e.ts >= ? AND e.ts < ?'
  const goals = pageGoals.map((goal) => {
    const prefix = goal.path.endsWith('*')
    const path = prefix ? goal.path.slice(0, -1) : goal.path
    // The length of a prefix to compare, or 0 for the whole path; an integer computed here, so inlining it is safe.
    return { row: `(?, ?, ${prefix ? length(path) : 0})`, params: [goal.name, path] }
  })
  return {
    sql: `WITH page_goals (name, path, prefix) AS (VALUES ${goals.map((goal) => goal.row).join(', ')}),
      goal_rows AS (
        SELECT ${columns}, e.name FROM events e WHERE ${range} AND e.type = 'goal'
        UNION ALL
        SELECT ${columns}, g.name FROM events e JOIN page_goals g
          ON CASE WHEN g.prefix = 0 THEN e.path = g.path ELSE substr(e.path, 1, g.prefix) = g.path END
          WHERE ${range} AND e.type = 'pageview'
      )`,
    params: [...goals.flatMap((goal) => goal.params), siteId, from, to, siteId, from, to],
  }
}
