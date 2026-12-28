import { CHANNELS, type Channel } from '../shared/channels'
import type { ChannelRule } from '../shared/types'
import { AnalytikError } from './context'

export const MAX_CHANNEL_RULES = 50
const HOST = /^[a-z0-9]([a-z0-9.-]{0,98}[a-z0-9])?$/
const TAG = /^[a-z0-9][a-z0-9._-]{0,63}$/

/** Checks a list sent by an admin and returns it normalised (lowercase values); throws a 400 for anything malformed. */
export function parseChannelRules(input: unknown): ChannelRule[] {
  const fail = (message: string): never => {
    throw new AnalytikError(message)
  }
  if (!Array.isArray(input) || input.length > MAX_CHANNEL_RULES) {
    fail(`channelRules must be a list of up to ${MAX_CHANNEL_RULES} rules`)
  }
  return (input as unknown[]).map((item): ChannelRule => {
    const { type, value, channel } = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>
    if (type !== 'host' && type !== 'tag') fail('a channel rule matches a host or a tag')
    const text =
      typeof value === 'string'
        ? value
            .trim()
            .toLowerCase()
            .replace(/^www\./, '')
        : ''
    if (!(type === 'host' ? HOST : TAG).test(text)) {
      fail(
        type === 'host'
          ? 'a host is letters, digits, dots and dashes'
          : 'a tag is letters, digits, dots, dashes and underscores',
      )
    }
    if (!CHANNELS.includes(channel as Channel)) fail(`a channel is one of ${CHANNELS.join(', ')}`)
    return { type: type as 'host' | 'tag', value: text, channel: channel as Channel }
  })
}

/**
 * The SQL that gives a session its channel under the site's rules: the first rule that matches the referrer host (the
 * host itself or a subdomain), `utm_source` or `ref` decides, and a session no rule matches keeps its stored channel.
 * Values are checked by `parseChannelRules` to hold only letters, digits and `.-_`, and a channel is one of a fixed
 * list, so they are written into the SQL as literals; an unchecked value is skipped rather than trusted.
 */
export function channelSql(rules: readonly ChannelRule[] | undefined): string {
  const valid = (rules ?? []).filter(
    (rule) => CHANNELS.includes(rule.channel) && (rule.type === 'host' ? HOST : TAG).test(rule.value),
  )
  if (valid.length === 0) return 's.channel'
  // A subdomain ends in `.host`: compared with `substr`, because D1 limits a LIKE pattern to 50 bytes.
  const branches = valid.map(({ type, value, channel }) =>
    type === 'host'
      ? `WHEN s.referrer_domain = '${value}' OR substr(s.referrer_domain, length(s.referrer_domain) - ${value.length}) = '.${value}' THEN '${channel}'`
      : `WHEN LOWER(s.utm_source) = '${value}' OR LOWER(s.ref) = '${value}' THEN '${channel}'`,
  )
  return `(CASE ${branches.join(' ')} ELSE s.channel END)`
}
