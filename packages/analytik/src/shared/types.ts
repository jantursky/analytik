import type { Channel } from './channels'

/** Shared contract between the server, tracker, client and dashboard. */
import type { BotCategory } from './ua'

export type { BotCategory }

export type PrivacyMode = 'strict' | 'enriched' | 'persistent'
export type Interval = 'hour' | 'day' | 'week' | 'month'
export type EventType = 'pageview' | 'goal' | 'outbound' | 'ping' | 'identify' | 'revenue'
export type PaymentKind = 'payment' | 'refund'
export type PaymentMatch = 'metadata' | 'return_page' | 'customer' | 'email' | 'timing'
export type PaymentProvider = 'stripe' | 'dodo' | 'lemonsqueezy' | 'paddle' | 'polar' | 'razorpay' | 'creem' | 'gumroad'

export type Dimension =
  | 'channel'
  | 'source'
  | 'referrer'
  | 'campaign'
  | 'medium'
  | 'term'
  | 'content'
  | 'ref'
  | 'page'
  | 'entry'
  | 'exit'
  | 'country'
  | 'region'
  | 'city'
  | 'browser'
  | 'browser_version'
  | 'os'
  | 'os_version'
  | 'device'
  | 'screen'
  | 'language'
  | 'hostname'
  | 'event'
  | 'outbound'
  | 'goal'

/** A filter key: a dimension, or a goal property written `prop:<key>`. */
export type FilterKey = Dimension | `prop:${string}`

export type Props = Record<string, string | number | boolean | null>

/** How long a goal target runs; each period starts in the site's time zone (weeks on Monday). */
export type TargetPeriod = 'week' | 'month' | 'quarter'

/** "1,000 `signup` goals a month": the number a goal should reach within one period. */
export interface GoalTarget {
  goal: string
  target: number
  period: TargetPeriod
}

/** One target with the count so far in its current period. */
export interface TargetProgress extends GoalTarget {
  /** Goals recorded since the period began. */
  count: number
  /** Unix ms, `[start, end)` of the current period in the site's time zone. */
  start: number
  end: number
  /** Where the period would end at the current pace; null until a tenth of the period has passed. */
  projection: number | null
}

export interface TargetsResult {
  /** Unix ms the counts were taken. */
  now: number
  targets: TargetProgress[]
}

/**
 * Tells the owner when visitors, or a goal, in the last full hour or day differ by at least `percent` from the same
 * window a week earlier. A window whose baseline is under `minimum` is too small to judge and never alerts.
 */
export interface AlertRule {
  metric: 'visitors' | 'goal'
  /** The goal's name, when `metric` is `goal`. */
  goal?: string
  window: 'hour' | 'day'
  direction: 'up' | 'down'
  /** 1 to 10,000 for `up`, 1 to 100 for `down`. */
  percent: number
  minimum: number
}

export interface Site {
  id: string
  name: string
  domain: string
  timezone: string
  currency: string
  privacyMode: PrivacyMode
  retentionDays: number | null
  allowLocalhost: boolean
  /** Tracking is paused: tracker events and server goals are dropped, payments are still recorded. */
  paused: boolean
  /** Addresses and CIDR ranges whose events are dropped. */
  ignoredIps: string[]
  /** Two-letter codes of countries whose events are not stored; an unknown country is stored. */
  blockedCountries: string[]
  /** Events from browsers with an admin session are dropped (same-origin setups only). */
  ignoreAdmins: boolean
  /** Rules applied to page paths before they are stored, at most 50; the first that matches decides. */
  pathRules: PathRule[]
  /** Rules that send a referrer host or tag to a channel when stats are read, at most 50; the first that matches decides. */
  channelRules: ChannelRule[]
  /** Goals that are a visit to a page, at most 20; they also count the visits from before they were added. */
  pageGoals: PageGoal[]
  /** Targets for goals, at most 20. */
  targets: GoalTarget[]
  alertRules: AlertRule[]
  /** Share of page views, in percent, that measure Core Web Vitals; 0 turns it off. */
  vitalsSample: number
  createdAt: number
  /** Which payment providers have a webhook secret configured. Secrets themselves are never returned. */
  webhooks?: Record<PaymentProvider, boolean>
  /** Token for the public read-only dashboard link, or null when sharing is off. */
  shareToken?: string | null
  /** The `theme-color` of the site's own page, as `#rrggbb`, taken over by a sync; null until then. */
  color: string | null
  /** The name came from the site's page, not from the admin. */
  nameSynced: boolean
  /** Hash of the icon the server stored for the site; null when it holds none. Changes when the icon does. */
  iconHash: string | null
  /** The site's Ahrefs Domain Rating, 0 to 100; null when none was read (no API key, or not checked yet). */
  domainRating?: number | null
  /** When the rating was read, in milliseconds since the epoch. */
  domainRatingAt?: number | null
  /** The rating before the last change, or null when it has not changed since it was first read. */
  domainRatingPrevious?: number | null
  /** When the rating last changed value, in milliseconds since the epoch. */
  domainRatingChangedAt?: number | null
}

/** What the Domain Rating card shows: whether the server has an Ahrefs key, and the rating it holds. */
export interface DomainRatingStatus {
  enabled: boolean
  site: Site
}

/**
 * A path rule. The pattern must start with `/`: `*` matches within one segment, `**` across segments and `:name`
 * is one segment. `exclude` drops what matches; `rewrite` stores `to` instead.
 */
export type PathRule = { type: 'exclude'; pattern: string } | { type: 'rewrite'; pattern: string; to: string }

/**
 * Sends the visits of a referrer host (and its subdomains) or of a `utm_source` or `ref` value to a channel, when stats
 * are read; stored visits are not changed. The first rule that matches decides, before the built-in channels.
 */
export interface ChannelRule {
  type: 'host' | 'tag'
  /** A lowercase host such as `news.example.com`, or a tag such as `newsletter`. */
  value: string
  channel: Channel
}

/** A visit to a page counted as a goal. */
export interface PageGoal {
  name: string
  /** A page path such as `/thank-you`; a trailing `*` matches every path that starts with the rest. */
  path: string
}

/** The details of a site that can be taken over from its own website. */
export type SyncField = 'name' | 'color' | 'icon'

/** Whether the page loads this server's tracker; `unknown` when it could not be read or the server's host is not known. */
export type TrackerStatus = 'found' | 'not-found' | 'unknown'

/** One detail of a site and what its page says; `changed` is false when they already agree. */
export interface SyncChange {
  field: SyncField
  /** The stored value; for the icon its hash. */
  current: string | null
  /** What the page says; for the icon a `data:` URL. */
  found: string | null
  changed: boolean
  /** Only for the name: it was typed by hand, so replacing it is the admin's call. */
  manual?: boolean
  /** Only for the icon: the page's icon for a dark theme, as a `data:` URL, when it has one that differs. */
  foundDark?: string | null
}

/** What reading a site's own page found, against what is stored. */
export interface SyncPreview {
  /** Why nothing was read: a generated test site has no website to ask. */
  skipped?: 'test-site'
  reachable: boolean
  tracker: TrackerStatus
  changes: SyncChange[]
}

/** The groups of site settings that can be set once for every site. */
export const DEFAULT_GROUPS = {
  basics: ['timezone', 'currency', 'allowLocalhost'],
  privacy: ['privacyMode', 'retentionDays', 'ignoredIps', 'ignoreAdmins'],
  tracking: ['vitalsSample', 'targets'],
} as const

export type DefaultsGroup = keyof typeof DEFAULT_GROUPS

/** What a new site starts with, and what "apply to all sites" copies onto the existing ones. */
export type SiteDefaults = Pick<Site, (typeof DEFAULT_GROUPS)[DefaultsGroup][number]>

/** Core Web Vitals of one page load: Largest Contentful Paint and Interaction to Next Paint in ms, Cumulative Layout Shift as a score. */
export interface Vitals {
  l?: number
  i?: number
  c?: number
}

export type VitalMetric = 'lcp' | 'inp' | 'cls'

/** The 75th percentile of each metric over some reports; null when none of them measured it. */
export interface VitalValues {
  /** Reports that carry any metric. */
  samples: number
  lcp: number | null
  inp: number | null
  cls: number | null
}

/** Properties of one goal's events in a range: the keys, or the values of one key. */
export interface PropertiesResult {
  name: string
  /** The key whose values are listed; null when the keys are. */
  key: string | null
  keys: { key: string; events: number }[]
  values: { value: string; visitors: number; events: number }[]
  /** The values beyond the cap, together; null when nothing was left out. */
  other: { visitors: number; events: number } | null
}

export const WEBHOOK_EVENTS = ['goal', 'payment', 'alert'] as const
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number]
/** `json` is the signed payload; `chat` is one line of text for Slack and Discord incoming webhooks. */
export type WebhookFormat = 'json' | 'chat'

/** An outbound webhook as an admin sees it. The address is shown as its host only, since chat addresses are secrets. */
export interface Webhook {
  id: string
  siteId: string
  host: string
  events: WebhookEvent[]
  format: WebhookFormat
  paused: boolean
  /** `ok`, `HTTP 500`, `timeout` or `error`: the outcome of the last delivery that differed from the one before. */
  lastStatus: string | null
  lastAt: number | null
  createdAt: number
}

/** Core Web Vitals of a range: the whole site and its pages with the most reports. */
export interface VitalsResult {
  /** Whether the site measures them at all. */
  enabled: boolean
  total: VitalValues
  pages: (VitalValues & { path: string })[]
}

/** One weekly cohort: the visitors first seen in the week starting at `week`, and how many of them came back. */
export interface RetentionCohort {
  /** Start of the week (Monday, UTC) in epoch milliseconds. */
  week: number
  size: number
  /** Visitors of the cohort active in the week `index` weeks after it began; index 0 is the cohort's own week. */
  active: number[]
}

/** Visitors per weekday and hour of the day in the time zone, for the busiest-hours grid. */
export interface HeatmapResult {
  from: number
  to: number
  tz: string
  /** `cells[weekday][hour]`: weekday 0 is Monday, hour 0 to 23. */
  cells: number[][]
}

export interface RetentionResult {
  /** False unless the site recognises visitors across days (the persistent privacy mode). */
  available: boolean
  privacyMode: PrivacyMode
  from: number
  to: number
  cohorts: RetentionCohort[]
}

/** One stop in a journey: a page at a step, the rest of that step's pages grouped as "Other", or the end of a session. */
export interface JourneyNode {
  /** `step:path`, `step:*` for the grouped rest and `step:exit` for sessions that ended before this step. */
  id: string
  /** 1 to 4 for pages, one more than the last page for the exit. */
  step: number
  kind: 'page' | 'other' | 'exit'
  /** The page path; null for the grouped rest and the exit. */
  path: string | null
  sessions: number
}

/** Sessions that went from one node to the next. */
export interface JourneyLink {
  from: string
  to: string
  sessions: number
}

/** How sessions move between pages: the most common first four pages, with where each path ends. */
export interface JourneysResult {
  /** The range actually read; a long range is cut to its last 30 days. */
  from: number
  to: number
  capped: boolean
  /** Sessions analysed, newest first, at most the server's cap. */
  sessions: number
  /** Of those, sessions that viewed more than one page. */
  multiPage: number
  nodes: JourneyNode[]
  links: JourneyLink[]
}

/** What the tracker posts to `POST {basePath}/event`. Without `m` the server treats the event as `strict`. */
export interface TrackerPayload {
  w: string
  t: EventType
  u: string
  r?: string
  vid?: string
  sid?: string
  sw?: number
  /** Primary language of the browser, such as `de`. */
  lg?: string
  n?: string
  p?: Props
  d?: number
  a?: number
  c?: string
  o?: string
  m?: PrivacyMode
  /** Core Web Vitals, sent once with the update on leaving a page when the site measures them. */
  v?: Vitals
}

/** A subscription that started without a payment, such as a free trial. */
export interface SubscriptionStart {
  subscriptionId: string
  visitorId?: string
  sessionId?: string
  /** The site the checkout named, when one did. */
  siteId?: string
  ts?: number
}

export interface PaymentInput {
  id: string
  /** Minor units (cents). */
  amount: number
  currency: string
  kind?: PaymentKind
  email?: string
  name?: string
  customerId?: string
  subscriptionId?: string
  orderId?: string
  visitorId?: string
  sessionId?: string
  /**
   * The site the checkout came from, from `analytik_site_id` in the checkout metadata. A webhook for another site
   * ignores the payment, so one provider account can feed several sites.
   */
  siteId?: string
  renewal?: boolean
  /** Unix milliseconds. Defaults to now. */
  ts?: number
  /**
   * Refunds without their own id: the total refunded for the order so far. Only the part not recorded yet is
   * stored, so a second partial refund adds the difference and a retried webhook adds nothing.
   */
  refundedTotal?: number
}

export interface Payment extends Required<Pick<PaymentInput, 'id' | 'amount' | 'currency'>> {
  siteId: string
  provider: string
  kind: PaymentKind
  ts: number
  visitorId: string | null
  sessionId: string | null
  customerId: string | null
  email: string | null
  name: string | null
  renewal: boolean
  matchedBy: PaymentMatch | null
  subscriptionId: string | null
  orderId: string | null
}

// eslint-disable-next-line @typescript-eslint/consistent-indexed-object-style -- an interface, so integrators can extend it
export interface Filters {
  [dimension: string]: string | undefined
}

export interface Query {
  /** Unix milliseconds, inclusive. */
  from: number
  /** Unix milliseconds, exclusive. */
  to: number
  interval?: Interval
  tz?: string
  filters?: Filters
  /** Also return the same numbers for the period just before (`previous`) or a year earlier (`year`). */
  compare?: Comparison
}

export type Comparison = 'previous' | 'year'

export interface Delta {
  value: number
  previous: number
  /** Relative change, `null` when `previous` is 0. */
  change: number | null
}

export interface Overview {
  visitors: Delta
  sessions: Delta
  pageviews: Delta
  bounceRate: Delta
  avgDurationMs: Delta
  revenue: Delta
  orders: Delta
  conversionRate: Delta
  revenuePerVisitor: Delta
  currency: string
  online: number
  /** Payments in other currencies than the site's, left out of the revenue numbers above. */
  otherCurrencies: { currency: string; amount: number; orders: number }[]
}

/** Where a site's Search Console link stands. */
export interface SearchConsoleStatus {
  linked: boolean
  /** The property reports are read from; empty until one is chosen. */
  property: string
  /** The properties the linked Google account can read; empty when not linked. */
  properties: string[]
}

export interface SearchKeyword {
  query: string
  page: string
  clicks: number
  impressions: number
  /** Average position in the results, from 1. */
  position: number
}

/** Queries of the linked property in a range, most clicks first. */
export interface SearchReport {
  property: string
  rows: SearchKeyword[]
}

/** All sites added up, with what each contributes, from `GET /rollup`. */
export interface Rollup {
  from: number
  to: number
  /** The sites' visitors added up: ids are per site, so someone who visits two sites counts on each. */
  visitors: number
  pageviews: number
  sites: { siteId: string; visitors: number; pageviews: number }[]
}

/** A site's headline numbers on the sites overview, from `GET /summary`. */
export interface SiteSummary {
  siteId: string
  visitors: number
  /** Revenue in the site's currency, minor units. */
  revenue: number
  orders: number
  currency: string
  online: number
  /** Visitors per bucket from the start of the range; only when a series was asked for. */
  traffic?: number[]
  /** Revenue per bucket (minor units), same buckets as `traffic`. */
  sales?: number[]
  /** The window before, of equal length; only when a comparison was asked for. */
  previous?: { visitors: number; revenue: number; orders: number }
}

export interface TimeseriesPoint {
  /** Bucket start, unix milliseconds. */
  ts: number
  visitors: number
  sessions: number
  pageviews: number
  revenue: number
  orders: number
  /** Share of the bucket's sessions with one pageview and no goal, 0 to 1. */
  bounceRate: number
  avgDurationMs: number
  /** Paying customers (first payments) over visitors, 0 to 1. */
  conversionRate: number
  revenuePerVisitor: number
  /** The bucket at the same position in the comparison period, when `compare` was asked for. */
  previous?: Omit<TimeseriesPoint, 'previous' | 'notes'>
  /** Notes dated inside this bucket; left out when there are none. */
  notes?: Annotation[]
}

/** A dated note on a site's charts, such as "launched on Product Hunt". */
export interface Annotation {
  id: string
  /** The day or moment the note is about, unix milliseconds. */
  ts: number
  /** Plain text, at most 200 characters. */
  text: string
  createdAt: number
}

export interface BreakdownRow {
  key: string
  visitors: number
  sessions: number
  pageviews: number
  revenue: number
  orders: number
  conversionRate: number
  /** Pages only: average seconds on the page, when the visits in the range have a measurable time. */
  avgTimeOnPage?: number
  /** Pages only: average deepest scroll in percent, when the site loads the extras script with `data-scroll`. */
  avgScrollDepth?: number
  /** The row's numbers in the comparison period (all 0 when it had none), when `compare` was asked for. */
  previous?: Omit<BreakdownRow, 'key' | 'previous' | 'avgTimeOnPage' | 'avgScrollDepth'>
}

export interface Realtime {
  online: number
  recent: { ts: number; type: EventType; name: string | null; path: string | null; country: string | null }[]
  /** Visits seen in the last five minutes that have coordinates, newest first. */
  locations: RealtimeVisit[]
}

export interface RealtimeVisit {
  lat: number
  lon: number
  country: string | null
  city: string | null
  sessionId: string
  visitorId: string
  /** The page the visitor is on now (the visit's last page). */
  page: string | null
  source: string
  browser: string | null
  device: string | null
  startedAt: number
  lastSeen: number
}

export interface SessionSummary {
  id: string
  visitorId: string
  startedAt: number
  durationMs: number
  pageviews: number
  goals: number
  entryPage: string | null
  exitPage: string | null
  source: string
  channel: string
  country: string | null
  city: string | null
  browser: string | null
  os: string | null
  device: string | null
  revenue: number
}

export interface Page<T> {
  items: T[]
  /** For the next page in the default order; null on the last page, and whenever `sort` or `offset` is used. */
  nextCursor: string | null
  /** Rows matching the query across all pages. */
  total: number
}

export interface Funnel {
  id: string
  name: string
  steps: FunnelStep[]
  /** Each step must be the visitor's next page view or goal after the one before. */
  strict?: boolean
}

export interface FunnelStep {
  type: 'page' | 'goal'
  /** Page path (supports a trailing `*`) or goal name. */
  match: string
  /** Event properties the step also requires, up to three, all on the same event. */
  props?: FunnelCondition[]
}

export interface FunnelCondition {
  key: string
  value: string
}

export interface FunnelResult {
  funnel: Funnel
  /** `previous` is the step's visitors in the earlier period, when the query asks for a comparison. */
  steps: { match: string; visitors: number; dropOff: number | null; previous?: number }[]
  /** Always `false`: the database counts every event of the range. Kept so older readers still find it. */
  truncated: boolean
}

export interface AttributionIds {
  analytik_visitor_id: string
  analytik_session_id: string
  analytik_site_id: string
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

export interface VisitorProfile {
  id: string
  firstSeen: number
  userId: string | null
  name: string | null
  email: string | null
  sessions: number
}

export interface SessionDetail {
  session: SessionSummary
  visitor: VisitorProfile | null
  events: EventRow[]
  payments: Payment[]
}

/** What `POST /debug/generate` writes. Every field is optional. */
export interface TestDataInput {
  /** Write into this site instead of making new test sites. */
  siteId?: string
  /** New test sites to make, 1 to 20. Default 1. */
  sites?: number
  /** Days of history ending now, 0 to 730; 0 makes empty sites. Default 30. */
  days?: number
  /** Average visits per day and site, 0 to 100,000; 0 makes empty sites. Default 500. */
  visitorsPerDay?: number
  /** Multiplies every price (900, 2,900 and 9,900 minor units), e.g. 1000 for revenue in the millions. Default 1. */
  priceScale?: number
  /** Currency of new test sites. Default `USD`. */
  currency?: string
  /**
   * Make the new sites differ like real ones: an empty site, a quiet blog, a busy shop, a paused one and more, in
   * turn. `visitorsPerDay` and `priceScale` then don't apply.
   */
  mix?: boolean
}

export interface TestDataResult {
  sites: { id: string; name: string }[]
  counts: { visitors: number; sessions: number; events: number; payments: number }
  /** How long writing took, in ms. */
  durationMs: number
}

/** The running version, and the newest release on npm when it could be looked up. */
export interface VersionInfo {
  current: string
  latest: string | null
}

/** Crawler traffic reported by a site's backend, one row per 15-minute slot; see `bot_counts`. */
export interface BotRequest {
  /** Start of the 15-minute slot, in milliseconds. */
  ts: number
  crawler: string
  category: BotCategory
  path: string
  /** Requests from this crawler for this page in the slot. */
  requests: number
}

export interface BotStats {
  /** Requests in the range that match the filters. */
  total: number
  /** Requests per bucket, every bucket of the range present. */
  series: { ts: number; requests: number }[]
  categories: { key: BotCategory; requests: number }[]
  crawlers: { key: string; category: BotCategory; requests: number }[]
  pages: { key: string; requests: number }[]
  /** Newest first. */
  recent: BotRequest[]
  /** Whether the site has ever had a bot request, so the dashboard can show setup help instead of empty charts. */
  hasData: boolean
}

/** Filters of a bot query. Several values for one field match any of them; a page ending in `*` is a prefix. */
export interface BotFilters {
  crawler?: string[]
  category?: BotCategory[]
  page?: string[]
}

export type SummaryFrequency = 'off' | 'daily' | 'weekly'

/** What the owner chose in Settings → Email. */
export interface EmailSettings {
  /** Recipient; empty uses the server's `email.to`. */
  to: string
  /** Email after each new payment. */
  payments: boolean
  summary: SummaryFrequency
  /** Hour of the day (0-23) in `timezone` after which the summary is sent. */
  hour: number
  /** Email when a site that had traffic goes 24 hours without events. */
  down: boolean
  /** IANA time zone the summary hour and period are read in. */
  timezone: string
  /** Email when an API key is created, rolled, disabled or deleted. */
  apiKeyAlerts: boolean
}

/** `GET /email`: the saved settings and whether the server has a sender to use them. */
export interface EmailState {
  configured: boolean
  /** The server's default recipient, used while `settings.to` is empty. */
  to: string | null
  settings: EmailSettings
}

/** The dashboard views a share link can be limited to. An empty list means every shareable view. */
export const SHARE_VIEWS = [
  'overview',
  'sources',
  'pages',
  'events',
  'sessions',
  'bots',
  'funnels',
  'realtime',
] as const
export type ShareView = (typeof SHARE_VIEWS)[number]

/** What an API key may do: `read` is GET on stats and lists, `write` adds changes to a site's own data. */
export const API_KEY_SCOPES = ['read', 'write'] as const
export type ApiKeyScope = (typeof API_KEY_SCOPES)[number]

/** An API key as listed. The secret is shown once, when the key is created or rolled, and is never stored. */
export interface ApiKey {
  id: string
  label: string
  /** The start of the secret, to tell keys apart in a list. */
  prefix: string
  scope: ApiKeyScope
  /** Sites the key may use; empty means every site. */
  siteIds: string[]
  createdAt: number
  expiresAt: number | null
  lastUsedAt: number | null
  disabledAt: number | null
  /** While a rolled key's old secret still works, when it stops. */
  previousUntil: number | null
  /** Addresses and ranges the key may be used from, canonical form; empty means any address. */
  ipAllowlist: string[]
  state: 'active' | 'disabled' | 'expired'
}

export const API_KEY_EVENT_TYPES = [
  'created',
  'rolled',
  'disabled',
  'enabled',
  'deleted',
  'denied',
  'denied_ip',
  'allowlist_changed',
] as const
export type ApiKeyEventType = (typeof API_KEY_EVENT_TYPES)[number]

/** One line of the API key audit log. */
export interface ApiKeyEvent {
  id: string
  at: number
  keyId: string
  label: string
  type: ApiKeyEventType
  detail: string
}

/** A read-only link to one site's dashboard. The token itself is shown once, when the link is created. */
export interface ShareLink {
  id: string
  siteId: string
  label: string
  views: ShareView[]
  /** Everything read through the link is limited to the visits this filter matches. */
  filter?: Filters
  createdAt: number
  /** Unix ms after which the link stops working; null for no expiry. */
  expiresAt: number | null
  revokedAt: number | null
}

/** One person of a site: by visitor id, or by the email `identify` or a payment gave. */
export type VisitorSelector = { visitor: string } | { email: string }

/** Rows removed by erasing one person; `payments` counts payments that lost their personal fields. */
export interface EraseResult {
  events: number
  sessions: number
  visitors: number
  payments: number
  claims: number
}

/** Everything held about one person of a site, as returned for a subject-access request. */
export interface VisitorExport {
  version: 1
  exportedAt: number
  siteId: string
  subject: VisitorSelector
  visitors: Record<string, unknown>[]
  sessions: Record<string, unknown>[]
  events: Record<string, unknown>[]
  payments: Record<string, unknown>[]
}
