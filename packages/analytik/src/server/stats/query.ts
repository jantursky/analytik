import { fromBase64, toBase64Url } from '../../shared/crypto'
import { DAY, clampInterval, isValidTimeZone, startOfBucket } from '../../shared/time'
import { DIMENSIONS, PROP_PREFIX, isFilterKey } from '../../shared/dimensions'
import type {
  ChannelRule,
  Comparison,
  Dimension,
  FilterKey,
  Filters,
  Interval,
  Page,
  PageGoal,
  Query,
} from '../../shared/types'
import { jsonText } from '../../storage/sql/json'
import { placeholders } from '../../storage/sql/statements'
import type { Dialect } from '../../storage/types'
import { AnalytikError, type Context } from '../context'
import type { SiteRecord } from '../sites'
import { channelSql } from '../channel-rules'
import { pageViewsOf } from './goal-rows'
import type { PageOptions } from '../types'

export { DIMENSIONS }

/** Dimensions stored on the session row, and their column. */
export const SESSION_COLUMNS: Partial<Record<Dimension, string>> = {
  channel: 'channel',
  source: 'source',
  referrer: 'referrer_domain',
  campaign: 'utm_campaign',
  medium: 'utm_medium',
  term: 'utm_term',
  content: 'utm_content',
  ref: 'ref',
  entry: 'entry_page',
  exit: 'exit_page',
  country: 'country',
  region: 'region',
  city: 'city',
  browser: 'browser',
  browser_version: 'browser_version',
  os: 'os',
  os_version: 'os_version',
  device: 'device',
  screen: 'screen_bucket',
  language: 'language',
  hostname: 'hostname',
}

/** The SQL for a session dimension: its column, or for the channel the column as the site's rules read it. */
export function sessionColumn(dimension: Dimension, query: StatsQuery): string | undefined {
  const column = SESSION_COLUMNS[dimension]
  if (!column) return undefined
  return dimension === 'channel' ? channelSql(query.channelRules) : `s.${column}`
}

/** Dimensions that come from events: the event type and the column holding the key. */
export const EVENT_DIMENSIONS: Partial<Record<Dimension, { type: string; column: 'path' | 'name' }>> = {
  page: { type: 'pageview', column: 'path' },
  event: { type: 'goal', column: 'name' },
  goal: { type: 'goal', column: 'name' },
  outbound: { type: 'outbound', column: 'name' },
}

/** Filter values per dimension; several values for one dimension match any of them. */
export type FilterValues = Partial<Record<FilterKey, string[]>>

export interface StatsQuery {
  from: number
  to: number
  interval: Interval
  tz: string
  filters: FilterValues
  /** A share link's own filter, applied on top of `filters` so that nothing the viewer asks for can replace it. */
  locked?: FilterValues
  /** The storage's dialect, for the filters that read inside JSON. */
  dialect: Dialect
  /** The site's channel rules, applied here instead of to stored sessions. */
  channelRules?: ChannelRule[]
  /** The site's page goals, which count page views as goals when reports are read. */
  pageGoals?: PageGoal[]
  /** Set when the response should carry the comparison period too. */
  compare?: Comparison
}

export interface Fragment {
  sql: string
  params: unknown[]
}

export const COMPARISONS: readonly Comparison[] = ['previous', 'year']

/** `[from, to)` of the period to compare with: the same length just before, or the same dates a year earlier. */
export function comparisonWindow(
  query: Pick<StatsQuery, 'from' | 'to'>,
  compare: Comparison,
): { from: number; to: number } {
  if (compare === 'previous') return { from: query.from - (query.to - query.from), to: query.from }
  const back = (ms: number): number => {
    const date = new Date(ms)
    date.setUTCFullYear(date.getUTCFullYear() - 1)
    return date.getTime()
  }
  return { from: back(query.from), to: back(query.to) }
}

export function isDimension(value: string): value is Dimension {
  return (DIMENSIONS as readonly string[]).includes(value)
}

/**
 * `column` starts with `prefix`, compared with `substr` instead of LIKE so it is case-sensitive on every
 * database, like exact matches. Both count characters (code points); the length is an integer computed
 * here, so inlining it is safe.
 */
export function prefixMatch(column: string, prefix: string): Fragment {
  return { sql: `substr(${column}, 1, ${Array.from(prefix).length}) = ?`, params: [prefix] }
}

/**
 * Splits a filter value: `a|b` is either, and a leading `!` turns the whole list around (`!a|b` is neither). Negated
 * values are kept with a `!` in front, which `matchValues` understands. A value that really starts with `!` cannot be
 * filtered exactly.
 */
export function parseFilterValue(raw: string): string[] {
  const negate = raw.startsWith('!')
  const values = (negate ? raw.slice(1) : raw).split('|')
  return negate ? values.map((value) => `!${value}`) : values
}

/** The condition that `column` is one of `values` (no negation): `''` is unknown, `*x*` contains, `x*` starts with. */
function anyOf(column: string, values: string[]): Fragment {
  const parts: string[] = []
  const params: unknown[] = []
  const exact: string[] = []
  for (const value of values) {
    if (value === '') parts.push(`${column} IS NULL`)
    else if (value.length >= 3 && value.startsWith('*') && value.endsWith('*')) {
      // replace() instead of instr() or position(): the same on every database, and case-sensitive like exact matches.
      parts.push(`replace(${column}, ?, '') <> ${column}`)
      params.push(value.slice(1, -1))
    } else if (value.endsWith('*')) {
      const prefix = prefixMatch(column, value.slice(0, -1))
      parts.push(prefix.sql)
      params.push(...prefix.params)
    } else exact.push(value)
  }
  if (exact.length > 0) {
    parts.push(`${column} IN (${placeholders(exact.length)})`)
    params.push(...exact)
  }
  return { sql: `(${parts.join(' OR ')})`, params }
}

/** The same matching as `anyOf`, for a name known here. */
function nameMatches(name: string, values: readonly string[]): boolean {
  return values.some((value) => {
    if (value.length >= 3 && value.startsWith('*') && value.endsWith('*')) return name.includes(value.slice(1, -1))
    return value.endsWith('*') ? name.startsWith(value.slice(0, -1)) : name === value
  })
}

/** Whether a value is a negated one, see `parseFilterValue`. */
export const isNegated = (value: string): boolean => value.startsWith('!')

/**
 * `''` matches unknown (NULL), `x*` matches a prefix, `*x*` contains `x`, anything else matches exactly. A value
 * with a `!` in front is excluded: unknown counts as not matching, so `!Direct` keeps visits without a value.
 */
export function matchValues(column: string, values: string[]): Fragment {
  const include = values.filter((value) => !isNegated(value))
  const exclude = values.filter(isNegated).map((value) => value.slice(1))
  const parts: string[] = []
  const params: unknown[] = []
  if (include.length > 0) {
    const match = anyOf(column, include)
    parts.push(match.sql)
    params.push(...match.params)
  }
  if (exclude.length > 0) {
    const known = exclude.includes('')
    const rest = exclude.filter((value) => value !== '')
    const match = rest.length > 0 ? anyOf(column, rest) : null
    if (known) parts.push(match ? `(${column} IS NOT NULL AND NOT ${match.sql})` : `${column} IS NOT NULL`)
    else if (match) parts.push(`(${column} IS NULL OR NOT ${match.sql})`)
    if (match) params.push(...match.params)
  }
  return { sql: parts.length === 1 ? (parts[0] ?? '') : `(${parts.join(' AND ')})`, params }
}

/** ` AND ...` conditions restricting sessions `s` by the filters. */
export function filterSql(
  filters: FilterValues,
  dialect: Dialect,
  channelRules?: readonly ChannelRule[],
  pageGoals: readonly PageGoal[] = [],
): Fragment {
  const parts: string[] = []
  const params: unknown[] = []
  // A property filter and a goal or event filter must be met by the same event.
  const names = (['goal', 'event'] as const).flatMap((dimension) => {
    // Excluded names do not tie a property to an event, only the ones asked for do.
    const values = filters[dimension]?.filter((value) => !isNegated(value))
    return values && values.length > 0 ? [matchValues('fe.name', values)] : []
  })
  for (const [key, values] of Object.entries(filters) as [FilterKey, string[]][]) {
    if (values.length === 0) continue
    const include = values.filter((value) => !isNegated(value))
    const exclude = values.filter(isNegated).map((value) => value.slice(1))
    if (key.startsWith(PROP_PREFIX)) {
      const value = jsonText('fe.props', key.slice(PROP_PREFIX.length), dialect)
      const same = names.map((name) => ` AND ${name.sql}`).join('')
      const exists = (list: string[], not: boolean) => {
        parts.push(
          `${not ? 'NOT ' : ''}EXISTS (SELECT 1 FROM events fe WHERE fe.site_id = s.site_id AND fe.session_id = s.id AND fe.type IN ('goal', 'pageview') AND ${value.sql} IN (${placeholders(list.length)})${same})`,
        )
        params.push(...value.params, ...list, ...names.flatMap((name) => name.params))
      }
      if (include.length > 0) exists(include, false)
      if (exclude.length > 0) exists(exclude, true)
      continue
    }
    const column = SESSION_COLUMNS[key as Dimension]
    const event = EVENT_DIMENSIONS[key as Dimension]
    if (column) {
      const match = matchValues(key === 'channel' ? channelSql(channelRules) : `s.${column}`, values)
      parts.push(match.sql)
      params.push(...match.params)
    } else if (event) {
      // Excluding a page or event means the visit has none that matches.
      const exists = (list: string[], not: boolean) => {
        const match = anyOf(`fe.${event.column}`, list)
        // A goal filter is also met by the page views of the page goals it names.
        const pages =
          key === 'goal'
            ? pageViewsOf(
                pageGoals.filter((goal) => nameMatches(goal.name, list)),
                'fe',
              )
            : null
        const condition = pages ? `((fe.type = ? AND ${match.sql}) OR ${pages.sql})` : `fe.type = ? AND ${match.sql}`
        parts.push(
          `${not ? 'NOT ' : ''}EXISTS (SELECT 1 FROM events fe WHERE fe.site_id = s.site_id AND fe.session_id = s.id AND ${condition})`,
        )
        params.push(event.type, ...match.params, ...(pages?.params ?? []))
      }
      if (include.length > 0) exists(include, false)
      if (exclude.length > 0) exists(exclude, true)
    }
  }
  return { sql: parts.map((part) => ` AND ${part}`).join(''), params }
}

/** The viewer's filters and, apart from them, the locked ones: both have to be met. */
export function queryFilterSql(query: StatsQuery): Fragment {
  const sql = (filters: FilterValues) => filterSql(filters, query.dialect, query.channelRules, query.pageGoals)
  const own = sql(query.filters)
  if (!query.locked) return own
  const locked = sql(query.locked)
  return { sql: own.sql + locked.sql, params: [...own.params, ...locked.params] }
}

/** Whether the query leaves any visit out. */
export const isFiltered = (query: StatsQuery): boolean => hasFilters(query.filters) || hasFilters(query.locked ?? {})

export function hasFilters(filters: FilterValues): boolean {
  return Object.values(filters).some((values) => (values?.length ?? 0) > 0)
}

/** Sessions of the site that started in `[from, to)` and match the filters. */
export function sessionWhere(siteId: string, query: StatsQuery, from = query.from, to = query.to): Fragment {
  const filters = queryFilterSql(query)
  return {
    sql: `s.site_id = ? AND s.started_at >= ? AND s.started_at < ?${filters.sql}`,
    params: [siteId, from, to, ...filters.params],
  }
}

/** Turns the public `Query` into the validated internal form, defaulting to the site's timezone. */
export function toStatsQuery(
  // Page goals may be left out, as a site has none until it names them.
  site: Omit<SiteRecord, 'pageGoals'> & Partial<Pick<SiteRecord, 'pageGoals'>>,
  query: Query,
  dialect: Dialect,
): StatsQuery {
  const tz = query.tz ?? site.timezone
  if (!isValidTimeZone(tz)) throw new AnalytikError('tz must be an IANA time zone')
  if (!Number.isFinite(query.from) || !Number.isFinite(query.to) || query.from >= query.to) {
    throw new AnalytikError('from must be before to')
  }
  const filters: FilterValues = {}
  for (const [key, value] of Object.entries(query.filters ?? ({} satisfies Filters))) {
    if (!isFilterKey(key)) throw new AnalytikError(`unknown filter "${key.slice(0, 64)}"`, 400, 'invalid_filter')
    if (value !== undefined) filters[key] = parseFilterValue(value)
  }
  const compare = query.compare && COMPARISONS.includes(query.compare) ? query.compare : undefined
  return {
    from: query.from,
    to: query.to,
    interval: clampInterval(query.from, query.to, query.interval),
    tz,
    filters,
    dialect,
    ...(site.channelRules.length > 0 && { channelRules: site.channelRules }),
    ...(site.pageGoals?.length && { pageGoals: site.pageGoals }),
    ...(compare && { compare }),
  }
}

/** The last 30 days including today, in the given timezone. */
export function defaultRange(now: number, tz: string): { from: number; to: number } {
  return { from: startOfBucket(now - 29 * DAY, 'day', tz), to: now }
}

export function pageLimit(limit: number | undefined): number {
  return Math.max(1, Math.min(500, Math.trunc(limit ?? 50) || 50))
}

const decoder = new TextDecoder()
const encoder = new TextEncoder()

/** Opaque keyset cursor: the sort timestamp and id of the last row returned. */
export function encodeCursor(ts: number, id: string): string {
  return toBase64Url(encoder.encode(JSON.stringify([ts, id])))
}

export function decodeCursor(cursor: string | null | undefined): { ts: number; id: string } | null {
  if (!cursor) return null
  try {
    const value = JSON.parse(decoder.decode(fromBase64(cursor.replace(/-/g, '+').replace(/_/g, '/')))) as unknown
    if (Array.isArray(value) && typeof value[0] === 'number' && typeof value[1] === 'string') {
      return { ts: value[0], id: value[1] }
    }
  } catch {
    // Fall through to the error below.
  }
  throw new AnalytikError('cursor is invalid')
}

/**
 * ` AND (...)`: any of `columns` contains `search`, ignoring case, as literal text. `replace()` instead of LIKE,
 * whose pattern D1 limits to 50 bytes.
 */
export function searchSql(columns: readonly string[], search: string | undefined): Fragment {
  const term = search?.trim().toLowerCase()
  if (!term) return { sql: '', params: [] }
  return {
    sql: ` AND (${columns.map((column) => `replace(LOWER(${column}), ?, '') <> LOWER(${column})`).join(' OR ')})`,
    params: columns.map(() => term),
  }
}

/** How a list can be searched and sorted. */
export interface ListSpec {
  /** Sort keys and the SQL each orders by; nullable ones sort their unknowns last. */
  sorts: Record<string, { sql: string; nullable?: boolean }>
  /** The time and id columns: the default order (newest first) and the keyset cursor. */
  time: string
  id: string
  /** Text columns `search` looks in. */
  search: readonly string[]
}

export interface ListQuery {
  select: string
  /** Parameters of placeholders inside `select`, which come before the WHERE clause. */
  selectParams?: unknown[]
  from: string
  where: Fragment
}

/**
 * One page of a list with the total: numbered pages (`offset`) in any order, or keyset pages (`cursor`) in the
 * default order. Sort keys are looked up in `spec`, so no user text reaches the SQL.
 */
export async function listPage<R, T>(
  ctx: Context,
  query: ListQuery,
  spec: ListSpec,
  options: PageOptions,
  toItem: (row: R) => T,
  key: (row: R) => { ts: number; id: string },
): Promise<Page<T>> {
  const limit = pageLimit(options.limit)
  const offset = Math.max(0, Math.trunc(options.offset ?? 0) || 0)
  const order = options.order === 'asc' ? 'ASC' : 'DESC'
  const sort = options.sort === undefined ? undefined : spec.sorts[options.sort]
  if (options.sort !== undefined && !sort) {
    throw new AnalytikError(`sort must be one of ${Object.keys(spec.sorts).join(', ')}`)
  }
  const keyset = !sort && order === 'DESC' && offset === 0
  const cursor = decodeCursor(options.cursor)
  if (cursor && !keyset) throw new AnalytikError('cursor works only in the default order and without offset')

  const search = searchSql(spec.search, options.search)
  const where = `${query.where.sql}${search.sql}`
  const params = [...query.where.params, ...search.params]
  const after = cursor ? ` AND (${spec.time} < ? OR (${spec.time} = ? AND ${spec.id} < ?))` : ''
  const orderBy = sort
    ? `${sort.nullable ? `${sort.sql} IS NULL, ` : ''}${sort.sql} ${order}, ${spec.time} DESC, ${spec.id} DESC`
    : `${spec.time} ${order}, ${spec.id} ${order}`
  const [rows, counted] = await Promise.all([
    ctx.storage.query<R>(
      `SELECT ${query.select} FROM ${query.from} WHERE ${where}${after}
       ORDER BY ${orderBy} LIMIT ${limit + 1}${offset ? ` OFFSET ${offset}` : ''}`,
      [...(query.selectParams ?? []), ...params, ...(cursor ? [cursor.ts, cursor.ts, cursor.id] : [])],
    ),
    // Drivers return COUNT as a number or, for 64-bit counts, a string.
    ctx.storage.query<{ total: number | string }>(`SELECT COUNT(*) AS total FROM ${query.from} WHERE ${where}`, params),
  ])
  const page = toPage(rows, limit, key)
  return {
    items: page.items.map(toItem),
    nextCursor: keyset ? page.nextCursor : null,
    total: Number(counted[0]?.total ?? 0),
  }
}

/** Returns the page and the cursor for the next one; rows were fetched with `limit + 1`. */
export function toPage<T>(rows: T[], limit: number, key: (row: T) => { ts: number; id: string }) {
  const items = rows.slice(0, limit)
  const last = items.at(-1)
  const next = rows.length > limit && last ? key(last) : null
  return { items, nextCursor: next ? encodeCursor(next.ts, next.id) : null }
}

/** `previous → value` with the relative change, null when there is nothing to compare against. */
export function delta(value: number, previous: number) {
  return { value, previous, change: previous === 0 ? null : (value - previous) / previous }
}

export const ratio = (part: number, whole: number): number => (whole === 0 ? 0 : part / whole)
