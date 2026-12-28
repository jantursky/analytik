import { parseRange } from '../shared/cidr'
import { sha256Hex } from '../shared/crypto'
import { randomId } from '../shared/ids'
import { isValidTimeZone } from '../shared/time'
import {
  DEFAULT_GROUPS,
  type DefaultsGroup,
  type ChannelRule,
  type AlertRule,
  type GoalTarget,
  type PageGoal,
  type PathRule,
  type PaymentProvider,
  type PrivacyMode,
  type Site,
  type SiteDefaults,
  type TargetPeriod,
} from '../shared/types'
import { cleanDomain } from '../shared/url'
import { parseAlertRules } from './alert-rules'
import { AnalytikError, type Context } from './context'
import { parseChannelRules } from './channel-rules'
import { parsePageGoals } from './page-goals'
import { parsePathRules } from './path-rules'

export const PROVIDERS: readonly PaymentProvider[] = [
  'stripe',
  'dodo',
  'lemonsqueezy',
  'paddle',
  'polar',
  'razorpay',
  'creem',
  'gumroad',
]
const MODES: readonly PrivacyMode[] = ['strict', 'enriched', 'persistent']
export const TARGET_PERIODS: readonly TargetPeriod[] = ['week', 'month', 'quarter']
export const MAX_TARGETS = 20

/** A site as stored, including what never leaves the server. */
export interface SiteRecord extends Site {
  apiKeyHash: string
  webhookSecrets: Partial<Record<PaymentProvider, string>>
  shareToken: string | null
}

interface SiteRow {
  id: string
  name: string
  domain: string
  timezone: string
  currency: string
  privacy_mode: PrivacyMode
  api_key_hash: string
  webhook_secrets: string
  retention_days: number | null
  allow_localhost: number
  paused: number
  ignored_ips: string
  blocked_countries: string
  ignore_admins: number
  path_rules: string
  channel_rules: string
  page_goals: string
  targets: string
  alert_rules: string
  vitals_sample: number
  share_token: string | null
  color: string | null
  name_synced: number
  icon_hash: string | null
  domain_rating: number | null
  domain_rating_at: number | null
  domain_rating_previous: number | null
  domain_rating_changed_at: number | null
  created_at: number
}

function parseJson<T>(text: string, fallback: T): T {
  try {
    return JSON.parse(text) as T
  } catch {
    return fallback
  }
}

function toRecord(row: SiteRow): SiteRecord {
  return {
    id: row.id,
    name: row.name,
    domain: row.domain,
    timezone: row.timezone,
    currency: row.currency,
    privacyMode: row.privacy_mode,
    retentionDays: row.retention_days,
    allowLocalhost: Boolean(row.allow_localhost),
    paused: Boolean(row.paused),
    ignoreAdmins: Boolean(row.ignore_admins),
    ignoredIps: parseJson<string[]>(row.ignored_ips, []),
    blockedCountries: parseJson<string[]>(row.blocked_countries, []),
    pathRules: parseJson<PathRule[]>(row.path_rules, []),
    channelRules: parseJson<ChannelRule[]>(row.channel_rules, []),
    pageGoals: parseJson<PageGoal[]>(row.page_goals, []),
    targets: parseJson<GoalTarget[]>(row.targets, []),
    alertRules: parseJson<AlertRule[]>(row.alert_rules, []),
    vitalsSample: row.vitals_sample,
    createdAt: row.created_at,
    apiKeyHash: row.api_key_hash,
    webhookSecrets: parseJson(row.webhook_secrets, {}),
    shareToken: row.share_token,
    color: row.color,
    nameSynced: Boolean(row.name_synced),
    iconHash: row.icon_hash,
    domainRating: row.domain_rating,
    domainRatingAt: row.domain_rating_at,
    domainRatingPrevious: row.domain_rating_previous,
    domainRatingChangedAt: row.domain_rating_changed_at,
  }
}

/** What the admin API returns: secrets replaced by "configured" flags. */
export function publicSite(record: SiteRecord): Site {
  const { apiKeyHash: _hash, webhookSecrets, ...site } = record
  return {
    ...site,
    webhooks: {
      stripe: !!webhookSecrets.stripe,
      dodo: !!webhookSecrets.dodo,
      lemonsqueezy: !!webhookSecrets.lemonsqueezy,
      paddle: !!webhookSecrets.paddle,
      polar: !!webhookSecrets.polar,
      razorpay: !!webhookSecrets.razorpay,
      creem: !!webhookSecrets.creem,
      gumroad: !!webhookSecrets.gumroad,
    },
  }
}

export async function getSite(ctx: Pick<Context, 'storage'>, id: string): Promise<SiteRecord | null> {
  const [row] = await ctx.storage.query<SiteRow>('SELECT * FROM sites WHERE id = ?', [id])
  return row ? toRecord(row) : null
}

export async function requireSite(ctx: Pick<Context, 'storage'>, id: string): Promise<SiteRecord> {
  const site = await getSite(ctx, id)
  if (!site) throw new AnalytikError('site not found', 404, 'invalid_site')
  return site
}

export async function listSites(ctx: Context): Promise<SiteRecord[]> {
  return (await ctx.storage.query<SiteRow>('SELECT * FROM sites ORDER BY created_at, name, id')).map(toRecord)
}

export const hashApiKey = (key: string): Promise<string> => sha256Hex(key)

export async function siteByApiKey(ctx: Context, key: string | undefined): Promise<SiteRecord | null> {
  if (!key) return null
  const [row] = await ctx.storage.query<SiteRow>('SELECT * FROM sites WHERE api_key_hash = ?', [await hashApiKey(key)])
  return row ? toRecord(row) : null
}

/** Fields an admin can set; `undefined` leaves a field unchanged. */
export interface SiteInput {
  name?: string
  domain?: string
  timezone?: string
  currency?: string
  privacyMode?: PrivacyMode
  retentionDays?: number | null
  allowLocalhost?: boolean
  /** Drop tracker events and server goals until set back to false; payments are still recorded. */
  paused?: boolean
  ignoredIps?: string[]
  blockedCountries?: string[]
  /** Drop events from browsers holding an admin session (needs dashboard and tracker on one origin). */
  ignoreAdmins?: boolean
  /** Exclude and rewrite rules for page paths, at most 50; replaces the list. */
  pathRules?: PathRule[]
  channelRules?: ChannelRule[]
  /** Targets for goals, at most 20; replaces the list. */
  /** Goals that are a visit to a page, at most 20; replaces the list. */
  pageGoals?: PageGoal[]
  targets?: GoalTarget[]
  /** Spike and drop alerts, at most 10; replaces the list. */
  alertRules?: AlertRule[]
  /** Percent of page views, 0 to 100, that measure Core Web Vitals; 0 is off. */
  vitalsSample?: number
  /** Set or (with null) remove a provider's webhook secret. */
  webhookSecrets?: Partial<Record<PaymentProvider, string | null>>
  /** true creates a new share token, null turns sharing off. */
  shareToken?: true | null
}

type Columns = Record<string, unknown>

function validate(input: Record<string, unknown>, current: SiteRecord | null): Columns {
  const columns: Columns = {}
  const fail = (message: string): never => {
    throw new AnalytikError(message)
  }
  if (input.domain !== undefined) {
    const domain = typeof input.domain === 'string' ? cleanDomain(input.domain) : null
    columns.domain = domain ?? fail('domain must look like example.com')
  }
  if (input.name !== undefined) {
    if (typeof input.name !== 'string' || !input.name.trim()) fail('name must be a non-empty string')
    columns.name = (input.name as string).trim().slice(0, 100)
    // A name typed by hand is no longer the one the site's page gave.
    columns.name_synced = false
  }
  if (input.timezone !== undefined) {
    if (typeof input.timezone !== 'string' || !isValidTimeZone(input.timezone)) fail('timezone must be an IANA name')
    columns.timezone = input.timezone
  }
  if (input.currency !== undefined) {
    if (typeof input.currency !== 'string' || !/^[a-z]{3}$/i.test(input.currency)) fail('currency must be ISO 4217')
    columns.currency = (input.currency as string).toUpperCase()
  }
  if (input.privacyMode !== undefined) {
    if (!MODES.includes(input.privacyMode as PrivacyMode)) fail(`privacyMode must be one of ${MODES.join(', ')}`)
    columns.privacy_mode = input.privacyMode
  }
  if (input.retentionDays !== undefined) {
    const days = input.retentionDays
    if (days !== null && (!Number.isInteger(days) || (days as number) < 1 || (days as number) > 36500)) {
      fail('retentionDays must be a whole number of days or null')
    }
    columns.retention_days = days
  }
  if (input.allowLocalhost !== undefined) {
    if (typeof input.allowLocalhost !== 'boolean') fail('allowLocalhost must be a boolean')
    columns.allow_localhost = input.allowLocalhost
  }
  if (input.paused !== undefined) {
    if (typeof input.paused !== 'boolean') fail('paused must be a boolean')
    columns.paused = input.paused
  }
  if (input.ignoredIps !== undefined) {
    const ips = input.ignoredIps
    if (!Array.isArray(ips) || ips.length > 100 || !ips.every((ip) => typeof ip === 'string' && parseRange(ip))) {
      fail(
        'ignoredIps must be a list of up to 100 IP addresses or ranges such as 203.0.113.0/24 (at least /8 for IPv4, /32 for IPv6)',
      )
    }
    columns.ignored_ips = JSON.stringify((ips as string[]).map((ip) => ip.trim()))
  }
  if (input.blockedCountries !== undefined) {
    const codes = input.blockedCountries
    if (
      !Array.isArray(codes) ||
      codes.length > 250 ||
      !codes.every((code) => typeof code === 'string' && /^[a-z]{2}$/i.test(code.trim()))
    ) {
      fail('blockedCountries must be a list of two-letter country codes such as ["SK", "CZ"]')
    }
    columns.blocked_countries = JSON.stringify([
      ...new Set((codes as string[]).map((code) => code.trim().toUpperCase())),
    ])
  }
  if (input.ignoreAdmins !== undefined) {
    if (typeof input.ignoreAdmins !== 'boolean') fail('ignoreAdmins must be a boolean')
    columns.ignore_admins = input.ignoreAdmins
  }
  if (input.pathRules !== undefined) columns.path_rules = JSON.stringify(parsePathRules(input.pathRules))
  if (input.channelRules !== undefined) columns.channel_rules = JSON.stringify(parseChannelRules(input.channelRules))
  if (input.pageGoals !== undefined) columns.page_goals = JSON.stringify(parsePageGoals(input.pageGoals))
  if (input.targets !== undefined) {
    const list = input.targets
    if (!Array.isArray(list) || list.length > MAX_TARGETS)
      fail(`targets must be a list of up to ${MAX_TARGETS} targets`)
    const seen = new Set<string>()
    const targets = (list as unknown[]).map((item): GoalTarget => {
      const { goal, target, period } = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>
      if (typeof goal !== 'string' || !goal.trim() || goal.trim().length > 100) {
        fail('a target needs a goal name of up to 100 characters')
      }
      if (typeof target !== 'number' || !Number.isInteger(target) || target < 1 || target > 1_000_000_000) {
        fail('a target must be a whole number from 1 to 1,000,000,000')
      }
      if (!TARGET_PERIODS.includes(period as TargetPeriod)) fail(`period must be one of ${TARGET_PERIODS.join(', ')}`)
      const name = (goal as string).trim()
      if (seen.has(`${name}\n${period as string}`)) fail(`${name} already has a ${period as string} target`)
      seen.add(`${name}\n${period as string}`)
      return { goal: name, target: target as number, period: period as TargetPeriod }
    })
    columns.targets = JSON.stringify(targets)
  }
  if (input.alertRules !== undefined) columns.alert_rules = JSON.stringify(parseAlertRules(input.alertRules))
  if (input.vitalsSample !== undefined) {
    const sample = input.vitalsSample
    if (typeof sample !== 'number' || !Number.isInteger(sample) || sample < 0 || sample > 100) {
      fail('vitalsSample must be a whole number of percent from 0 to 100')
    }
    columns.vitals_sample = sample
  }
  if (input.webhookSecrets !== undefined) {
    const secrets = input.webhookSecrets
    if (!secrets || typeof secrets !== 'object' || Array.isArray(secrets)) fail('webhookSecrets must be an object')
    const next: Record<string, string | null> = { ...current?.webhookSecrets }
    for (const [provider, secret] of Object.entries(secrets as Record<string, unknown>)) {
      if (!PROVIDERS.includes(provider as PaymentProvider)) fail(`unknown provider ${provider}`)
      if (secret !== null && (typeof secret !== 'string' || secret.length === 0 || secret.length > 500)) {
        fail(`webhook secret for ${provider} must be a string or null`)
      }
      next[provider] = secret as string | null
    }
    columns.webhook_secrets = JSON.stringify(Object.fromEntries(Object.entries(next).filter(([, secret]) => secret)))
  }
  return columns
}

const DEFAULTS_KEY = 'site-defaults'
const DEFAULT_FIELDS: (keyof SiteDefaults)[] = Object.values(DEFAULT_GROUPS).flat()

/** What a site starts with before anything is set: the built-in values, the privacy mode from the server options. */
function builtInDefaults(ctx: Context): SiteDefaults {
  return {
    timezone: 'UTC',
    currency: 'USD',
    allowLocalhost: false,
    privacyMode: ctx.defaultMode,
    retentionDays: null,
    ignoredIps: [],
    ignoreAdmins: false,
    vitalsSample: 0,
    targets: [],
  }
}

/** The defaults new sites start with: what was saved over the built-in values. */
export async function getSiteDefaults(ctx: Context): Promise<SiteDefaults> {
  const [row] = await ctx.storage.query<{ value: string }>('SELECT value FROM preferences WHERE key = ?', [
    DEFAULTS_KEY,
  ])
  const saved = parseJson<Record<string, unknown>>(row?.value ?? '{}', {})
  const defaults = builtInDefaults(ctx) as Record<string, unknown>
  for (const field of DEFAULT_FIELDS) if (saved[field] !== undefined) defaults[field] = saved[field]
  return defaults as unknown as SiteDefaults
}

/** Checks and stores the fields sent; the others keep their value. Same rules as for a site. */
export async function saveSiteDefaults(ctx: Context, input: Record<string, unknown>): Promise<SiteDefaults> {
  const next: Record<string, unknown> = { ...(await getSiteDefaults(ctx)) }
  for (const field of DEFAULT_FIELDS) if (input[field] !== undefined) next[field] = input[field]
  validate(next, null)
  await ctx.storage.run(
    `INSERT INTO preferences (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [DEFAULTS_KEY, JSON.stringify(next), ctx.now()],
  )
  return next as unknown as SiteDefaults
}

/** Copies the defaults of the chosen groups onto every site. Returns how many sites there are. */
export async function applySiteDefaults(ctx: Context, groups: unknown): Promise<number> {
  const chosen = Array.isArray(groups) ? groups : []
  if (chosen.length === 0 || !chosen.every((g): g is DefaultsGroup => typeof g === 'string' && g in DEFAULT_GROUPS)) {
    throw new AnalytikError(`groups must be a list of ${Object.keys(DEFAULT_GROUPS).join(', ')}`)
  }
  const defaults = (await getSiteDefaults(ctx)) as unknown as Record<string, unknown>
  const patch = Object.fromEntries(
    chosen.flatMap((group) => DEFAULT_GROUPS[group]).map((field) => [field, defaults[field]]),
  )
  const sites = await listSites(ctx)
  for (const site of sites) await updateSite(ctx, site.id, patch)
  return sites.length
}

export async function createSite(
  ctx: Context,
  input: Record<string, unknown>,
): Promise<{ site: SiteRecord; apiKey: string }> {
  if (input.domain === undefined) throw new AnalytikError('domain is required')
  const columns = validate(input, null)
  const inherited = validate({ ...(await getSiteDefaults(ctx)) }, null)
  const apiKey = `ak_${randomId(32, ctx.random)}`
  const row = {
    id: randomId(12, ctx.random),
    name: columns.domain,
    timezone: 'UTC',
    currency: 'USD',
    privacy_mode: ctx.defaultMode,
    webhook_secrets: '{}',
    retention_days: null,
    allow_localhost: false,
    paused: false,
    ignored_ips: '[]',
    blocked_countries: '[]',
    ignore_admins: false,
    page_goals: '[]',
    targets: '[]',
    alert_rules: '[]',
    ...inherited,
    ...columns,
    api_key_hash: await hashApiKey(apiKey),
    share_token: input.shareToken === true ? randomId(24, ctx.random) : null,
    created_at: ctx.now(),
  }
  const keys = Object.keys(row)
  await ctx.storage.run(
    `INSERT INTO sites (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`,
    Object.values(row),
  )
  return { site: await requireSite(ctx, row.id), apiKey }
}

export async function updateSite(ctx: Context, id: string, input: Record<string, unknown>): Promise<SiteRecord> {
  const current = await requireSite(ctx, id)
  const columns = validate(input, current)
  if (input.shareToken !== undefined) columns.share_token = input.shareToken === true ? randomId(24, ctx.random) : null
  const keys = Object.keys(columns)
  if (keys.length > 0) {
    await ctx.storage.run(`UPDATE sites SET ${keys.map((key) => `${key} = ?`).join(', ')} WHERE id = ?`, [
      ...Object.values(columns),
      id,
    ])
  }
  return requireSite(ctx, id)
}

export async function rotateApiKey(ctx: Context, id: string): Promise<string> {
  await requireSite(ctx, id)
  const apiKey = `ak_${randomId(32, ctx.random)}`
  await ctx.storage.run('UPDATE sites SET api_key_hash = ? WHERE id = ?', [await hashApiKey(apiKey), id])
  return apiKey
}

export async function deleteSite(ctx: Context, id: string): Promise<void> {
  await requireSite(ctx, id)
  await ctx.storage.batch(
    [
      'events',
      'sessions',
      'visitors',
      'payments',
      'payment_claims',
      'subscription_starts',
      'funnels',
      'bot_counts',
      'share_links',
      'annotations',
      'vitals',
      'site_icons',
      'outbound_webhooks',
      'event_keys',
      'search_console',
    ]
      .map((table) => ({ sql: `DELETE FROM ${table} WHERE site_id = ?`, params: [id] }))
      .concat({ sql: 'DELETE FROM sites WHERE id = ?', params: [id] }),
  )
}
