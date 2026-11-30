import type { PathRule } from '../shared/types'
import { AnalytikError } from './context'

export const MAX_PATH_RULES = 50
const MAX_PATTERN = 200

/** `*` matches within one segment, `**` across segments, `:name` is one segment. The whole path must match. */
function compile(pattern: string): RegExp {
  const source = pattern
    .split(/(\*\*|\*|:[A-Za-z_]\w*)/)
    .map((part, index) => {
      if (index % 2 === 0) return part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')
      return part === '**' ? '.*' : part === '*' ? '[^/]*' : '[^/]+'
    })
    .join('')
  return new RegExp(`^${source}$`)
}

/** Checks a list sent by an admin and returns it trimmed; throws a 400 for anything malformed. */
export function parsePathRules(input: unknown): PathRule[] {
  const fail = (message: string): never => {
    throw new AnalytikError(message)
  }
  if (!Array.isArray(input) || input.length > MAX_PATH_RULES) {
    fail(`pathRules must be a list of up to ${MAX_PATH_RULES} rules`)
  }
  return (input as unknown[]).map((item): PathRule => {
    const { type, pattern, to } = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>
    if (type !== 'exclude' && type !== 'rewrite') fail('a path rule is an exclude or a rewrite')
    if (typeof pattern !== 'string' || !pattern.startsWith('/') || pattern.length > MAX_PATTERN) {
      fail(`a path pattern starts with / and has at most ${MAX_PATTERN} characters`)
    }
    if (type === 'exclude') return { type, pattern: pattern as string }
    if (typeof to !== 'string' || !to.startsWith('/') || to.length > MAX_PATTERN) {
      fail(`a rewrite goes to a path that starts with / and has at most ${MAX_PATTERN} characters`)
    }
    return { type: 'rewrite', pattern: pattern as string, to: to as string }
  })
}

/** The path to store, or null when an exclude rule drops it. The first rule that matches decides. */
export function applyPathRules(rules: readonly PathRule[], path: string): string | null {
  const base = path.split('?')[0] ?? path
  for (const rule of rules) {
    if (!compile(rule.pattern).test(base)) continue
    return rule.type === 'exclude' ? null : rule.to
  }
  return path
}
