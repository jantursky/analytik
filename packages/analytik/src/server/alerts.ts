import { DAY, HOUR, startOfBucket } from '../shared/time'
import type { AlertRule } from '../shared/types'
import type { Context } from './context'
import type { SiteRecord } from './sites'
import { goalCondition } from './stats/goal-rows'

/** The last full hour or day in the site's time zone, and the same one a week earlier. */
export function alertWindows(now: number, window: AlertRule['window'], timeZone: string) {
  if (window === 'hour') {
    const to = startOfBucket(now, 'hour', timeZone)
    const from = to - HOUR
    return { from, to, baseFrom: from - 7 * DAY, baseTo: to - 7 * DAY }
  }
  const to = startOfBucket(now, 'day', timeZone)
  const from = startOfBucket(to - 1, 'day', timeZone)
  // Noon, so that a clock change in the week between cannot move the date.
  const weekBefore = (start: number): number => startOfBucket(start - 7 * DAY + 12 * HOUR, 'day', timeZone)
  return { from, to, baseFrom: weekBefore(from), baseTo: weekBefore(to) }
}

export function alertFires(rule: AlertRule, current: number, previous: number): boolean {
  if (previous < rule.minimum) return false
  // Compared without dividing, so a change of exactly the percentage counts.
  const change = (current - previous) * 100
  return rule.direction === 'up' ? change >= rule.percent * previous : -change >= rule.percent * previous
}

async function count(ctx: Context, site: SiteRecord, rule: AlertRule, from: number, to: number): Promise<number> {
  const goal = goalCondition(site.pageGoals, rule.goal ?? '')
  const [row] =
    rule.metric === 'goal'
      ? await ctx.storage.query<{ n: number | string }>(
          `SELECT COUNT(*) AS n FROM events e WHERE e.site_id = ? AND e.ts >= ? AND e.ts < ? AND ${goal.sql}`,
          [site.id, from, to, ...goal.params],
        )
      : await ctx.storage.query<{ n: number | string }>(
          'SELECT COUNT(DISTINCT visitor_id) AS n FROM sessions WHERE site_id = ? AND started_at >= ? AND started_at < ?',
          [site.id, from, to],
        )
  return Number(row?.n ?? 0)
}

/** The two counts a rule compares, or null when it has nothing to report now. */
export async function checkAlert(ctx: Context, site: SiteRecord, rule: AlertRule) {
  const { from, to, baseFrom, baseTo } = alertWindows(ctx.now(), rule.window, site.timezone)
  const previous = await count(ctx, site, rule, baseFrom, baseTo)
  if (previous < rule.minimum) return null
  const current = await count(ctx, site, rule, from, to)
  if (!alertFires(rule, current, previous)) return null
  return { current, previous, change: Math.round(((current - previous) / previous) * 100), from, to }
}
