import type { PageGoal } from '../shared/types'
import { AnalytikError } from './context'

export const MAX_PAGE_GOALS = 20

/** Checks a list sent by an admin and returns it trimmed; throws a 400 for anything malformed. */
export function parsePageGoals(input: unknown): PageGoal[] {
  const fail = (message: string): never => {
    throw new AnalytikError(message)
  }
  if (!Array.isArray(input) || input.length > MAX_PAGE_GOALS) {
    fail(`pageGoals must be a list of up to ${MAX_PAGE_GOALS} goals`)
  }
  const names = new Set<string>()
  return (input as unknown[]).map((item): PageGoal => {
    const { name, path } = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>
    const called = typeof name === 'string' ? name.trim() : ''
    const at = typeof path === 'string' ? path.trim() : ''
    if (!called || called.length > 100) fail('a page goal needs a name of up to 100 characters')
    if (!at.startsWith('/') || at.length > 500) fail('a page goal needs a path that starts with "/"')
    if (names.has(called)) fail(`${called} is already a page goal`)
    names.add(called)
    return { name: called, path: at }
  })
}
