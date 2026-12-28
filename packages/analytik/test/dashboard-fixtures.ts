import type { Fetcher } from '../src/dashboard/api'
import type {
  ApiKey,
  ApiKeyEvent,
  BreakdownRow,
  Filters,
  Funnel,
  Overview,
  Payment,
  Realtime,
  RealtimeVisit,
  SessionSummary,
  ShareLink,
  Webhook,
  ShareView,
  Site,
  TimeseriesPoint,
  HeatmapResult,
  VitalsResult,
} from '../src/shared/types'

export const site: Site = {
  id: 'site_1',
  name: 'Example',
  domain: 'example.com',
  timezone: 'UTC',
  currency: 'EUR',
  privacyMode: 'strict',
  retentionDays: null,
  allowLocalhost: false,
  paused: false,
  ignoredIps: ['10.0.0.1'],
  blockedCountries: [],
  ignoreAdmins: false,
  pathRules: [],
  channelRules: [],
  targets: [],
  alertRules: [],
  vitalsSample: 0,
  color: null,
  nameSynced: false,
  iconHash: null,
  pageGoals: [],
  createdAt: Date.UTC(2026, 0, 1),
}

export const otherSite: Site = { ...site, id: 'site_2', name: 'Other', domain: 'other.org', currency: 'USD' }

const delta = (value: number, previous: number) => ({
  value,
  previous,
  change: previous ? (value - previous) / previous : null,
})

/** A live visit at a place, for the realtime map. */
export function visit(
  place: Pick<RealtimeVisit, 'lat' | 'lon' | 'country' | 'city'>,
  sessionId: string,
  page: string,
): RealtimeVisit {
  return {
    ...place,
    sessionId,
    visitorId: `vis_${sessionId}`,
    page,
    source: 'news.ycombinator.com',
    browser: 'Firefox',
    device: 'Desktop',
    startedAt: Date.now() - 120000,
    lastSeen: Date.now() - 5000,
  }
}

export const overview: Overview = {
  visitors: delta(1200, 1000),
  sessions: delta(1500, 1500),
  pageviews: delta(4200, 4000),
  bounceRate: delta(0.42, 0.4),
  avgDurationMs: delta(83000, 90000),
  revenue: delta(129900, 0),
  orders: delta(13, 10),
  conversionRate: delta(0.0108, 0.01),
  revenuePerVisitor: delta(108, 90),
  currency: 'EUR',
  online: 4,
  otherCurrencies: [],
}

export const timeseries: TimeseriesPoint[] = [0, 1, 2, 3].map((i) => ({
  ts: Date.UTC(2026, 9, 20 + i),
  visitors: [100, 300, 200, 600][i] ?? 0,
  sessions: 150 + i,
  pageviews: 400 + i,
  revenue: [0, 4990, 0, 9900][i] ?? 0,
  orders: [0, 1, 0, 2][i] ?? 0,
  bounceRate: [0.5, 0.4, 0.45, 0.3][i] ?? 0,
  avgDurationMs: [60000, 90000, 75000, 120000][i] ?? 0,
  conversionRate: [0, 0.0033, 0, 0.0033][i] ?? 0,
  revenuePerVisitor: [0, 16.6, 0, 16.5][i] ?? 0,
}))

export const row = (key: string, visitors: number, revenue = 0): BreakdownRow => ({
  key,
  visitors,
  sessions: visitors,
  pageviews: visitors * 2,
  revenue,
  orders: revenue ? 1 : 0,
  conversionRate: 0,
})

export const session: SessionSummary = {
  id: 'sess_1',
  visitorId: 'vis_1',
  startedAt: Date.UTC(2026, 9, 26, 10, 0, 0),
  durationMs: 125000,
  pageviews: 3,
  goals: 1,
  entryPage: '/pricing',
  exitPage: '/thanks',
  source: 'news.ycombinator.com',
  channel: 'Referral',
  country: 'DE',
  city: 'Berlin',
  browser: 'Firefox',
  os: 'Linux',
  device: 'desktop',
  revenue: 4990,
}

export const payment: Payment = {
  id: 'pay_1',
  siteId: 'site_1',
  provider: 'stripe',
  amount: 4990,
  currency: 'EUR',
  kind: 'payment',
  ts: Date.UTC(2026, 9, 26, 10, 5),
  visitorId: 'vis_1',
  sessionId: 'sess_1',
  customerId: 'cus_1',
  email: 'buyer@example.com',
  name: 'Ann Buyer',
  renewal: true,
  matchedBy: 'metadata',
  subscriptionId: null,
  orderId: null,
}

export const funnel: Funnel = {
  id: 'f1',
  name: 'Signup',
  steps: [
    { type: 'page', match: '/' },
    { type: 'goal', match: 'signup' },
  ],
}

export const realtime: Realtime = {
  online: 3,
  recent: [
    { ts: Date.now() - 5000, type: 'pageview', name: null, path: '/pricing', country: 'DE' },
    { ts: Date.now() - 62000, type: 'goal', name: 'signup', path: '/', country: null },
  ],
  locations: [
    visit({ lat: 52.52, lon: 13.4, country: 'DE', city: 'Berlin' }, 'sess_1', '/pricing'),
    visit({ lat: 52.52, lon: 13.4, country: 'DE', city: 'Berlin' }, 'sess_3', '/docs'),
    visit({ lat: 0, lon: 0, country: null, city: null }, 'sess_4', '/'),
  ],
}

export interface Recorded {
  method: string
  path: string
  params: Record<string, string>
  body: unknown
}

/** The admin password the API key routes of the fake API accept. */
export const API_KEY_PASSWORD = 'let-me-in'
const wrongPassword = () => Response.json({ error: 'wrong password' }, { status: 403 })

type Handler = (request: Recorded) => unknown

/**
 * An in-memory admin API: answers the dashboard's requests from fixtures and records them.
 * Handlers return JSON data, or a Response for status codes.
 */
export function fakeApi(overrides: Record<string, Handler> = {}) {
  const requests: Recorded[] = []
  const state = {
    sites: [site, otherSite],
    funnels: [funnel],
    shareLinks: [] as ShareLink[],
    webhooks: [] as Webhook[],
    apiKeys: [] as ApiKey[],
    apiKeyEvents: [] as ApiKeyEvent[],
    /** What a link's token opens in the shared dashboard; a token not listed here is refused. */
    sharedViews: { 'good-token-1234567890abcdef': [] as ShareView[] } as Record<string, ShareView[]>,
    /** The locked filter of a link's token. */
    sharedFilters: {} as Record<string, Filters>,
    loggedIn: true,
    /** The vitals view: nothing measured, and the site does not measure. */
    vitals: {
      enabled: false,
      total: { samples: 0, lcp: null, inp: null, cls: null },
      pages: [],
    } as VitalsResult,
    /** The busiest-hours grid: Tuesday 14:00 is the busiest slot. */
    heatmap: {
      from: 0,
      to: 1,
      tz: 'UTC',
      cells: Array.from({ length: 7 }, (_, day) =>
        Array.from({ length: 24 }, (_, hour) => (day === 1 && hour === 14 ? 12 : day === 1 && hour === 15 ? 3 : 0)),
      ),
    } as HeatmapResult,
    version: { current: '1.1.0', latest: null as string | null },
    preferences: {} as Record<string, unknown>,
    debug: false,
    email: {
      configured: true,
      to: null as string | null,
      settings: {
        to: '',
        payments: false,
        summary: 'off',
        hour: 8,
        down: false,
        timezone: 'UTC',
        apiKeyAlerts: true,
      } as Record<string, unknown>,
    },
    siteDefaults: {
      timezone: 'UTC',
      currency: 'USD',
      allowLocalhost: false,
      privacyMode: 'strict',
      retentionDays: null,
      ignoredIps: [] as string[],
      ignoreAdmins: false,
      vitalsSample: 0,
      targets: [] as unknown[],
    } as Record<string, unknown>,
    emailError: null as string | null,
    sync: {
      reachable: true,
      tracker: 'not-found',
      changes: [
        { field: 'name', current: 'Example', found: 'Example Shop', changed: true, manual: true },
        { field: 'color', current: null, found: '#112233', changed: true },
        { field: 'icon', current: null, found: 'data:image/png;base64,iVBORw0KGgo=', changed: true },
      ],
    } as Record<string, unknown>,
    syncFails: false,
    ratingEnabled: true,
    login: 'password' as 'password' | 'custom',
  }

  const routes: Record<string, Handler> = {
    'POST /auth/login': ({ body }) => {
      if ((body as { password?: string }).password !== 'secret')
        return Response.json({ error: 'Wrong password' }, { status: 401 })
      state.loggedIn = true
      return { ok: true }
    },
    'POST /auth/logout': () => {
      state.loggedIn = false
      return { ok: true }
    },
    'GET /sites': () => state.sites,
    'GET /version': () => state.version,
    'GET /my-ip': () => ({ ip: '203.0.113.9' }),
    'GET /summary': () =>
      state.sites.map((s) => ({
        siteId: s.id,
        visitors: 1200,
        revenue: 129_900,
        orders: 13,
        currency: s.currency,
        online: 4,
      })),
    'GET /rollup': () => ({
      from: 0,
      to: 1,
      visitors: 1200 * state.sites.length,
      pageviews: 3400 * state.sites.length,
      sites: state.sites.map((s) => ({ siteId: s.id, visitors: 1200, pageviews: 3400 })),
    }),
    'POST /sites': ({ body }) => {
      const created = { ...site, ...(body as Partial<Site>), id: 'site_new' }
      state.sites = [...state.sites, created]
      return { site: created, apiKey: 'ak_live_new' }
    },
    'POST /sites/:id/sync': () => state.sync,
    'GET /sites/:id/domain-rating': () => ({ enabled: state.ratingEnabled, site }),
    'POST /sites/:id/domain-rating': () => {
      const next = { ...site, domainRating: 21.4, domainRatingAt: 1_700_000_000_000 }
      state.sites = state.sites.map((s) => (s.id === site.id ? next : s))
      return { enabled: state.ratingEnabled, site: next }
    },
    'POST /sites/:id/sync/apply': ({ path, body }) => {
      const fields = (body as { fields: string[] }).fields
      if (state.syncFails) return Response.json({ error: 'the website could not be read' }, { status: 502 })
      const target = state.sites.find((s) => path.includes(`/${s.id}/`)) ?? site
      const next = {
        ...target,
        name: fields.includes('name') ? 'Synced name' : target.name,
        iconHash: 'abcd',
        color: '#112233',
      }
      state.sites = state.sites.map((s) => (s === target ? next : s))
      return { site: next, applied: fields }
    },
    'GET /preferences': () => state.preferences,
    'PUT /preferences': ({ body }) => {
      state.preferences = body as Record<string, unknown>
      return state.preferences
    },
    'GET /auth/me': () => ({ loggedIn: state.loggedIn, login: state.login }),
    'DELETE /sites/:id': ({ path, body }) => {
      const proof = (body ?? {}) as { password?: string; confirm?: string }
      const target = state.sites.find((s) => path.endsWith(`/${s.id}`))
      if (proof.confirm !== target?.domain) return Response.json({ error: 'type the domain' }, { status: 400 })
      if (state.login === 'password' && proof.password !== 'secret')
        return Response.json({ error: 'wrong password' }, { status: 403 })
      state.sites = state.sites.filter((s) => s !== target)
      return { ok: true }
    },
    'GET /sites/:id/shared': ({ params }) => {
      const views = state.sharedViews[params.share ?? '']
      if (!views) return Response.json({ error: 'Unauthorized' }, { status: 401 })
      const { id, name, domain, timezone, currency, privacyMode, createdAt } = state.sites[0] ?? site
      const filter = state.sharedFilters[params.share ?? '']
      return {
        site: { id, name, domain, timezone, currency, privacyMode, createdAt },
        views,
        ...(filter && { filter }),
      }
    },
    'GET /sites/:id/share-links': () => state.shareLinks,
    'POST /sites/:id/share-links': ({ body }) => {
      const input = body as { label?: string; views?: ShareView[]; filter?: Filters; expiresInDays?: number }
      const link: ShareLink = {
        id: `sl_${state.shareLinks.length + 1}`,
        siteId: 'site_1',
        label: input.label ?? '',
        views: input.views ?? [],
        ...(input.filter && { filter: input.filter }),
        createdAt: Date.UTC(2026, 9, 26),
        expiresAt: input.expiresInDays ? Date.UTC(2026, 9, 26) + input.expiresInDays * 86_400_000 : null,
        revokedAt: null,
      }
      state.shareLinks = [link, ...state.shareLinks]
      return { link, token: 'new-token-1234567890abcdefghij' }
    },
    'DELETE /sites/:id/share-links/:lid': ({ path }) => {
      state.shareLinks = state.shareLinks.map((l) =>
        path.endsWith(`/${l.id}`) ? { ...l, revokedAt: Date.UTC(2026, 9, 27) } : l,
      )
      return { ok: true }
    },
    'GET /api-keys': () => state.apiKeys,
    'GET /api-keys/events': () => state.apiKeyEvents,
    'POST /api-keys': ({ body }) => {
      const input = body as {
        label: string
        scope: ApiKey['scope']
        siteIds: string[]
        ipAllowlist?: string[]
        password?: string
      }
      if (state.login === 'password' && input.password !== API_KEY_PASSWORD) return wrongPassword()
      const key: ApiKey = {
        id: `ky_${state.apiKeys.length + 1}`,
        label: input.label,
        prefix: 'anl_AbCd',
        scope: input.scope,
        siteIds: input.siteIds,
        createdAt: Date.UTC(2026, 9, 26),
        expiresAt: null,
        lastUsedAt: null,
        disabledAt: null,
        previousUntil: null,
        ipAllowlist: input.ipAllowlist ?? [],
        state: 'active',
      }
      state.apiKeys = [key, ...state.apiKeys]
      return Response.json({ key, secret: `anl_${'N'.repeat(43)}` }, { status: 201 })
    },
    'PATCH /api-keys/:id': ({ path, body }) => {
      const input = body as { ipAllowlist: string[]; password?: string }
      if (state.login === 'password' && input.password !== API_KEY_PASSWORD) return wrongPassword()
      state.apiKeys = state.apiKeys.map((k) =>
        path.endsWith(`/${k.id}`) ? { ...k, ipAllowlist: input.ipAllowlist } : k,
      )
      return state.apiKeys.find((k) => path.endsWith(`/${k.id}`))
    },
    'POST /api-keys/:id/roll': ({ path, body }) => {
      if (state.login === 'password' && (body as { password?: string }).password !== API_KEY_PASSWORD) {
        return wrongPassword()
      }
      const key = state.apiKeys.find((k) => path.includes(`/${k.id}/`))
      return { key, secret: `anl_${'R'.repeat(43)}` }
    },
    'POST /api-keys/:id/disable': ({ path }) => {
      state.apiKeys = state.apiKeys.map((k) =>
        path.includes(`/${k.id}/`) ? { ...k, state: 'disabled', disabledAt: Date.UTC(2026, 9, 27) } : k,
      )
      return state.apiKeys.find((k) => path.includes(`/${k.id}/`))
    },
    'POST /api-keys/:id/enable': ({ path, body }) => {
      if (state.login === 'password' && (body as { password?: string }).password !== API_KEY_PASSWORD) {
        return wrongPassword()
      }
      state.apiKeys = state.apiKeys.map((k) =>
        path.includes(`/${k.id}/`) ? { ...k, state: 'active', disabledAt: null } : k,
      )
      return state.apiKeys.find((k) => path.includes(`/${k.id}/`))
    },
    'DELETE /api-keys/:id': ({ path, body }) => {
      if (state.login === 'password' && (body as { password?: string }).password !== API_KEY_PASSWORD) {
        return wrongPassword()
      }
      state.apiKeys = state.apiKeys.filter((k) => !path.endsWith(`/${k.id}`))
      return { ok: true }
    },
    'GET /sites/:id/webhooks': () => state.webhooks,
    'POST /sites/:id/webhooks': ({ body }) => {
      const input = body as { url: string; events: Webhook['events']; format: Webhook['format'] }
      const webhook: Webhook = {
        id: `wh_${state.webhooks.length + 1}`,
        siteId: 'site_1',
        host: new URL(input.url).host,
        events: input.events,
        format: input.format,
        paused: false,
        lastStatus: null,
        lastAt: null,
        createdAt: Date.UTC(2026, 9, 26),
      }
      state.webhooks = [...state.webhooks, webhook]
      return { webhook, secret: 'whsec_0123456789abcdef0123456789abcdef' }
    },
    'PATCH /sites/:id/webhooks/:wid': ({ path, body }) => {
      state.webhooks = state.webhooks.map((w) =>
        path.endsWith(`/${w.id}`) ? { ...w, ...(body as Partial<Webhook>) } : w,
      )
      return state.webhooks.find((w) => path.endsWith(`/${w.id}`))
    },
    'DELETE /sites/:id/webhooks/:wid': ({ path }) => {
      state.webhooks = state.webhooks.filter((w) => !path.endsWith(`/${w.id}`))
      return { ok: true }
    },
    'POST /sites/:id/webhooks/:wid/test': () => ({ ok: true, status: 'ok' }),
    'GET /site-defaults': () => state.siteDefaults,
    'PUT /site-defaults': ({ body }) => {
      state.siteDefaults = { ...state.siteDefaults, ...(body as Record<string, unknown>) }
      return state.siteDefaults
    },
    'POST /site-defaults/apply': () => ({ updated: state.sites.length }),
    'GET /email': () => state.email,
    'PUT /email': ({ body }) => {
      state.email.settings = { ...state.email.settings, ...(body as Record<string, unknown>) }
      return state.email.settings
    },
    'POST /email/test': ({ body }) =>
      state.emailError
        ? Response.json({ error: state.emailError }, { status: 502 })
        : { ok: true, to: (body as { to?: string }).to },
    'GET /debug': () => ({ enabled: state.debug }),
    'POST /debug/generate': () => ({
      sites: [{ id: 'debug-a1', name: 'Test site a1' }],
      counts: { visitors: 5210, sessions: 6020, events: 16_844, payments: 151 },
      durationMs: 1840,
    }),
    'DELETE /debug/sites': () => ({ deleted: 3 }),
    'PATCH /sites/:id': ({ path, body }) => {
      const target = state.sites.find((s) => path.endsWith(`/${s.id}`)) ?? site
      const updated = { ...target, ...(body as Partial<Site>) }
      state.sites = state.sites.map((s) => (s.id === updated.id ? updated : s))
      return updated
    },
    'POST /sites/:id/rotate-key': () => ({ apiKey: 'ak_live_123' }),
    'GET /sites/:id/overview': () => overview,
    'GET /sites/:id/timeseries': ({ params }) =>
      params.compare
        ? timeseries.map((point, i) => ({
            ...point,
            previous: { ...point, visitors: [50, 0, 0, 0][i] ?? 0, revenue: 0, sessions: 0, pageviews: 0, orders: 0 },
          }))
        : timeseries,
    'GET /sites/:id/breakdown': ({ params }) => {
      const rows =
        params.dimension === 'page'
          ? [row('/', 900), row('/pricing', 300, 4990)]
          : params.dimension === 'channel'
            ? [row('Organic Search', 700, 9900), row('Direct', 500)]
            : [row(`${params.dimension}-a`, 10)]
      // With a comparison: the first row had half the visitors, the second none at all.
      return params.compare
        ? rows.map((r, i) => ({ ...r, previous: { ...r, visitors: i === 0 ? r.visitors / 2 : 0, key: undefined } }))
        : rows
    },
    'GET /sites/:id/bots': ({ params }) => ({
      total: params.crawler ? 3 : 8,
      hasData: params.empty !== 'yes',
      series: [
        { ts: Date.UTC(2026, 0, 1), requests: 5 },
        { ts: Date.UTC(2026, 0, 2), requests: 3 },
      ],
      categories: [
        { key: 'training', requests: 5 },
        { key: 'answers', requests: 3 },
      ],
      crawlers: [
        { key: 'GPTBot', category: 'training', requests: 5 },
        { key: 'ChatGPT-User', category: 'answers', requests: 3 },
      ],
      pages: [{ key: '/blog/a', requests: 6 }],
      recent: [{ ts: Date.UTC(2026, 0, 2, 10), crawler: 'GPTBot', category: 'training', path: '/blog/a' }],
    }),
    // Every target is 30% done and on pace for 60% of its number.
    'GET /sites/:id/targets': ({ path }) => {
      const own = state.sites.find((s) => path.includes(`/${s.id}/`)) ?? site
      return {
        now: Date.UTC(2026, 9, 16),
        targets: own.targets.map((t) => ({
          ...t,
          count: Math.round(t.target * 0.3),
          start: Date.UTC(2026, 9, 1),
          end: Date.UTC(2026, 10, 1),
          projection: Math.round(t.target * 0.6),
        })),
      }
    },
    // A goal with two properties: plan (two values) and seats (more values than shown, so there is an Other row).
    'GET /sites/:id/properties': ({ params }) => ({
      name: params.name,
      key: params.key ?? null,
      keys: params.key
        ? []
        : [
            { key: 'plan', events: 100 },
            { key: 'seats', events: 60 },
          ],
      values: !params.key
        ? []
        : params.key === 'plan'
          ? [
              { value: 'pro', visitors: 60, events: 60 },
              { value: 'free', visitors: 40, events: 40 },
            ]
          : [{ value: '5', visitors: 30, events: 30 }],
      other: params.key === 'seats' ? { visitors: 12, events: 30 } : null,
    }),
    'GET /sites/:id/vitals': () => state.vitals,
    'GET /sites/:id/heatmap': () => state.heatmap,
    'GET /sites/:id/realtime': () => realtime,
    'GET /sites/:id/sessions': ({ params }) =>
      Number(params.offset ?? 0) > 0
        ? { items: [{ ...session, id: 'sess_2' }], nextCursor: null, total: 30 }
        : { items: [session], nextCursor: null, total: 30 },
    'GET /sites/:id/sessions/:sid': () => ({
      session,
      events: [
        {
          id: 'e1',
          ts: session.startedAt,
          type: 'pageview',
          name: null,
          path: '/pricing',
          props: null,
          sessionId: 'sess_1',
          visitorId: 'vis_1',
        },
        {
          id: 'e2',
          ts: session.startedAt + 42000,
          type: 'goal',
          name: 'signup',
          path: '/pricing',
          props: null,
          sessionId: 'sess_1',
          visitorId: 'vis_1',
        },
      ],
    }),
    'GET /sites/:id/event-log': ({ params }) => ({
      items: [
        {
          id: 'e2',
          ts: session.startedAt,
          type: 'goal',
          name: params.name ?? 'signup',
          path: '/pricing',
          props: null,
          sessionId: 'sess_1',
          visitorId: 'vis_1',
        },
      ],
      nextCursor: null,
      total: 1,
    }),
    'GET /sites/:id/funnels': () => state.funnels,
    'POST /sites/:id/funnels': ({ body }) => {
      const created = { ...(body as Omit<Funnel, 'id'>), id: `f${state.funnels.length + 1}` }
      state.funnels = [...state.funnels, created]
      return created
    },
    'PATCH /sites/:id/funnels/:fid': ({ path, body }) => {
      state.funnels = state.funnels.map((f) => (path.endsWith(`/${f.id}`) ? { ...f, ...(body as Partial<Funnel>) } : f))
      return state.funnels.find((f) => path.endsWith(`/${f.id}`))
    },
    'DELETE /sites/:id/funnels/:fid': ({ path }) => {
      state.funnels = state.funnels.filter((f) => !path.endsWith(`/${f.id}`))
      return new Response(null, { status: 204 })
    },
    'GET /sites/:id/funnels/:fid': () => ({
      funnel,
      steps: [
        { match: '/', visitors: 1000, dropOff: null },
        { match: 'signup', visitors: 250, dropOff: 0.75 },
      ],
    }),
    'GET /sites/:id/payments': () => ({
      items: [
        payment,
        { ...payment, id: 'ref_1', kind: 'refund', amount: -4990, renewal: false, matchedBy: null, name: null },
      ],
      nextCursor: null,
      total: 2,
    }),
    'POST /sites/:id/rematch': () => ({ matched: 1 }),
    'DELETE /sites/:id/data': () => ({ deleted: 10 }),
    'DELETE /sites/:id/visitors': () => ({ events: 12, sessions: 3, visitors: 1, payments: 1, claims: 0 }),
    'GET /sites/:id/imports': () => [],
    'POST /sites/:id/import': ({ body }) => ({
      visits: (body as { visits: unknown[] }).visits.length,
      events: 0,
      existing: { visits: 0, events: 0 },
      tooOld: { visits: 0, events: 0 },
    }),
    'DELETE /sites/:id/imports/:source': () => ({ visits: 0, events: 0, visitors: 0 }),
    ...overrides,
  }

  const match = (method: string, path: string): Handler | undefined => {
    for (const [route, handler] of Object.entries(routes)) {
      const [m, pattern] = route.split(' ') as [string, string]
      const regex = new RegExp(`^${pattern.replace(/:\w+/g, '[^/]+')}$`)
      if (m === method && regex.test(path)) return handler
    }
    return undefined
  }

  const fetcher: Fetcher = async (input, init = {}) => {
    const url = new URL(input, 'https://dash.example.com')
    const method = init.method ?? 'GET'
    const path = url.pathname.replace(/^\/api/, '')
    const recorded: Recorded = {
      method,
      path,
      params: Object.fromEntries(url.searchParams),
      body: typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
    }
    requests.push(recorded)
    await Promise.resolve()
    if (!state.loggedIn && !path.startsWith('/auth/login'))
      return Response.json({ error: 'Unauthorized' }, { status: 401 })
    const handler = match(method, path)
    if (!handler) return Response.json({ error: `No route ${method} ${path}` }, { status: 404 })
    const result = await handler(recorded)
    return result instanceof Response ? result : Response.json(result)
  }

  return {
    fetcher,
    requests,
    state,
    /** Requests matching method and path prefix. */
    find: (method: string, path: string) => requests.filter((r) => r.method === method && r.path.startsWith(path)),
  }
}
