import type { AlertRule } from '../shared/types'
import { AnalytikError } from './context'

export const MAX_ALERT_RULES = 10

/** What makes two rules the same alert: it is sent at most once a day, whatever its percentage becomes. */
export const alertRuleKey = (rule: AlertRule): string =>
  JSON.stringify([rule.metric, rule.goal ?? null, rule.window, rule.direction])

const whole = (value: unknown, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= max

/** Checks a list of alert rules field by field; unknown fields are dropped. */
export function parseAlertRules(value: unknown): AlertRule[] {
  const fail = (message: string): never => {
    throw new AnalytikError(message)
  }
  if (!Array.isArray(value) || value.length > MAX_ALERT_RULES) {
    fail(`alertRules must be a list of up to ${MAX_ALERT_RULES} rules`)
  }
  const seen = new Set<string>()
  return (value as unknown[]).map((item) => {
    const input = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>
    const { metric, window, direction, percent, minimum } = input
    if (metric !== 'visitors' && metric !== 'goal') fail('metric must be visitors or goal')
    if (window !== 'hour' && window !== 'day') fail('window must be hour or day')
    if (direction !== 'up' && direction !== 'down') fail('direction must be up or down')
    const most = direction === 'up' ? 10_000 : 100
    if (!whole(percent, most)) fail(`percent must be a whole number from 1 to ${most}`)
    if (!whole(minimum, 1_000_000_000)) fail('minimum must be a whole number from 1 to 1,000,000,000')
    const rule = { metric, window, direction, percent, minimum } as AlertRule
    if (metric === 'goal') {
      const goal = typeof input.goal === 'string' ? input.goal.trim() : ''
      if (!goal || goal.length > 100) fail('an alert on a goal needs its name, up to 100 characters')
      rule.goal = goal
    }
    const key = alertRuleKey(rule)
    if (seen.has(key)) fail('two alert rules watch the same thing')
    seen.add(key)
    return rule
  })
}
