import type {
  Annotation,
  BotFilters,
  BotStats,
  BreakdownRow,
  DefaultsGroup,
  Dimension,
  EmailSettings,
  EmailState,
  EventType,
  Funnel,
  FunnelResult,
  FunnelStep,
  HeatmapResult,
  JourneysResult,
  RetentionResult,
  Overview,
  Page,
  Payment,
  PaymentKind,
  PaymentProvider,
  PrivacyMode,
  Props,
  Query,
  PropertiesResult,
  Realtime,
  SessionSummary,
  ApiKey,
  ApiKeyEvent,
  ApiKeyScope,
  ShareLink,
  Webhook,
  WebhookEvent,
  WebhookFormat,
  ShareView,
  Site,
  SiteDefaults,
  SyncField,
  DomainRatingStatus,
  SyncPreview,
  Rollup,
  SearchConsoleStatus,
  SearchReport,
  SiteSummary,
  TargetsResult,
  TestDataInput,
  TestDataResult,
  TimeseriesPoint,
  VersionInfo,
  VitalsResult,
  EraseResult,
  VisitorSelector,
  Filters,
} from '../shared/types'
import { t } from './i18n'
import type { ImportRemoval, ImportResult, ImportSource, ImportSummary, ImportVisit } from '../shared/import/types'

export type Fetcher = (input: string, init?: RequestInit) => Promise<Response>

export interface SiteInput {
  name: string
  domain: string
  timezone?: string
  currency?: string
  privacyMode?: PrivacyMode
  /** Days events and sessions are kept; null or left out keeps everything. */
  retentionDays?: number | null
}

export type SitePatch = Partial<Omit<Site, 'id' | 'createdAt'>> & {
  /** Webhook signing secrets per provider; write-only. */
  webhookSecrets?: Partial<Record<PaymentProvider, string | null>>
}

export interface EventRow {
  id: string
  ts: number
  type: EventType
  name: string | null
  path: string | null
  props: Props | null
  sessionId: string
  visitorId: string
}

export interface SessionDetail {
  session: SessionSummary
  events: EventRow[]
}

/** What a new API key is made with. */
export interface ApiKeyInput {
  label?: string
  scope?: ApiKeyScope
  /** The sites the key may use; left out or empty means every site. */
  siteIds?: string[]
  /** The key stops working after this many days; left out means never. */
  expiresInDays?: number | null
  /** Addresses and ranges the key may be used from; left out or empty means any address. */
  ipAllowlist?: string[]
}

export interface ShareLinkInput {
  /** A name for the list, e.g. who the link is for. */
  label?: string
  /** Limits the link to these views; left out or empty shows every shareable view. */
  views?: ShareView[]
  /** Everything read through the link is limited to the visits this filter matches; it can't be changed later. */
  filter?: Filters
  /** The link stops working after this many days; left out means never. */
  expiresInDays?: number | null
}

/** What a shared dashboard starts from: the site's public details and the views its link shows. */
export interface SharedSite {
  site: Site
  /** Empty when the link shows every shareable view. */
  views: ShareView[]
  /** What the link is limited to, when it is locked to a filter. */
  filter?: Filters
}

export interface AnnotationInput {
  /** Plain text, at most 200 characters. */
  text: string
  /** Unix ms or an ISO 8601 date; default now. */
  ts?: number | string
}

export interface FunnelInput {
  name: string
  steps: FunnelStep[]
  strict?: boolean
}

export interface Paging {
  /** Keyset cursor from the previous page, in the default order only. */
  cursor?: string | null
  /** Rows to skip, for numbered pages. */
  offset?: number
  /** Rows per page; default 50, at most 500. */
  limit?: number
  /** A sort key of the list; default the time. */
  sort?: string
  /** Default `desc`. */
  order?: 'asc' | 'desc'
  /** Case-insensitive text matched in the list's text columns. */
  search?: string
  /** Only rows of this visitor id. */
  visitor?: string
}

export interface PaymentFilters {
  kind?: PaymentKind
  provider?: string
  /** `true`: matched to a visit; `false`: unattributed. */
  attributed?: boolean
}

export type ExportFormat = 'json' | 'csv'

/** Typed client for the admin routes. Every method rejects with `RequestError` on a non-2xx response. */
export interface ApiClient {
  login(password: string): Promise<unknown>
  logout(): Promise<unknown>
  /** Whether this browser is signed in, and how admins sign in: `password`, `custom` (the `verify()` option) or `none`. */
  me(): Promise<{ loggedIn: boolean; login: 'password' | 'custom' | 'none'; searchConsole?: boolean }>
  /** The site's Search Console link. These five answer only where the server has a Google client. */
  searchConsole(siteId: string): Promise<SearchConsoleStatus>
  /** Google's consent page; `back` is where the browser returns, when it is on the server's own origin. */
  connectSearchConsole(siteId: string, back: string): Promise<{ url: string }>
  setSearchProperty(siteId: string, property: string): Promise<SearchConsoleStatus>
  unlinkSearchConsole(siteId: string): Promise<unknown>
  searchReport(siteId: string, range: { from: number; to: number; tz?: string }): Promise<SearchReport>
  sites(): Promise<Site[]>
  /**
   * Every site's visitors, revenue and orders in the range (default the last 24 hours) and who is online. `series`
   * adds a visitors and a revenue series per site, `compare` the totals of the window before, `fresh` skips the cache.
   */
  summary(
    range?: { from: number; to: number },
    options?: { series?: 'hour' | 'day'; compare?: boolean; fresh?: boolean },
  ): Promise<SiteSummary[]>
  /** All sites added up in the range, and what each contributes; `fresh` skips the cache. */
  rollup(range: { from: number; to: number }, fresh?: boolean): Promise<Rollup>
  /** The address this browser reaches the server from, as ingest would see it; null when the server can't tell. */
  myIp(): Promise<{ ip: string | null }>
  /** The running version and the newest release, when the server could look it up. */
  version(): Promise<VersionInfo>
  site(siteId: string): Promise<Site>
  /** For a dashboard opened with a share link: the site and the views the link shows. */
  sharedSite(siteId: string): Promise<SharedSite>
  /** The site's share links, newest first, without their tokens. */
  shareLinks(siteId: string): Promise<ShareLink[]>
  /** Makes a read-only link. The token comes back only now; the server keeps just its hash. */
  createShareLink(siteId: string, input?: ShareLinkInput): Promise<{ link: ShareLink; token: string }>
  /** Ends a link at once. */
  revokeShareLink(siteId: string, linkId: string): Promise<unknown>
  /** The API keys, newest first, without their secrets. */
  apiKeys(): Promise<ApiKey[]>
  /** What happened to the keys, newest first. */
  apiKeyEvents(): Promise<ApiKeyEvent[]>
  /** Makes a key. The secret comes back only now. `password` is the admin password; admins verified another way omit it. */
  createApiKey(input: ApiKeyInput, password?: string): Promise<{ key: ApiKey; secret: string }>
  /** Gives a key a new secret; the old one works for `graceHours` more (0 stops it at once). */
  rollApiKey(id: string, graceHours: number, password?: string): Promise<{ key: ApiKey; secret: string }>
  /** Stops a key at once. Needs no password. */
  /** Replaces the addresses a key may be used from; an empty list allows any address. */
  setApiKeyAllowlist(id: string, ipAllowlist: string[], password?: string): Promise<ApiKey>
  disableApiKey(id: string): Promise<ApiKey>
  enableApiKey(id: string, password?: string): Promise<ApiKey>
  deleteApiKey(id: string, password?: string): Promise<unknown>
  /** The site's outbound webhooks. Addresses are shown as their host only. */
  webhooks(siteId: string): Promise<Webhook[]>
  /** Adds a webhook. The signing secret comes back only now. */
  createWebhook(
    siteId: string,
    input: { url: string; events: WebhookEvent[]; format: WebhookFormat },
  ): Promise<{ webhook: Webhook; secret: string }>
  updateWebhook(siteId: string, id: string, patch: { paused?: boolean }): Promise<Webhook>
  deleteWebhook(siteId: string, id: string): Promise<unknown>
  /** Sends a test notice and resolves to the outcome. */
  testWebhook(siteId: string, id: string): Promise<{ status: string }>
  /** Creates the site and resolves to it; its API key is shown later in the settings by rotating it. */
  createSite(input: SiteInput): Promise<Site>
  updateSite(siteId: string, patch: SitePatch): Promise<Site>
  /** What new sites start with. */
  siteDefaults(): Promise<SiteDefaults>
  saveSiteDefaults(patch: Partial<SiteDefaults>): Promise<SiteDefaults>
  /** Copies the defaults of the chosen groups onto every site; resolves to how many sites there are. */
  applySiteDefaults(groups: DefaultsGroup[]): Promise<{ updated: number }>
  /**
   * Deletes the site and all of its data. The server asks for proof: the site's domain typed out (`confirm`), and the
   * admin password unless admins sign in through `verify()`.
   */
  deleteSite(siteId: string, proof: { confirm: string; password?: string }): Promise<unknown>
  rotateKey(siteId: string): Promise<{ apiKey: string }>
  /** Reads the site's own page and says what differs from what is stored. Changes nothing. */
  previewSync(siteId: string): Promise<SyncPreview>
  /** Takes over the chosen details from the site's page; resolves to the site and the details that were taken. */
  applySync(siteId: string, fields: SyncField[]): Promise<{ site: Site; applied: SyncField[] }>
  /** Whether the server has an Ahrefs key, and the site as it stands. */
  domainRating(siteId: string): Promise<DomainRatingStatus>
  /** Asks Ahrefs for the site's Domain Rating again now. */
  checkDomainRating(siteId: string): Promise<DomainRatingStatus>
  /** The dashboard settings shared by every admin; `{}` before anything was saved. */
  preferences(): Promise<Record<string, unknown>>
  savePreferences(preferences: Record<string, unknown>): Promise<Record<string, unknown>>
  /** Whether the server has an email sender, and the owner's email settings. */
  email(): Promise<EmailState>
  saveEmail(settings: Partial<EmailSettings>): Promise<EmailSettings>
  /** Sends a test message to `to` (default the saved recipient); rejects with the sender's error. */
  sendTestEmail(to?: string): Promise<{ ok: true; to: string }>
  /** Whether the server was started with `debug: true`. */
  debug(): Promise<{ enabled: boolean }>
  /** Writes made-up traffic and payments; needs `debug: true` on the server. */
  generateTestData(input: TestDataInput): Promise<TestDataResult>
  /** Removes the sites `generateTestData` made. */
  deleteTestSites(): Promise<{ deleted: number }>
  overview(siteId: string, query: Query): Promise<Overview>
  timeseries(siteId: string, query: Query): Promise<TimeseriesPoint[]>
  /** `offset` skips rows already shown, for "Show more". */
  breakdown(siteId: string, dimension: Dimension, query: Query, options?: { offset?: number }): Promise<BreakdownRow[]>
  bots(siteId: string, query: Query, filters?: BotFilters): Promise<BotStats>
  /** The keys of a goal's custom properties, or with `key` the values of one. */
  properties(
    siteId: string,
    query: Query,
    options: { name: string; key?: string; type?: 'goal' | 'pageview' },
  ): Promise<PropertiesResult>
  realtime(siteId: string): Promise<Realtime>
  /** How far each goal target is in its own period, whatever range the dashboard shows. */
  targets(siteId: string): Promise<TargetsResult>
  /** The 75th percentile of Core Web Vitals for the site and its pages with the most reports. */
  vitals(siteId: string, query: Query): Promise<VitalsResult>
  journeys(siteId: string, query: Query): Promise<JourneysResult>
  heatmap(siteId: string, query: Query): Promise<HeatmapResult>
  retention(siteId: string, query: Query): Promise<RetentionResult>
  sessions(siteId: string, query: Query & Paging): Promise<Page<SessionSummary>>
  session(siteId: string, sessionId: string): Promise<SessionDetail>
  events(siteId: string, query: Query & Paging & { name?: string; type?: EventType }): Promise<Page<EventRow>>
  /** Adds a dated note to the site's charts. Notes are read with `timeseries`, on the points they fall in. */
  createAnnotation(siteId: string, input: AnnotationInput): Promise<Annotation>
  updateAnnotation(siteId: string, id: string, patch: Partial<AnnotationInput>): Promise<Annotation>
  deleteAnnotation(siteId: string, id: string): Promise<unknown>
  funnels(siteId: string): Promise<Funnel[]>
  createFunnel(siteId: string, input: FunnelInput): Promise<Funnel>
  updateFunnel(siteId: string, funnelId: string, input: FunnelInput): Promise<Funnel>
  deleteFunnel(siteId: string, funnelId: string): Promise<unknown>
  funnel(siteId: string, funnelId: string, query: Query): Promise<FunnelResult>
  payments(siteId: string, query: Query & Paging & PaymentFilters): Promise<Page<Payment>>
  rematch(siteId: string): Promise<unknown>
  purge(siteId: string, before: number): Promise<unknown>
  /** Deletes everything held about one visitor, or about every visitor given an email. Admin only. */
  eraseVisitor(siteId: string, selector: VisitorSelector): Promise<EraseResult>
  /** URL of the download of everything held about one visitor (cookie auth, so it works as a plain link). */
  visitorExportUrl(siteId: string, visitor: string): string
  /** What each source imported into the site. */
  imports(siteId: string): Promise<ImportSummary[]>
  /** Stores one chunk of visits from another tool; at most 200 visits and 1000 events per call. */
  importVisits(siteId: string, source: ImportSource, visits: readonly ImportVisit[]): Promise<ImportResult>
  /** Deletes everything a source imported into the site. */
  removeImport(siteId: string, source: ImportSource): Promise<ImportRemoval>
  /** URL of the export download (cookie auth, so it works as a plain link). */
  exportUrl(siteId: string, format: ExportFormat): string
  /** Forgets the answers kept for a short while, so the next reads go to the server. */
  clearCache(): void
}

export class RequestError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'RequestError'
    this.status = status
  }
}

const iso = (ms: number): string => new Date(ms).toISOString()

/** Query string for a stats query: ISO dates, then interval, tz, paging and one key per filter. */
export function queryParams(
  query: Query & Paging & PaymentFilters & { name?: string; type?: EventType; dimension?: Dimension },
): URLSearchParams {
  const { from, to, filters, ...rest } = query
  const params = new URLSearchParams({ from: iso(from), to: iso(to) })
  for (const [key, value] of Object.entries({ ...rest, ...filters })) {
    if (value != null && value !== '') params.set(key, String(value))
  }
  return params
}

/**
 * How long a read is answered from memory. Views opened again soon after, and the parts of a view asking for the
 * same numbers, share one request; that matters when every request is billed, as on serverless hosts.
 */
const CACHE_MS = 60_000

export function createApiClient(api: string, fetcher: Fetcher = (input, init) => fetch(input, init)): ApiClient {
  const base = api.replace(/\/+$/, '')
  const cache = new Map<string, { at: number; done: boolean; value: Promise<unknown> }>()
  const site = (id: string): string => `/sites/${encodeURIComponent(id)}`

  async function request<T>(method: string, path: string, body?: unknown, params?: URLSearchParams): Promise<T> {
    const search = params?.size ? `?${params.toString()}` : ''
    let response: Response
    try {
      response = await fetcher(base + path + search, {
        method,
        credentials: 'include',
        headers: body === undefined ? { Accept: 'application/json' } : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    } catch (cause) {
      // The request never got an answer: offline, or an ad blocker or privacy extension cancelled it.
      throw new Error(
        t("The request didn't get through. If you use an ad blocker, turn it off for this site and reload."),
        {
          cause,
        },
      )
    }
    const text = await response.text()
    let data: unknown
    try {
      data = text ? JSON.parse(text) : undefined
    } catch {
      data = text
    }
    if (!response.ok) {
      const message = (data as { error?: unknown } | undefined)?.error
      throw new RequestError(response.status, typeof message === 'string' ? message : `HTTP ${response.status}`)
    }
    return data as T
  }

  /**
   * A read, shared with an identical one still on its way and, unless `fresh`, answered from the cache for a while.
   * Polling asks for `fresh` reads. Failures aren't kept.
   */
  const get = <T>(path: string, params?: URLSearchParams, fresh = false): Promise<T> => {
    const key = params?.size ? `${path}?${params.toString()}` : path
    const now = Date.now()
    const hit = cache.get(key)
    if (hit && (!hit.done || (!fresh && now - hit.at < CACHE_MS))) return hit.value as Promise<T>
    const entry = { at: now, done: false, value: request<T>('GET', path, undefined, params) as Promise<unknown> }
    cache.set(key, entry)
    entry.value.then(
      () => {
        entry.done = true
      },
      () => {
        if (cache.get(key) === entry) cache.delete(key)
      },
    )
    return entry.value as Promise<T>
  }
  // Anything written may change what was read before.
  const write = <T>(method: string, path: string, body?: unknown, params?: URLSearchParams): Promise<T> => {
    cache.clear()
    return request<T>(method, path, body, params).finally(() => cache.clear())
  }

  return {
    login: (password) => write('POST', '/auth/login', { password }),
    logout: () => write('POST', '/auth/logout', {}),
    me: () => get('/auth/me'),
    sites: () => get('/sites'),
    myIp: () => get('/my-ip', undefined, true),
    version: () => get('/version'),
    summary: (range, options = {}) => {
      const params = range && new URLSearchParams({ from: iso(range.from), to: iso(range.to) })
      if (params && options.series) params.set('series', options.series)
      if (params && options.compare) params.set('compare', '1')
      return get('/summary', params, options.fresh)
    },
    searchConsole: (id) => get(`${site(id)}/search-console`),
    connectSearchConsole: (id, back) => write('POST', `${site(id)}/search-console/connect`, { back }),
    setSearchProperty: (id, property) => write('PUT', `${site(id)}/search-console`, { property }),
    unlinkSearchConsole: (id) => write('DELETE', `${site(id)}/search-console`),
    searchReport: (id, range) => {
      const params = new URLSearchParams({ from: iso(range.from), to: iso(range.to) })
      if (range.tz) params.set('tz', range.tz)
      return get(`${site(id)}/search-console/report`, params)
    },
    rollup: (range, fresh) => get('/rollup', new URLSearchParams({ from: iso(range.from), to: iso(range.to) }), fresh),
    site: (id) => get(site(id)),
    sharedSite: (id) =>
      get<{
        site: Pick<
          Site,
          'id' | 'name' | 'domain' | 'timezone' | 'currency' | 'privacyMode' | 'createdAt' | 'color' | 'iconHash'
        >
        views: ShareView[]
        filter?: Filters
      }>(`${site(id)}/shared`).then((shared) => ({
        // The link shows no settings, so the fields only an admin sees are filled with plain defaults.
        site: {
          retentionDays: null,
          allowLocalhost: false,
          paused: false,
          ignoredIps: [],
          blockedCountries: [],
          ignoreAdmins: false,
          pathRules: [],
          channelRules: [],
          pageGoals: [],
          targets: [],
          alertRules: [],
          vitalsSample: 0,
          nameSynced: false,
          ...shared.site,
        },
        views: shared.views,
        ...(shared.filter && { filter: shared.filter }),
      })),
    shareLinks: (id) => get(`${site(id)}/share-links`),
    createShareLink: (id, input = {}) => write('POST', `${site(id)}/share-links`, input),
    revokeShareLink: (id, linkId) => write('DELETE', `${site(id)}/share-links/${encodeURIComponent(linkId)}`),
    apiKeys: () => get('/api-keys'),
    apiKeyEvents: () => get('/api-keys/events'),
    createApiKey: (input, password) => write('POST', '/api-keys', { ...input, password }),
    rollApiKey: (id, graceHours, password) =>
      write('POST', `/api-keys/${encodeURIComponent(id)}/roll`, { graceHours, password }),
    setApiKeyAllowlist: (id, ipAllowlist, password) =>
      write('PATCH', `/api-keys/${encodeURIComponent(id)}`, { ipAllowlist, password }),
    disableApiKey: (id) => write('POST', `/api-keys/${encodeURIComponent(id)}/disable`, {}),
    enableApiKey: (id, password) => write('POST', `/api-keys/${encodeURIComponent(id)}/enable`, { password }),
    deleteApiKey: (id, password) => write('DELETE', `/api-keys/${encodeURIComponent(id)}`, { password }),
    webhooks: (id) => get(`${site(id)}/webhooks`),
    createWebhook: (id, input) => write('POST', `${site(id)}/webhooks`, input),
    updateWebhook: (id, wid, patch) => write('PATCH', `${site(id)}/webhooks/${encodeURIComponent(wid)}`, patch),
    deleteWebhook: (id, wid) => write('DELETE', `${site(id)}/webhooks/${encodeURIComponent(wid)}`),
    testWebhook: (id, wid) => write('POST', `${site(id)}/webhooks/${encodeURIComponent(wid)}/test`, {}),
    createSite: (input) => write<{ site: Site }>('POST', '/sites', input).then((created) => created.site),
    updateSite: (id, patch) => write('PATCH', site(id), patch),
    siteDefaults: () => get('/site-defaults'),
    saveSiteDefaults: (patch) => write('PUT', '/site-defaults', patch),
    applySiteDefaults: (groups) => write('POST', '/site-defaults/apply', { groups }),
    deleteSite: (id, proof) => write('DELETE', site(id), proof),
    rotateKey: (id) => write('POST', `${site(id)}/rotate-key`, {}),
    previewSync: (id) => write('POST', `${site(id)}/sync`, {}),
    applySync: (id, fields) => write('POST', `${site(id)}/sync/apply`, { fields }),
    domainRating: (id) => get(`${site(id)}/domain-rating`),
    checkDomainRating: (id) => write('POST', `${site(id)}/domain-rating`, {}),
    preferences: () => get('/preferences'),
    savePreferences: (preferences) => write('PUT', '/preferences', preferences),
    email: () => get('/email'),
    saveEmail: (settings) => write('PUT', '/email', settings),
    sendTestEmail: (to) => write('POST', '/email/test', to ? { to } : {}),
    debug: () => get('/debug'),
    generateTestData: (input) => write('POST', '/debug/generate', input),
    deleteTestSites: () => write('DELETE', '/debug/sites'),
    overview: (id, query) => get(`${site(id)}/overview`, queryParams(query)),
    timeseries: (id, query) => get(`${site(id)}/timeseries`, queryParams(query)),
    breakdown: (id, dimension, query, options) =>
      get(`${site(id)}/breakdown`, queryParams({ ...query, dimension, ...options })),
    properties: (id, query, options) => get(`${site(id)}/properties`, queryParams({ ...query, ...options })),
    bots: (id, query, filters = {}) => {
      const params = queryParams(query)
      for (const name of ['crawler', 'category', 'page'] as const) {
        for (const value of filters[name] ?? []) params.append(name, value)
      }
      return get(`${site(id)}/bots`, params)
    },
    realtime: (id) => get(`${site(id)}/realtime`, undefined, true),
    targets: (id) => get(`${site(id)}/targets`),
    vitals: (id, query) => get(`${site(id)}/vitals`, queryParams(query)),
    journeys: (id, query) => get(`${site(id)}/journeys`, queryParams(query)),
    heatmap: (id, query) => get(`${site(id)}/heatmap`, queryParams(query)),
    retention: (id, query) => get(`${site(id)}/retention`, queryParams(query)),
    sessions: (id, query) => get(`${site(id)}/sessions`, queryParams(query)),
    session: (id, sessionId) => get(`${site(id)}/sessions/${encodeURIComponent(sessionId)}`),
    events: (id, query) => get(`${site(id)}/event-log`, queryParams(query)),
    createAnnotation: (id, input) => write('POST', `${site(id)}/annotations`, input),
    updateAnnotation: (id, noteId, patch) =>
      write('PATCH', `${site(id)}/annotations/${encodeURIComponent(noteId)}`, patch),
    deleteAnnotation: (id, noteId) => write('DELETE', `${site(id)}/annotations/${encodeURIComponent(noteId)}`),
    funnels: (id) => get(`${site(id)}/funnels`),
    createFunnel: (id, input) => write('POST', `${site(id)}/funnels`, input),
    updateFunnel: (id, funnelId, input) => write('PATCH', `${site(id)}/funnels/${encodeURIComponent(funnelId)}`, input),
    deleteFunnel: (id, funnelId) => write('DELETE', `${site(id)}/funnels/${encodeURIComponent(funnelId)}`),
    funnel: (id, funnelId, query) => get(`${site(id)}/funnels/${encodeURIComponent(funnelId)}`, queryParams(query)),
    payments: (id, query) => get(`${site(id)}/payments`, queryParams(query)),
    rematch: (id) => write('POST', `${site(id)}/rematch`, {}),
    // The server deletes in bounded steps and answers `done: false` when more is left.
    purge: async (id, before) => {
      const params = new URLSearchParams({ before: iso(before) })
      let result: unknown
      do result = await write('DELETE', `${site(id)}/data`, undefined, params)
      while ((result as { done?: boolean } | undefined)?.done === false)
      return result
    },
    eraseVisitor: (id, selector) => write('DELETE', `${site(id)}/visitors`, undefined, new URLSearchParams(selector)),
    visitorExportUrl: (id, visitor) => `${base}${site(id)}/visitors/export?visitor=${encodeURIComponent(visitor)}`,
    imports: (id) => get(`${site(id)}/imports`, undefined, true),
    importVisits: (id, source, visits) => write('POST', `${site(id)}/import`, { source, visits }),
    removeImport: (id, source) => write('DELETE', `${site(id)}/imports/${encodeURIComponent(source)}`),
    exportUrl: (id, format) => `${base}${site(id)}/export?format=${format}`,
    clearCache: () => cache.clear(),
  }
}
