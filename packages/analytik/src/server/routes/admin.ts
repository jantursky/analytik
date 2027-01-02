import { SHARE_VIEWS } from '../../shared/types'
import type { Context as HonoContext, Hono, MiddlewareHandler } from 'hono'

import { timingSafeEqual } from '../../shared/crypto'
import { DAY, HOUR, clampInterval, isValidTimeZone, parseDate } from '../../shared/time'
import type { Comparison, EventType, Interval } from '../../shared/types'
import { confirmDeletion, confirmPassword, login, logout, me, requireAdmin } from '../auth'
import { isImportSource } from '../../shared/import/types'
import { AnalytikError, type Context } from '../context'
import { deleteTestSites, generateTestData } from '../debug'
import { sendTest } from '../email/notify'
import { getEmailSettings, saveEmailSettings } from '../email/settings'
import { createAnnotation, deleteAnnotation, updateAnnotation } from '../annotations'
import { applySync, previewSync, siteIcon } from '../site-sync'
import { checkDomainRating, domainRatingStatus, refreshDueRatings } from '../domain-rating'
import type { ApiKey, ShareLink } from '../../shared/types'
import { alertKeyEvent } from '../email/notify'
import {
  createApiKey,
  deleteApiKey,
  listApiKeys,
  listKeyEvents,
  looksLikeKey,
  rollApiKey,
  setApiKeyAllowlist,
  setApiKeyDisabled,
} from '../api-keys'
import type { KeyRate } from '../key-access'
import {
  createShareLink,
  findShareLink,
  linkAllows,
  listShareLinks,
  revokeShareLink,
  SHARED_ROUTES,
  lockedValues,
} from '../share'
import { importVisits } from '../import/core'
import { listImports, removeImport } from '../import/manage'
import { IMPORT_BODY_LIMIT, parseImportBody } from '../import/validate'
import { openApiDocument } from '../openapi'
import { versionInfo } from '../version'
import { rematchPayments } from '../payments'
import { getPreferences, savePreferences } from '../preferences'
import { readText } from '../request'
import {
  type SiteRecord,
  applySiteDefaults,
  createSite,
  deleteSite,
  getSite,
  getSiteDefaults,
  listSites,
  publicSite,
  requireSite,
  rotateApiKey,
  saveSiteDefaults,
  updateSite,
} from '../sites'
import { events, payments, realtime, sessionDetail, sessions } from '../stats/activity'
import { botFilters, botStats } from '../stats/bots'
import { PROP_PREFIX, isFilterKey } from '../../shared/dimensions'
import type { Dialect } from '../../storage/types'
import { breakdown, breakdownTotal } from '../stats/breakdown'
import { cachedRead } from '../stats/cache'
import { mcpRoute } from '../mcp'
import { properties } from '../stats/properties'
import { createWebhook, deleteWebhook, listWebhooks, testWebhook, updateWebhook } from '../webhooks'
import { EXPORT_TABLES, exportCsvStream, exportJson, exportNdjson } from '../stats/export'
import { createFunnel, deleteFunnel, funnelResult, getFunnel, listFunnels, updateFunnel } from '../stats/funnels'
import { overview, siteSummaries, timeseries } from '../stats/overview'
import { rollup } from '../stats/rollup'
import { searchConsoleRoutes } from './search-console'
import { eraseVisitor, exportVisitor } from '../stats/erase'
import { purgeChunked } from '../stats/purge'
import { targetProgress } from '../stats/targets'
import { journeys } from '../stats/journeys'
import { heatmap } from '../stats/heatmap'
import { retention } from '../stats/retention'
import { vitalsResult } from '../stats/vitals'
import {
  COMPARISONS,
  DIMENSIONS,
  type FilterValues,
  type StatsQuery,
  defaultRange,
  isDimension,
  pageLimit,
  parseFilterValue,
} from '../stats/query'
import type { ExportTable, PageOptions, VisitorSelector } from '../types'

const BODY_LIMIT = 64 * 1024
const INTERVALS: readonly Interval[] = ['hour', 'day', 'week', 'month']
const EVENT_TYPES: readonly EventType[] = ['pageview', 'goal', 'outbound', 'identify', 'revenue']

/**
 * Stats a share link may read: aggregates and the session list. Payments and session details carry
 * names and emails, so they stay admin-only, like settings, export and writes.
 */
const SHAREABLE = new RegExp(
  `^/sites/[^/]+/(${Object.keys(SHARED_ROUTES)
    .map((name) => (name === 'funnels' ? 'funnels(/[^/]+)?' : name))
    .join('|')})$`,
)

export interface AdminEnv {
  Variables: { site: SiteRecord; share: ShareLink | null; apiKey: ApiKey | null; keyRate: KeyRate | null }
}

/** The sites an API key may see; every site for an admin or a key without a site list. */
const visibleSites = (c: HonoContext<AdminEnv>, sites: SiteRecord[]): SiteRecord[] => {
  const ids = c.get('apiKey')?.siteIds ?? []
  return ids.length === 0 ? sites : sites.filter((site) => ids.includes(site.id))
}

async function body(c: HonoContext, limit = BODY_LIMIT): Promise<Record<string, unknown>> {
  const text = await readText(c.req.raw, limit)
  if (text === null) throw new AnalytikError('payload too large', 413)
  try {
    const value = JSON.parse(text || '{}') as unknown
    if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>
  } catch {
    // Reported below.
  }
  throw new AnalytikError('body must be a JSON object')
}

/** `from`, `to`, `interval`, `tz` and dimension filters from the query string. */
export function statsQuery(url: URL, site: SiteRecord, now: number, dialect: Dialect): StatsQuery {
  const params = url.searchParams
  const tz = params.get('tz') ?? site.timezone
  if (!isValidTimeZone(tz)) throw new AnalytikError('tz must be an IANA time zone')
  const range = defaultRange(now, tz)
  const fromParam = params.get('from')
  const toParam = params.get('to')
  const from = fromParam ? parseDate(fromParam, tz) : range.from
  const to = toParam ? parseDate(toParam, tz, true) : range.to
  if (from === null || to === null) throw new AnalytikError('from and to must be ISO 8601 dates')
  if (from >= to) throw new AnalytikError('from must be before to')
  const interval = params.get('interval') as Interval | null
  const filters: FilterValues = {}
  for (const dimension of DIMENSIONS) {
    const values = params.getAll(dimension).flatMap((value) => parseFilterValue(value.slice(0, 500)))
    if (values.length > 0) filters[dimension] = values
  }
  for (const key of new Set(params.keys())) {
    if (key.startsWith(PROP_PREFIX) && isFilterKey(key)) {
      filters[key] = params.getAll(key).flatMap((value) => parseFilterValue(value.slice(0, 500)))
    }
  }
  const compare = params.get('compare')
  return {
    from,
    to,
    interval: clampInterval(from, to, interval && INTERVALS.includes(interval) ? interval : undefined),
    tz,
    filters,
    dialect,
    ...(site.channelRules.length > 0 && { channelRules: site.channelRules }),
    ...(site.pageGoals.length > 0 && { pageGoals: site.pageGoals }),
    ...(compare && COMPARISONS.includes(compare as Comparison) && { compare: compare as Comparison }),
  }
}

const limitParam = (c: HonoContext, fallback = 50) => pageLimit(Number(c.req.query('limit') ?? fallback))

/** Paging, order and search of a list route: `cursor` or `offset`, `limit`, `sort`, `order`, `search`. */
function pageParams(c: HonoContext): PageOptions {
  const order = c.req.query('order')
  if (order !== undefined && order !== 'asc' && order !== 'desc') throw new AnalytikError('order must be asc or desc')
  const offset = c.req.query('offset')
  if (offset !== undefined && !/^\d+$/.test(offset)) throw new AnalytikError('offset must be a whole number')
  return {
    cursor: c.req.query('cursor'),
    limit: limitParam(c),
    offset: offset === undefined ? undefined : Number(offset),
    sort: c.req.query('sort'),
    order,
    search: c.req.query('search'),
    visitor: c.req.query('visitor'),
  }
}

/** How long a CDN may keep a response served through a share link, so a popular link does not hit the database each time. */
const SHARE_CACHE_SECONDS = 60
const PRIVATE_CACHE_SECONDS = 60
const JOURNEYS_CACHE_SECONDS = 300
const SHARE_CACHE_LIVE_SECONDS = 10

/**
 * Admin, or a GET carrying a share token (`?share=`, `x-analytik-share` or `Authorization: Bearer`) on a read-only stats
 * route. A link made in Settings is checked by its hash,
 * against its site, its views, its expiry and revocation; the older site-wide `shareToken` still opens every shareable
 * route. Only responses to a link's token in the address are cached publicly: the address is the cache key, so the key
 * holds the token and one link's response never answers another request. A token in a header is never cached publicly.
 */
function siteAccess(ctx: Context): MiddlewareHandler<AdminEnv> {
  const admin = requireAdmin(ctx)
  return async (c, next) => {
    const id = c.req.param('id') ?? ''
    const fromAddress = c.req.query('share')
    // An admin session token is never looked up as a link; any other Bearer value may be a link's token.
    const bearer = /^Bearer\s+(\S+)$/i.exec(c.req.header('authorization') ?? '')?.[1]
    const share =
      fromAddress ??
      c.req.header('x-analytik-share') ??
      (bearer && !bearer.startsWith('admin.') && !looksLikeKey(bearer) ? bearer : undefined)
    const route = c.req.path.slice(ctx.basePath.length)
    if (share && c.req.method === 'GET' && SHAREABLE.test(route)) {
      const site = await getSite(ctx, id)
      if (site) {
        const link = await findShareLink(ctx, id, share)
        const name = route.split('/')[3] ?? ''
        if (link && linkAllows(link.views, name)) {
          if (link.filter && SHARED_ROUTES[name as keyof typeof SHARED_ROUTES] !== 'applies') {
            throw new AnalytikError('this link is limited to a filter that this report cannot apply', 403)
          }
          c.set('site', site)
          c.set('share', link)
          await next()
          if (fromAddress && c.res.status === 200) {
            const seconds = name === 'realtime' ? SHARE_CACHE_LIVE_SECONDS : SHARE_CACHE_SECONDS
            c.res.headers.set('cache-control', `public, s-maxage=${seconds}`)
          }
          return
        }
        if (!link && site.shareToken && timingSafeEqual(share, site.shareToken)) {
          c.set('site', site)
          c.set('share', null)
          return next()
        }
      }
    }
    return admin(c, async () => {
      c.set('site', await requireSite(ctx, id))
      await next()
    })
  }
}

/** Login, dashboard preferences, debug data, sites, stats, funnels, payments, export and retention. */
export function adminRoutes(
  app: Hono<AdminEnv>,
  ctx: Context,
  dispatch: (request: Request) => Response | Promise<Response>,
): void {
  app.post('/auth/login', async (c) => login(ctx, c, (await body(c)).password))
  app.post('/auth/logout', (c) => logout(ctx, c))
  app.get('/auth/me', (c) => me(ctx, c))

  app.use('/preferences', requireAdmin(ctx))
  app.get('/preferences', async (c) => c.json(await getPreferences(ctx)))
  app.put('/preferences', async (c) => c.json(await savePreferences(ctx, await body(c))))

  // Owner emails: whether a sender is configured, the settings chosen here and a test send.
  app.use('/email', requireAdmin(ctx))
  app.use('/email/*', requireAdmin(ctx))
  app.get('/email', async (c) =>
    c.json({ configured: ctx.email !== undefined, to: ctx.email?.to ?? null, settings: await getEmailSettings(ctx) }),
  )
  app.put('/email', async (c) => c.json(await saveEmailSettings(ctx, await body(c))))
  app.post('/email/test', async (c) => {
    if (!ctx.email) throw new AnalytikError('no email sender is configured; pass email to createAnalytik()')
    const input = await body(c)
    const to = typeof input.to === 'string' && input.to ? input.to : (await getEmailSettings(ctx)).to || ctx.email.to
    if (!to || !/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(to)) throw new AnalytikError('enter a recipient address')
    try {
      await sendTest(ctx, to)
    } catch (error) {
      throw new AnalytikError(error instanceof Error ? error.message : 'the email sender failed', 502)
    }
    return c.json({ ok: true, to })
  })

  // Who is calling: the key's scope, sites, expiry and what is left of its limit, never its secret.
  app.use('/whoami', requireAdmin(ctx))
  app.get('/whoami', (c) => {
    const key = c.get('apiKey')
    if (!key) return c.json({ kind: 'admin' })
    const { id, label, prefix, scope, siteIds, expiresAt } = key
    return c.json({ kind: 'key', id, label, prefix, scope, siteIds, expiresAt, rateLimit: c.get('keyRate') })
  })

  // Read-only MCP over JSON-RPC. Only a key may call it; its tools go through the read routes with the same key.
  app.use('/mcp', requireAdmin(ctx))
  app.post('/mcp', mcpRoute(ctx, dispatch))

  // The document of what a key can call. Any valid key or the admin reads it; it holds no site data.
  app.use('/openapi.json', requireAdmin(ctx))
  app.get('/openapi.json', (c) => {
    if (c.get('apiKey')) c.header('cache-control', 'no-store')
    return c.json(openApiDocument())
  })

  // API keys. Admin only, and never through a key. Creating, rolling, enabling and deleting ask for the admin password;
  // disabling does not, so a leaked key can be stopped at once.
  app.use('/api-keys', requireAdmin(ctx))
  app.use('/api-keys/*', requireAdmin(ctx))
  app.get('/api-keys', async (c) => c.json(await listApiKeys(ctx)))
  app.get('/api-keys/events', async (c) => c.json(await listKeyEvents(ctx)))
  app.post('/api-keys', async (c) => {
    const input = await body(c)
    await confirmPassword(ctx, c, input.password)
    const created = await createApiKey(ctx, input)
    await alertKeyEvent(ctx, 'created', created.key)
    return c.json(created, 201)
  })
  // Who may use a key: the allow list. Asks for the password, also to clear it, since that widens access.
  app.patch('/api-keys/:id', async (c) => {
    const input = await body(c)
    await confirmPassword(ctx, c, input.password)
    const key = await setApiKeyAllowlist(ctx, c.req.param('id'), input.ipAllowlist)
    await alertKeyEvent(ctx, 'allowlist_changed', key)
    return c.json(key)
  })
  app.post('/api-keys/:id/roll', async (c) => {
    const input = await body(c)
    await confirmPassword(ctx, c, input.password)
    const rolled = await rollApiKey(ctx, c.req.param('id'), input)
    await alertKeyEvent(ctx, 'rolled', rolled.key)
    return c.json(rolled)
  })
  app.post('/api-keys/:id/disable', async (c) => {
    const key = await setApiKeyDisabled(ctx, c.req.param('id'), true)
    await alertKeyEvent(ctx, 'disabled', key)
    return c.json(key)
  })
  app.post('/api-keys/:id/enable', async (c) => {
    await confirmPassword(ctx, c, (await body(c)).password)
    return c.json(await setApiKeyDisabled(ctx, c.req.param('id'), false))
  })
  app.delete('/api-keys/:id', async (c) => {
    await confirmPassword(ctx, c, (await body(c)).password)
    const key = await deleteApiKey(ctx, c.req.param('id'))
    await alertKeyEvent(ctx, 'deleted', key)
    return c.json({ ok: true })
  })

  app.use('/debug', requireAdmin(ctx))
  app.use('/debug/*', requireAdmin(ctx))
  app.get('/debug', (c) => c.json({ enabled: ctx.debug }))
  app.use('/debug/*', async (_c, next) => {
    if (!ctx.debug) throw new AnalytikError('debug tools are off; pass debug: true to createAnalytik()', 404)
    await next()
  })
  app.post('/debug/generate', async (c) => c.json(await generateTestData(ctx, await body(c))))
  app.delete('/debug/sites', async (c) => c.json(await deleteTestSites(ctx)))

  // The address this request comes from as the server sees it, so "Add my IP" adds what ingest will match.
  app.use('/my-ip', requireAdmin(ctx))
  app.get('/my-ip', (c) => c.json({ ip: ctx.clientIp(c.req.raw) }))

  app.use('/version', requireAdmin(ctx))
  app.get('/version', async (c) => c.json(await versionInfo(ctx)))

  /** The `from` and `to` of a request about several sites, which has no site time zone. Default the last 24 hours. */
  const utcRange = (c: HonoContext<AdminEnv>): { from: number; to: number } => {
    const now = ctx.now()
    const from = c.req.query('from') ? parseDate(c.req.query('from') ?? '', 'UTC') : now - DAY
    const to = c.req.query('to') ? parseDate(c.req.query('to') ?? '', 'UTC', true) : now
    if (from === null || to === null) throw new AnalytikError('from and to must be ISO 8601 dates')
    if (from >= to) throw new AnalytikError('from must be before to')
    return { from, to }
  }

  // All sites added up. A key limited to some sites gets the sum of those; its cache entries are its own.
  app.use('/rollup', requireAdmin(ctx))
  app.get('/rollup', async (c) => {
    const { from, to } = utcRange(c)
    const sites = visibleSites(c, await listSites(ctx))
    const query: StatsQuery = { from, to, interval: 'day', tz: 'UTC', filters: {}, dialect: ctx.storage.dialect }
    const siteId = sites.map((site) => site.id).join(',')
    return c.json(
      await cachedRead(ctx, { kind: 'rollup', siteId, scope: c.get('apiKey')?.id, query }, () =>
        rollup(ctx, sites, from, to),
      ),
    )
  })

  // Every site's headline numbers in one request, for the sites overview. Default the last 24 hours.
  app.use('/summary', requireAdmin(ctx))
  app.get('/summary', async (c) => {
    const { from, to } = utcRange(c)
    // `series=hour|day` adds a visitors and a revenue series per site; `compare=1` the totals of the window before.
    const series = c.req.query('series')
    if (series !== undefined && series !== 'hour' && series !== 'day') {
      throw new AnalytikError('series must be hour or day')
    }
    const bucket = series === 'hour' ? HOUR : series === 'day' ? DAY : undefined
    return c.json(
      await siteSummaries(ctx, visibleSites(c, await listSites(ctx)), from, to, {
        bucket,
        compare: c.req.query('compare') === '1',
      }),
    )
  })

  // What new sites start with, and the button that copies it onto the existing ones.
  app.use('/site-defaults', requireAdmin(ctx))
  app.use('/site-defaults/*', requireAdmin(ctx))
  app.get('/site-defaults', async (c) => c.json(await getSiteDefaults(ctx)))
  app.put('/site-defaults', async (c) => c.json(await saveSiteDefaults(ctx, await body(c))))
  app.post('/site-defaults/apply', async (c) => {
    const { groups } = await body(c)
    return c.json({ updated: await applySiteDefaults(ctx, groups) })
  })

  app.use('/sites', requireAdmin(ctx))
  app.use('/sites/:id', siteAccess(ctx))
  app.use('/sites/:id/*', siteAccess(ctx))

  app.get('/sites', async (c) => {
    const sites = visibleSites(c, await listSites(ctx))
    // Ratings older than a day are read behind the answer, so the list is not held up by Ahrefs.
    void refreshDueRatings(ctx, sites).catch(() => undefined)
    return c.json(sites.map(publicSite))
  })
  app.post('/sites', async (c) => {
    const { site, apiKey } = await createSite(ctx, await body(c))
    return c.json({ site: publicSite(site), apiKey }, 201)
  })
  app.get('/sites/:id', (c) => c.json(publicSite(c.get('site'))))
  app.patch('/sites/:id', async (c) => c.json(publicSite(await updateSite(ctx, c.get('site').id, await body(c)))))
  app.delete('/sites/:id', async (c) => {
    const site = c.get('site')
    await confirmDeletion(ctx, c, site.domain, await body(c))
    await deleteSite(ctx, site.id)
    return c.json({ ok: true })
  })
  app.post('/sites/:id/rotate-key', async (c) => c.json({ apiKey: await rotateApiKey(ctx, c.get('site').id) }))

  const query = (c: HonoContext<AdminEnv>): StatsQuery => {
    const locked = lockedValues(c.get('share')?.filter)
    return {
      ...statsQuery(new URL(c.req.url), c.get('site'), ctx.now(), ctx.storage.dialect),
      ...(locked && { locked }),
    }
  }

  // What a shared dashboard needs to start: the site's name, domain and formats, and which views the link shows.
  app.get('/sites/:id/shared', (c) => {
    const { id, name, domain, timezone, currency, privacyMode, createdAt, color, iconHash } = c.get('site')
    const { domainRating, domainRatingPrevious, domainRatingChangedAt } = c.get('site')
    const share = c.get('share')
    const views = share?.views ?? []
    // A locked link does not offer what it would refuse.
    const offered = share?.filter ? (views.length > 0 ? views : [...SHARE_VIEWS]).filter((v) => v !== 'bots') : views
    return c.json({
      site: {
        ...{ id, name, domain, timezone, currency, privacyMode, createdAt, color, iconHash },
        ...{ domainRating, domainRatingPrevious, domainRatingChangedAt },
      },
      views: offered,
      ...(share?.filter && { filter: share.filter }),
    })
  })
  // `theme=dark` asks for the icon of a dark theme; a site without one gets its light icon.
  app.get(
    '/sites/:id/favicon',
    async (c) =>
      (await siteIcon(ctx, c.get('site'), c.req.raw, c.req.query('theme') === 'dark' ? 'dark' : 'light')) ??
      c.body(null, 404),
  )
  // The site's Ahrefs Domain Rating; POST asks Ahrefs again now.
  app.get('/sites/:id/domain-rating', (c) => c.json(domainRatingStatus(ctx, c.get('site'))))
  app.post('/sites/:id/domain-rating', async (c) =>
    c.json(domainRatingStatus(ctx, await checkDomainRating(ctx, c.get('site')))),
  )
  // Reads the site's own page: the preview changes nothing, apply takes over the fields the caller lists.
  app.post('/sites/:id/sync', async (c) => c.json(await previewSync(c.get('site'), c.req.raw)))
  app.post('/sites/:id/sync/apply', async (c) => {
    const { site, applied } = await applySync(ctx, c.get('site'), (await body(c)).fields, c.req.raw)
    return c.json({ site: publicSite(site), applied })
  })
  if (ctx.searchConsole) searchConsoleRoutes(app, ctx, body, query)

  // Who asks, for the stats cache: a share link or an API key never shares an entry with the admin.
  const scopeOf = (c: HonoContext<AdminEnv>) => c.get('share')?.id ?? c.get('apiKey')?.id
  const cached = <T>(
    c: HonoContext<AdminEnv>,
    kind: string,
    compute: (q: ReturnType<typeof query>) => Promise<T>,
    extra?: unknown,
  ) => {
    const q = query(c)
    return cachedRead(ctx, { kind, siteId: c.get('site').id, scope: scopeOf(c), query: q, extra }, () => compute(q))
  }
  app.get('/sites/:id/overview', async (c) =>
    c.json(await cached(c, 'overview', (q) => overview(ctx, c.get('site'), q))),
  )
  app.get('/sites/:id/timeseries', async (c) =>
    c.json(await cached(c, 'timeseries', (q) => timeseries(ctx, c.get('site'), q))),
  )
  // Properties of one goal's events: its keys, or the values of `key`.
  app.get('/sites/:id/properties', async (c) => {
    const key = c.req.query('key')
    const name = c.req.query('name') ?? ''
    const type: 'pageview' | 'goal' = c.req.query('type') === 'pageview' ? 'pageview' : 'goal'
    const options = { name, type, ...(key !== undefined && { key }) }
    return c.json(await cached(c, 'properties', (q) => properties(ctx, c.get('site'), q, options), options))
  })
  app.get('/sites/:id/breakdown', async (c) => {
    const dimension = c.req.query('dimension') ?? ''
    if (!isDimension(dimension)) throw new AnalytikError(`dimension must be one of ${DIMENSIONS.join(', ')}`)
    const offset = c.req.query('offset')
    if (offset !== undefined && !/^\d+$/.test(offset)) throw new AnalytikError('offset must be a whole number')
    const limit = limitParam(c, 100)
    const rows = await cached(
      c,
      'breakdown',
      (q) => breakdown(ctx, c.get('site'), dimension, q, limit, Number(offset ?? 0)),
      [dimension, limit, offset ?? 0],
    )
    // A client that pages asks for the number of rows there are in all.
    if (offset !== undefined)
      c.header('x-total-count', String(await breakdownTotal(ctx, c.get('site'), dimension, query(c))))
    return c.json(rows)
  })
  app.get('/sites/:id/bots', async (c) =>
    c.json(
      await cached(
        c,
        'bots',
        (q) => botStats(ctx, c.get('site'), q, botFilters(new URL(c.req.url).searchParams)),
        new URL(c.req.url).searchParams.toString(),
      ),
    ),
  )
  // Targets count in their own period, not the toolbar's range, and move slowly, so the browser may keep the answer
  // briefly. Admin only: a target is a business goal, so a share link never reads it.
  app.get('/sites/:id/targets', async (c) => {
    const result = await targetProgress(ctx, c.get('site'))
    c.header('cache-control', `private, max-age=${PRIVATE_CACHE_SECONDS}`)
    return c.json(result)
  })
  // Percentiles over a range are worth keeping for a minute: the same reports answer the same way.
  app.get('/sites/:id/vitals', async (c) => {
    const result = await cached(c, 'vitals', (q) => vitalsResult(ctx, c.get('site'), q))
    c.header('cache-control', `private, max-age=${PRIVATE_CACHE_SECONDS}`)
    return c.json(result)
  })
  // The costliest read: the newest sessions' first pages. The same answer is kept for a few minutes; admin only.
  app.get('/sites/:id/journeys', async (c) => {
    const result = await cached(c, 'journeys', (q) => journeys(ctx, c.get('site'), q))
    c.header('cache-control', `private, max-age=${JOURNEYS_CACHE_SECONDS}`)
    return c.json(result)
  })
  app.get('/sites/:id/heatmap', async (c) => c.json(await cached(c, 'heatmap', (q) => heatmap(ctx, c.get('site'), q))))
  // One aggregate over at most 12 weekly cohorts; the same answer is kept for a few minutes; admin only.
  app.get('/sites/:id/retention', async (c) => {
    const result = await cached(c, 'retention', (q) => retention(ctx, c.get('site'), q))
    c.header('cache-control', `private, max-age=${JOURNEYS_CACHE_SECONDS}`)
    return c.json(result)
  })
  app.get('/sites/:id/realtime', async (c) => c.json(await realtime(ctx, c.get('site'), query(c))))
  app.get('/sites/:id/sessions', async (c) => c.json(await sessions(ctx, c.get('site'), query(c), pageParams(c))))
  app.get('/sites/:id/sessions/:sid', async (c) => {
    const detail = await sessionDetail(ctx, c.get('site'), c.req.param('sid'))
    if (!detail) throw new AnalytikError('session not found', 404)
    return c.json(detail)
  })
  // `/event-log` is the same list under a name content blockers leave alone: some block any URL with `/events`.
  const eventList = async (c: HonoContext<AdminEnv>) => {
    const type = c.req.query('type') as EventType | undefined
    if (type !== undefined && !EVENT_TYPES.includes(type)) throw new AnalytikError('unknown event type')
    return c.json(await events(ctx, c.get('site'), query(c), { ...pageParams(c), name: c.req.query('name'), type }))
  }
  app.get('/sites/:id/events', eventList)
  app.get('/sites/:id/event-log', eventList)

  // Read-only links to this site's dashboard. Admin only: a link cannot list, create or revoke links.
  app.get('/sites/:id/share-links', async (c) => c.json(await listShareLinks(ctx, c.get('site').id)))
  app.post('/sites/:id/share-links', async (c) =>
    c.json(await createShareLink(ctx, c.get('site').id, await body(c)), 201),
  )
  app.delete('/sites/:id/share-links/:lid', async (c) => {
    if (!(await revokeShareLink(ctx, c.get('site').id, c.req.param('lid')))) {
      throw new AnalytikError('link not found', 404)
    }
    return c.json({ ok: true })
  })

  // Webhooks for goals and payments. Admin only: a share link can neither read nor change them.
  app.get('/sites/:id/webhooks', async (c) => c.json(await listWebhooks(ctx, c.get('site').id)))
  app.post('/sites/:id/webhooks', async (c) => c.json(await createWebhook(ctx, c.get('site').id, await body(c)), 201))
  app.patch('/sites/:id/webhooks/:wid', async (c) => {
    const webhook = await updateWebhook(ctx, c.get('site').id, c.req.param('wid'), await body(c))
    if (!webhook) throw new AnalytikError('webhook not found', 404)
    return c.json(webhook)
  })
  app.delete('/sites/:id/webhooks/:wid', async (c) => {
    if (!(await deleteWebhook(ctx, c.get('site').id, c.req.param('wid'))))
      throw new AnalytikError('webhook not found', 404)
    return c.json({ ok: true })
  })
  app.post('/sites/:id/webhooks/:wid/test', async (c) =>
    c.json(await testWebhook(ctx, c.get('site'), c.req.param('wid'))),
  )

  // Dated notes on the charts. They are read through the timeseries; a share link can read them but not change them.
  app.post('/sites/:id/annotations', async (c) =>
    c.json(await createAnnotation(ctx, c.get('site').id, await body(c)), 201),
  )
  app.patch('/sites/:id/annotations/:nid', async (c) => {
    const note = await updateAnnotation(ctx, c.get('site').id, c.req.param('nid'), await body(c))
    if (!note) throw new AnalytikError('note not found', 404)
    return c.json(note)
  })
  app.delete('/sites/:id/annotations/:nid', async (c) => {
    if (!(await deleteAnnotation(ctx, c.get('site').id, c.req.param('nid')))) {
      throw new AnalytikError('note not found', 404)
    }
    return c.json({ ok: true })
  })

  app.get('/sites/:id/funnels', async (c) => c.json(await listFunnels(ctx, c.get('site').id)))
  app.post('/sites/:id/funnels', async (c) => c.json(await createFunnel(ctx, c.get('site').id, await body(c)), 201))
  app.get('/sites/:id/funnels/:fid', async (c) => {
    const funnel = await getFunnel(ctx, c.get('site').id, c.req.param('fid'))
    if (!funnel) throw new AnalytikError('funnel not found', 404)
    return c.json(await cached(c, 'funnel', (q) => funnelResult(ctx, c.get('site'), funnel, q), funnel))
  })
  app.patch('/sites/:id/funnels/:fid', async (c) => {
    const funnel = await updateFunnel(ctx, c.get('site').id, c.req.param('fid'), await body(c))
    if (!funnel) throw new AnalytikError('funnel not found', 404)
    return c.json(funnel)
  })
  app.delete('/sites/:id/funnels/:fid', async (c) => {
    if (!(await deleteFunnel(ctx, c.get('site').id, c.req.param('fid'))))
      throw new AnalytikError('funnel not found', 404)
    return c.json({ ok: true })
  })

  app.get('/sites/:id/payments', async (c) => {
    const kind = c.req.query('kind')
    if (kind !== undefined && kind !== 'payment' && kind !== 'refund')
      throw new AnalytikError('kind must be payment or refund')
    const attributed = c.req.query('attributed')
    if (attributed !== undefined && attributed !== 'true' && attributed !== 'false') {
      throw new AnalytikError('attributed must be true or false')
    }
    return c.json(
      await payments(ctx, c.get('site'), query(c), {
        ...pageParams(c),
        kind,
        provider: c.req.query('provider'),
        attributed: attributed === undefined ? undefined : attributed === 'true',
      }),
    )
  })
  app.post('/sites/:id/rematch', async (c) => c.json(await rematchPayments(ctx, c.get('site'))))

  app.get('/sites/:id/export', async (c) => {
    const site = c.get('site')
    const format = c.req.query('format') ?? 'json'
    const date = new Date(ctx.now()).toISOString().slice(0, 10)
    if (format === 'json') {
      // Version 1 is the old single document, kept for one minor for tools that read it.
      if (c.req.query('version') === '1') {
        c.header('content-disposition', `attachment; filename="analytik-${site.id}-${date}.json"`)
        return c.body(await exportJson(ctx, site), 200, { 'content-type': 'application/json' })
      }
      return c.body(exportNdjson(ctx, site), 200, {
        'content-type': 'application/x-ndjson; charset=utf-8',
        'content-disposition': `attachment; filename="analytik-${site.id}-${date}.ndjson"`,
      })
    }
    const table = (c.req.query('table') ?? 'events') as ExportTable
    if (format !== 'csv' || !EXPORT_TABLES.includes(table)) throw new AnalytikError('format must be json or csv')
    return c.body(exportCsvStream(ctx, site, table), 200, {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="analytik-${site.id}-${table}-${date}.csv"`,
    })
  })

  // History from another tool. The browser sends it in chunks; every row is checked and rebuilt from known fields.
  app.get('/sites/:id/imports', async (c) => c.json(await listImports(ctx, c.get('site').id)))
  app.post('/sites/:id/import', async (c) => {
    const { source, visits } = parseImportBody(await body(c, IMPORT_BODY_LIMIT), ctx.now())
    return c.json(await importVisits(ctx, c.get('site'), source, visits))
  })
  app.delete('/sites/:id/imports/:source', async (c) => {
    const source = c.req.param('source')
    if (!isImportSource(source)) throw new AnalytikError('unknown import source', 404)
    return c.json(await removeImport(ctx, c.get('site').id, source))
  })

  // One person's data, for a data-subject request: erased, or handed over. Selected by `visitor` id or by `email`.
  const person = (c: HonoContext<AdminEnv>): VisitorSelector => {
    const visitor = c.req.query('visitor')?.trim()
    const email = c.req.query('email')?.trim()
    if (!visitor === !email) throw new AnalytikError('pass either visitor or email')
    return visitor ? { visitor } : { email: email ?? '' }
  }
  app.delete('/sites/:id/visitors', async (c) => c.json(await eraseVisitor(ctx, c.get('site').id, person(c))))
  app.get('/sites/:id/visitors/export', async (c) => {
    const site = c.get('site')
    const date = new Date(ctx.now()).toISOString().slice(0, 10)
    c.header('content-disposition', `attachment; filename="analytik-${site.id}-visitor-${date}.json"`)
    return c.json(await exportVisitor(ctx, site.id, person(c)))
  })

  app.delete('/sites/:id/data', async (c) => {
    const site = c.get('site')
    const raw = c.req.query('before') ?? ''
    const before = /^\d+$/.test(raw) ? Number(raw) : parseDate(raw, site.timezone)
    if (before === null) throw new AnalytikError('before must be an ISO 8601 date or unix ms')
    return c.json(await purgeChunked(ctx, site.id, before, ctx.retentionBudgetMs))
  })
}
