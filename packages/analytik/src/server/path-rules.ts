import type { PathRule } from '../shared/types'
import { AnalytikError } from './context'

export const MAX_PATH_RULES = 50
const MAX_PATTERN = 200

type Token = { kind: 'text'; text: string } | { kind: 'any' | 'segment' | 'param' }

/** `*` matches within one segment, `**` across segments, `:name` is one segment. The whole path must match. */
function tokenize(pattern: string): Token[] {
  return pattern
    .split(/(\*\*|\*|:[A-Za-z_]\w*)/)
    .map((part, index): Token => {
      if (index % 2 === 0) return { kind: 'text', text: part }
      return { kind: part === '**' ? 'any' : part === '*' ? 'segment' : 'param' }
    })
    .filter((token) => token.kind !== 'text' || token.text !== '')
}

/**
 * Matches the whole path in one pass per token (time of tokens times path length). A regular expression would do the
 * same job but backtracks exponentially on stacked wildcards such as `/**\/**\/**\/**\/x`, and the path is the
 * visitor's.
 */
function matches(tokens: readonly Token[], path: string): boolean {
  const length = path.length
  let reach = new Array<boolean>(length + 1).fill(false)
  reach[0] = true
  for (const token of tokens) {
    const next = new Array<boolean>(length + 1).fill(false)
    if (token.kind === 'text') {
      for (let at = 0; at <= length; at++)
        if (reach[at] && path.startsWith(token.text, at)) next[at + token.text.length] = true
    } else {
      // `run`: some position at or before here is reachable with no `/` in between (`**` ignores the slashes).
      let run = false
      for (let at = 0; at <= length; at++) {
        run ||= reach[at] ?? false
        if (token.kind !== 'param') next[at] = run
        if (at === length) break
        const slash = path[at] === '/'
        if (token.kind === 'param' && !slash) next[at + 1] = run
        if (slash && token.kind !== 'any') run = false
      }
    }
    reach = next
  }
  return reach[length] ?? false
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
    if (!matches(tokenize(rule.pattern), base)) continue
    return rule.type === 'exclude' ? null : rule.to
  }
  return path
}
