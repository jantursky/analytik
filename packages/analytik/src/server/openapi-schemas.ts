type Json = Record<string, unknown>

const string = { type: 'string' } as const
const number = { type: 'number' } as const
const integer = { type: 'integer' } as const
const boolean = { type: 'boolean' } as const
const open: Json = { type: 'object', additionalProperties: true }

const nullable = (schema: Json): Json => ({ ...schema, type: [schema.type, 'null'] })
const list = (items: Json): Json => ({ type: 'array', items })
/** An object that has exactly these properties, all of them present except the ones named in `optional`. */
const shape = (properties: Record<string, Json>, optional: readonly string[] = []): Json => ({
  type: 'object',
  properties,
  required: Object.keys(properties).filter((key) => !optional.includes(key)),
  additionalProperties: false,
})
const page = (item: Json): Json => shape({ items: list(item), nextCursor: nullable(string), total: integer })
const strings = list(string)

const delta = shape({ value: number, previous: number, change: nullable(number) })

const site = shape(
  {
    id: string,
    name: string,
    domain: string,
    timezone: string,
    currency: string,
    privacyMode: { type: 'string', enum: ['strict', 'enriched', 'persistent'] },
    retentionDays: nullable(integer),
    allowLocalhost: boolean,
    paused: boolean,
    ignoredIps: strings,
    blockedCountries: strings,
    ignoreAdmins: boolean,
    pathRules: list(open),
    channelRules: list(open),
    pageGoals: list(shape({ name: string, path: string })),
    targets: list(open),
    alertRules: list(open),
    vitalsSample: number,
    createdAt: number,
    webhooks: shape(
      Object.fromEntries(
        ['stripe', 'dodo', 'lemonsqueezy', 'paddle', 'polar', 'razorpay', 'creem', 'gumroad'].map((p) => [p, boolean]),
      ),
    ),
    shareToken: nullable(string),
    color: nullable(string),
    nameSynced: boolean,
    iconHash: nullable(string),
    domainRating: nullable(number),
    domainRatingAt: nullable(number),
    domainRatingPrevious: nullable(number),
    domainRatingChangedAt: nullable(number),
  },
  ['webhooks', 'shareToken', 'iconHash'],
)

const point = {
  ts: number,
  visitors: number,
  sessions: number,
  pageviews: number,
  revenue: number,
  orders: number,
  bounceRate: number,
  avgDurationMs: number,
  conversionRate: number,
  revenuePerVisitor: number,
}
const annotation = shape({ id: string, ts: number, text: string, createdAt: number })

const breakdown = {
  visitors: number,
  sessions: number,
  pageviews: number,
  revenue: number,
  orders: number,
  conversionRate: number,
}

const eventRow = shape({
  id: string,
  ts: number,
  type: string,
  name: nullable(string),
  path: nullable(string),
  props: nullable(open),
  sessionId: string,
  visitorId: string,
})

const session = shape({
  id: string,
  visitorId: string,
  startedAt: number,
  durationMs: number,
  pageviews: integer,
  goals: integer,
  entryPage: nullable(string),
  exitPage: nullable(string),
  source: string,
  channel: string,
  country: nullable(string),
  city: nullable(string),
  browser: nullable(string),
  os: nullable(string),
  device: nullable(string),
  revenue: number,
})

const payment = shape({
  id: string,
  amount: number,
  currency: string,
  siteId: string,
  provider: string,
  kind: string,
  ts: number,
  visitorId: nullable(string),
  sessionId: nullable(string),
  customerId: nullable(string),
  email: nullable(string),
  name: nullable(string),
  renewal: boolean,
  matchedBy: nullable(string),
  subscriptionId: nullable(string),
  orderId: nullable(string),
})

const funnelStep = shape(
  {
    type: { type: 'string', enum: ['page', 'goal'] },
    match: string,
    props: list(shape({ key: string, value: string })),
  },
  ['props'],
)
const funnel = shape({ id: string, name: string, steps: list(funnelStep), strict: boolean }, ['strict'])

const vitalValues = { samples: integer, lcp: nullable(number), inp: nullable(number), cls: nullable(number) }

/**
 * What a 200 carries, for the read routes whose answer is JSON, keyed like the route table. Objects list every field
 * and allow no other, so a route that grows a field must say so here; a test checks real answers against them.
 */
export const RESPONSE_SCHEMAS: Record<string, Json> = {
  'GET /whoami': {
    oneOf: [
      shape({ kind: { const: 'admin' } }),
      shape({
        kind: { const: 'key' },
        id: string,
        label: string,
        prefix: string,
        scope: { type: 'string', enum: ['read', 'write'] },
        siteIds: nullable(strings),
        expiresAt: nullable(number),
        rateLimit: open,
      }),
    ],
  },
  'GET /rollup': shape({
    from: number,
    to: number,
    visitors: number,
    pageviews: number,
    sites: list(shape({ siteId: string, visitors: number, pageviews: number })),
  }),
  'GET /summary': list(
    shape(
      {
        siteId: string,
        visitors: number,
        revenue: number,
        orders: number,
        currency: string,
        online: number,
        traffic: list(number),
        sales: list(number),
        previous: shape({ visitors: number, revenue: number, orders: number }),
      },
      ['traffic', 'sales', 'previous'],
    ),
  ),
  'GET /sites': list(site),
  'GET /sites/:id': site,
  'GET /sites/:id/shared': shape({
    site: shape({
      id: string,
      name: string,
      domain: string,
      timezone: string,
      currency: string,
      privacyMode: string,
      createdAt: number,
      color: nullable(string),
      iconHash: nullable(string),
      domainRating: nullable(number),
      domainRatingPrevious: nullable(number),
      domainRatingChangedAt: nullable(number),
    }),
    views: strings,
  }),
  'GET /sites/:id/overview': shape({
    visitors: delta,
    sessions: delta,
    pageviews: delta,
    bounceRate: delta,
    avgDurationMs: delta,
    revenue: delta,
    orders: delta,
    conversionRate: delta,
    revenuePerVisitor: delta,
    currency: string,
    online: number,
    otherCurrencies: list(shape({ currency: string, amount: number, orders: number })),
  }),
  'GET /sites/:id/timeseries': list(
    shape({ ...point, previous: shape(point), notes: list(annotation) }, ['previous', 'notes']),
  ),
  'GET /sites/:id/properties': shape({
    name: string,
    key: nullable(string),
    keys: list(shape({ key: string, events: number })),
    values: list(shape({ value: string, visitors: number, events: number })),
    other: nullable(shape({ visitors: number, events: number })),
  }),
  'GET /sites/:id/breakdown': list(
    shape({ key: string, ...breakdown, avgTimeOnPage: number, avgScrollDepth: number, previous: shape(breakdown) }, [
      'previous',
      'avgTimeOnPage',
      'avgScrollDepth',
    ]),
  ),
  'GET /sites/:id/bots': shape({
    total: number,
    series: list(shape({ ts: number, requests: number })),
    categories: list(shape({ key: string, requests: number })),
    crawlers: list(shape({ key: string, category: string, requests: number })),
    pages: list(shape({ key: string, requests: number })),
    recent: list(shape({ ts: number, crawler: string, category: string, path: string, requests: number })),
    hasData: boolean,
  }),
  'GET /sites/:id/targets': shape({ now: number, targets: list(open) }),
  'GET /sites/:id/vitals': shape({
    enabled: boolean,
    total: shape(vitalValues),
    pages: list(shape({ ...vitalValues, path: string })),
  }),
  'GET /sites/:id/journeys': shape({
    from: number,
    to: number,
    capped: boolean,
    sessions: number,
    multiPage: number,
    nodes: list(
      shape({
        id: string,
        step: integer,
        kind: { type: 'string', enum: ['page', 'other', 'exit'] },
        path: nullable(string),
        sessions: number,
      }),
    ),
    links: list(shape({ from: string, to: string, sessions: number })),
  }),
  'GET /sites/:id/heatmap': shape({ from: number, to: number, tz: string, cells: list(list(number)) }),
  'GET /sites/:id/retention': shape({
    available: boolean,
    privacyMode: string,
    from: number,
    to: number,
    cohorts: list(shape({ week: number, size: number, active: list(number) })),
  }),
  'GET /sites/:id/realtime': shape({
    online: number,
    recent: list(
      shape({ ts: number, type: string, name: nullable(string), path: nullable(string), country: nullable(string) }),
    ),
    locations: list(
      shape({
        lat: number,
        lon: number,
        country: nullable(string),
        city: nullable(string),
        sessionId: string,
        visitorId: string,
        page: nullable(string),
        source: string,
        browser: nullable(string),
        device: nullable(string),
        startedAt: number,
        lastSeen: number,
      }),
    ),
  }),
  'GET /sites/:id/sessions': page(session),
  'GET /sites/:id/sessions/:sid': shape({
    session,
    visitor: nullable(
      shape({
        id: string,
        firstSeen: number,
        userId: nullable(string),
        name: nullable(string),
        email: nullable(string),
        sessions: integer,
      }),
    ),
    events: list(eventRow),
    payments: list(payment),
  }),
  'GET /sites/:id/events': page(eventRow),
  'GET /sites/:id/event-log': page(eventRow),
  'GET /sites/:id/funnels': list(funnel),
  'GET /sites/:id/funnels/:fid': shape({
    funnel,
    steps: list(shape({ match: string, visitors: number, dropOff: nullable(number), previous: number }, ['previous'])),
    truncated: boolean,
  }),
  'GET /sites/:id/payments': page(payment),
  'GET /sites/:id/imports': list(shape({ source: string, visits: integer, events: integer, from: number, to: number })),
}
