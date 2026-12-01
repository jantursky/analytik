import type { Context as HonoContext } from 'hono'

import { version } from '../../package.json'
import { DIMENSIONS, isFilterKey } from '../shared/dimensions'
import { DAY } from '../shared/time'
import type { ApiKey, Interval } from '../shared/types'
import { AnalytikError, type Context } from './context'

/** What the endpoint speaks: the Model Context Protocol over JSON-RPC 2.0, one request and one answer. */
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'] as const
const MAX_ROWS = 100
const DEFAULT_ROWS = 25
const DEFAULT_DAYS = 30

type Json = Record<string, unknown>
interface Rpc {
  jsonrpc?: unknown
  id?: unknown
  method?: unknown
  params?: unknown
}

interface Tool {
  name: string
  description: string
  inputSchema: Json
  /** The read route a call goes to, and its query, or an error message for a bad argument. */
  route: (args: Json, now: number) => { path: string; query: Record<string, string> }
}

const text = (description: string, extra: Json = {}): Json => ({ type: 'string', description, ...extra })
const SITE = { site: text('The site id, from list_sites.') }
const PERIOD = {
  from: text('Start of the period: a date (2026-11-01) or a date and time. Default 30 days ago.'),
  to: text('End of the period, exclusive. Default now.'),
  timezone: text('IANA time zone for days and hours. Default the site’s.'),
  filters: {
    type: 'object',
    description: `Limit to visits that match, by dimension: ${DIMENSIONS.join(', ')}. For example { "country": "DE" }. A value can list several with | ({ "country": "DE|AT" }), start with ! to exclude them ({ "channel": "!Direct" }), end with * to match a start ({ "page": "/blog*" }) or have * on both sides to match anywhere ({ "page": "*docs*" }).`,
    additionalProperties: { type: 'string' },
  },
}
const INTERVALS: readonly Interval[] = ['hour', 'day', 'week', 'month']

function fail(message: string): never {
  throw new AnalytikError(message)
}

function str(args: Json, name: string, required = false): string | undefined {
  const value = args[name]
  if (value === undefined || value === '') return required ? fail(`${name} is required`) : undefined
  if (typeof value !== 'string') return fail(`${name} must be a string`)
  return value
}

/** The period and filters every statistic takes, as the query of the stats routes. */
function period(args: Json, now: number): Record<string, string> {
  const query: Record<string, string> = {
    from: str(args, 'from') ?? new Date(now - DEFAULT_DAYS * DAY).toISOString(),
    to: str(args, 'to') ?? new Date(now).toISOString(),
  }
  const timezone = str(args, 'timezone')
  if (timezone) query.tz = timezone
  const filters = args.filters
  if (filters !== undefined) {
    if (!filters || typeof filters !== 'object' || Array.isArray(filters)) fail('filters must be an object')
    for (const [key, value] of Object.entries(filters as Json)) {
      if (!isFilterKey(key)) throw new AnalytikError(`unknown filter "${key.slice(0, 64)}"`, 400, 'invalid_filter')
      if (typeof value !== 'string') fail(`filter ${key} must be a string`)
      query[key] = value
    }
  }
  return query
}

const siteRoute = (args: Json, suffix: string): string =>
  `/sites/${encodeURIComponent(str(args, 'site', true) ?? '')}${suffix}`

function rows(args: Json): Record<string, string> {
  const limit = args.limit === undefined ? DEFAULT_ROWS : Number(args.limit)
  if (!Number.isInteger(limit) || limit < 1) fail('limit must be a whole number from 1')
  return { limit: String(Math.min(limit, MAX_ROWS)), offset: '0' }
}

const TOOLS: readonly Tool[] = [
  {
    name: 'list_sites',
    description: 'Lists the sites this key can read, with their id, name, domain, time zone and currency.',
    inputSchema: { type: 'object', properties: {} },
    route: () => ({ path: '/sites', query: {} }),
  },
  {
    name: 'get_summary',
    description:
      'Visitors, sessions, page views, bounce rate, average visit time, revenue and orders for a period, with the change from the period before.',
    inputSchema: { type: 'object', properties: { ...SITE, ...PERIOD }, required: ['site'] },
    route: (args, now) => ({
      path: siteRoute(args, '/overview'),
      query: { ...period(args, now), compare: 'previous' },
    }),
  },
  {
    name: 'get_breakdown',
    description: `The top values of one dimension for a period (${DIMENSIONS.join(', ')}), with visitors, sessions, page views and revenue. At most ${MAX_ROWS} rows; the answer says when it was cut.`,
    inputSchema: {
      type: 'object',
      properties: {
        ...SITE,
        dimension: text('What to group by.', { enum: [...DIMENSIONS] }),
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: MAX_ROWS,
          description: `Rows to return. Default ${DEFAULT_ROWS}.`,
        },
        ...PERIOD,
      },
      required: ['site', 'dimension'],
    },
    route: (args, now) => ({
      path: siteRoute(args, '/breakdown'),
      query: { ...period(args, now), ...rows(args), dimension: str(args, 'dimension', true) ?? '' },
    }),
  },
  {
    name: 'get_goals',
    description: 'The goals reached in a period, with visitors and how many times each was reached.',
    inputSchema: {
      type: 'object',
      properties: { ...SITE, limit: { type: 'integer', minimum: 1, maximum: MAX_ROWS }, ...PERIOD },
      required: ['site'],
    },
    route: (args, now) => ({
      path: siteRoute(args, '/breakdown'),
      query: { ...period(args, now), ...rows(args), dimension: 'goal' },
    }),
  },
  {
    name: 'get_timeseries',
    description: 'Visitors, sessions, page views and revenue per hour, day, week or month over a period.',
    inputSchema: {
      type: 'object',
      properties: { ...SITE, interval: text('Bucket size. Default day.', { enum: [...INTERVALS] }), ...PERIOD },
      required: ['site'],
    },
    route: (args, now) => {
      const interval = str(args, 'interval') ?? 'day'
      if (!INTERVALS.includes(interval as Interval)) fail(`interval must be one of ${INTERVALS.join(', ')}`)
      return { path: siteRoute(args, '/timeseries'), query: { ...period(args, now), interval } }
    },
  },
]

const result = (id: unknown, value: unknown): Json => ({ jsonrpc: '2.0', id, result: value })
const rpcError = (id: unknown, code: number, message: string): Json => ({
  jsonrpc: '2.0',
  id: id ?? null,
  error: { code, message },
})
const toolText = (value: unknown, isError = false): Json => ({
  content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }],
  ...(isError && { isError: true }),
})

/** Sends a tool's read request through the app, as the same caller, so every rule of the stats API applies. */
type Dispatch = (request: Request) => Response | Promise<Response>

async function callTool(ctx: Context, c: HonoContext, dispatch: Dispatch, tool: Tool, args: Json): Promise<Json> {
  let target: ReturnType<Tool['route']>
  try {
    target = tool.route(args, ctx.now())
  } catch (error) {
    return toolText(error instanceof AnalytikError ? error.message : 'invalid arguments', true)
  }
  const url = new URL(c.req.url)
  url.pathname = `${ctx.basePath}/v1${target.path}`
  url.search = new URLSearchParams(target.query).toString()
  // The caller's own headers carry the key and the client address the key's allow list is checked against.
  const headers = new Headers(c.req.raw.headers)
  for (const name of ['content-type', 'content-length', 'accept']) headers.delete(name)
  const response = await dispatch(new Request(url, { headers }))
  const body = (await response.json().catch(() => null)) as unknown
  if (!response.ok) {
    return toolText((body as { error?: string } | null)?.error ?? `the request failed (${response.status})`, true)
  }
  const total = Number(response.headers.get('x-total-count'))
  if (Array.isArray(body) && Number.isFinite(total) && response.headers.has('x-total-count')) {
    return toolText({ rows: body, total, truncated: total > body.length })
  }
  return toolText(body)
}

/** The handler of `POST /mcp`: one JSON-RPC message in, one answer out (or 202 for a notification). */
export function mcpRoute(ctx: Context, dispatch: Dispatch) {
  return async (c: HonoContext & { get(name: 'apiKey'): ApiKey | null }): Promise<Response> => {
    if (!c.get('apiKey')) throw new AnalytikError('MCP needs an API key', 401)
    const parsed: unknown = await c.req.json().catch(() => undefined)
    if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') {
      return c.json(rpcError(null, -32700, 'send one JSON-RPC message as JSON'), 400)
    }
    const message = parsed as Rpc
    const { id, method } = message
    if (typeof method !== 'string' || message.jsonrpc !== '2.0') {
      return c.json(rpcError(id, -32600, 'not a JSON-RPC 2.0 request'), 400)
    }
    // A notification has no id and gets no answer.
    if (id === undefined) return c.body(null, 202)
    const params = (message.params && typeof message.params === 'object' ? message.params : {}) as Json
    switch (method) {
      case 'initialize': {
        const asked = typeof params.protocolVersion === 'string' ? params.protocolVersion : ''
        const supported = PROTOCOLS as readonly string[]
        return c.json(
          result(id, {
            protocolVersion: supported.includes(asked) ? asked : PROTOCOLS[0],
            capabilities: { tools: {} },
            serverInfo: { name: 'analytik', version },
            instructions: 'Read-only access to web analytics. Start with list_sites.',
          }),
        )
      }
      case 'ping':
        return c.json(result(id, {}))
      case 'tools/list':
        return c.json(
          result(id, {
            tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
          }),
        )
      case 'tools/call': {
        const tool = TOOLS.find((t) => t.name === params.name)
        if (!tool) return c.json(rpcError(id, -32602, `unknown tool ${String(params.name)}`))
        const args = (params.arguments && typeof params.arguments === 'object' ? params.arguments : {}) as Json
        return c.json(result(id, await callTool(ctx, c, dispatch, tool, args)))
      }
      default:
        return c.json(rpcError(id, -32601, `unknown method ${method}`))
    }
  }
}
