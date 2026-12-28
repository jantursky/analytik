import { cryptoRandom, type RandomBytes } from '../shared/ids'
import type { PrivacyMode } from '../shared/types'
import type { Storage } from '../storage/types'
import { clientIpFrom, visitorGeo } from './request'
import type { EmailOptions } from './email/types'
import { type AhrefsConfig, ahrefsConfig } from './ahrefs-config'
import { type SearchConsoleConfig, searchConsoleConfig } from './search-console-config'
import { createIngestLimiter, type IngestLimiter } from './ingest-limit'
import { createStatsCache, type StatsCache } from './stats/cache'
import type { AdminAuth, AllowedOrigins, AnalytikHooks, CreateAnalytikOptions, Geo } from './types'

/** Everything the handlers share; built once per `createAnalytik()`. */
export interface Context {
  storage: Storage
  now: () => number
  random: RandomBytes
  admin: AdminAuth | undefined
  basePath: string
  defaultMode: PrivacyMode
  keepQuery: string[]
  respectDoNotTrack: boolean
  allowedOrigins: AllowedOrigins
  geo: (request: Request) => Geo | null | Promise<Geo | null>
  clientIp: (request: Request) => string | null
  debug: boolean
  /** Owner emails; undefined when no sender is configured. */
  email: EmailOptions | undefined
  /** Secret for `/v1/cron`; undefined when scheduled work is only run through `scheduled()`. */
  cronSecret: string | undefined
  /** How long one scheduled retention run may keep deleting, in milliseconds. */
  retentionBudgetMs: number
  updateCheck: boolean
  /** Month salts this instance has loaded, so the hot path doesn't query them on every event. */
  salts: Map<string, string>
  /** How long a strict-mode visitor keeps one id: the calendar month, or one day. */
  visitorWindow: 'month' | 'day'
  /** When retention was last enforced per site, so it runs at most hourly per instance. */
  retentionRuns: Map<string, number>
  /** When each site's icon was last fetched without anyone asking, so an unreachable site is not asked on every request. */
  syncAttempts: Map<string, number>
  /** When each site's Domain Rating was last asked for, by the daily refresh or by a check. */
  ratingAttempts: Map<string, number>
  /** In-memory counters for `/event`; per instance by design. */
  ingestLimit: IngestLimiter
  /** Functions of the embedding code; empty when none is given. */
  hooks: AnalytikHooks
  /** The fetch outbound webhooks use. */
  webhookFetch: typeof fetch
  /** Events per minute for one client of one site, and for one site; `false` turns a limit off. */
  rateLimit: { perClient: number | false; perSite: number | false; store: 'memory' | 'database' }
  /** The most page views and goals one session takes. */
  limits: { eventsPerSession: number }
  /** The Google OAuth client of the keyword report; undefined keeps the report off. */
  searchConsole: SearchConsoleConfig | undefined
  /** The Domain Rating settings, or undefined when no Ahrefs key is given. */
  ahrefs: AhrefsConfig | undefined
  /** Results of the aggregate stats reads, kept for `ttlMs`. */
  statsCache: StatsCache
  /** Requests per minute for one API key, and for its costly routes; `false` turns a limit off. */
  keyRateLimit: { perMinute: number | false; heavy: number | false; store: 'database' | 'memory' }
  /** Counters of API key requests when `keyRateLimit.store` is `memory`. */
  keyLimit: IngestLimiter
}

/** Fails at startup instead of serving a login anyone can pass, or session cookies anyone can forge. */
function checkAdmin(admin: AdminAuth | undefined): void {
  if (!admin || !('password' in admin) || !('secret' in admin)) return
  if (typeof admin.password !== 'string' || admin.password === '') {
    throw new Error('analytik: admin.password is empty. Set it (e.g. from ADMIN_PASSWORD).')
  }
  if (typeof admin.secret !== 'string' || admin.secret.length < 32) {
    throw new Error(
      'analytik: admin.secret must be at least 32 characters (e.g. SESSION_SECRET from `openssl rand -hex 32`).',
    )
  }
}

export function createContext(options: CreateAnalytikOptions): Context {
  checkAdmin(options.admin)
  const trustProxy = options.trustProxy ?? 'auto'
  return {
    storage: options.storage,
    now: options.now ?? Date.now,
    random: options.random ?? cryptoRandom,
    admin: options.admin,
    basePath: (options.basePath ?? '/api').replace(/\/+$/, ''),
    defaultMode: options.privacy?.mode ?? 'strict',
    keepQuery: (options.privacy?.keepQuery ?? []).map((key) => key.toLowerCase()),
    respectDoNotTrack: options.privacy?.respectDoNotTrack ?? true,
    allowedOrigins: options.allowedOrigins ?? 'site-domains',
    geo: options.geo ?? ((request) => visitorGeo(request, trustProxy)),
    clientIp: options.clientIp ?? ((request) => clientIpFrom(request, trustProxy)),
    debug: options.debug === true,
    email: options.email,
    cronSecret: options.cronSecret ?? options.email?.cronSecret,
    retentionBudgetMs: options.retentionBudgetMs ?? 20_000,
    updateCheck: options.updateCheck !== false,
    salts: new Map(),
    visitorWindow: options.privacy?.visitorWindow ?? 'month',
    retentionRuns: new Map(),
    syncAttempts: new Map(),
    ratingAttempts: new Map(),
    ingestLimit: createIngestLimiter(),
    hooks: options.hooks ?? {},
    webhookFetch: options.webhooks?.fetch ?? ((input, init) => fetch(input, init)),
    rateLimit: {
      perClient: options.rateLimit?.perClient ?? 300,
      perSite: options.rateLimit?.perSite ?? false,
      store: options.rateLimit?.store ?? 'memory',
    },
    limits: { eventsPerSession: options.limits?.eventsPerSession ?? 500 },
    searchConsole: searchConsoleConfig(options),
    ahrefs: ahrefsConfig(options),
    statsCache: createStatsCache(options.statsCache?.ttlMs ?? 10_000),
    keyRateLimit: {
      perMinute: options.keyRateLimit?.perMinute ?? 120,
      heavy: options.keyRateLimit?.heavy ?? 12,
      store: options.keyRateLimit?.store ?? 'database',
    },
    keyLimit: createIngestLimiter(),
  }
}

/**
 * Machine-readable error codes: `error` is for people and may change, `code` does not. A status without a more
 * specific code answers with its general one.
 */
export const ERROR_CODES = [
  'invalid_request',
  'invalid_filter',
  'invalid_body',
  'invalid_site',
  'unauthorized',
  'forbidden',
  'origin_not_allowed',
  'not_found',
  'conflict',
  'payload_too_large',
  'rate_limited',
  'bad_gateway',
  'internal_error',
] as const
export type ErrorCode = (typeof ERROR_CODES)[number]

const STATUS_CODES: Record<number, ErrorCode> = {
  400: 'invalid_request',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not_found',
  409: 'conflict',
  413: 'payload_too_large',
  429: 'rate_limited',
  502: 'bad_gateway',
}

/** The code for a status, when no more specific one was given. */
export const errorCode = (status: number): ErrorCode => STATUS_CODES[status] ?? 'internal_error'

/** An error with an HTTP status; the routes turn it into `{ error, code }` JSON. */
export class AnalytikError extends Error {
  readonly code: ErrorCode
  constructor(
    message: string,
    readonly status: 400 | 401 | 403 | 404 | 409 | 413 | 429 | 502 = 400,
    code?: ErrorCode,
  ) {
    super(message)
    this.name = 'AnalytikError'
    this.code = code ?? errorCode(status)
  }
}
