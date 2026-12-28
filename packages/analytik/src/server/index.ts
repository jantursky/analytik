import { Hono } from 'hono'

import { adminMethod } from './auth'
import { AnalytikError, type Context, createContext } from './context'
import { refreshDueRatings } from './domain-rating'
import { runScheduled } from './email/notify'
import { ingest } from './ingest'
import { recordPayment } from './payments'
import { runRetention } from './retention'
import { type AdminEnv, adminRoutes } from './routes/admin'
import { cronRoute } from './routes/cron'
import { publicRoutes } from './routes/public'
import { doNotTrack } from './request'
import { listSites, requireSite } from './sites'
import { createStatsApi } from './stats'
import type { Analytik, CreateAnalytikOptions, IngestInput, TrackOptions } from './types'

export { AnalytikError } from './context'
export { createProxyHandler, type ProxyOptions } from './proxy'
export type * from './types'
export type * from '../shared/types'
export type { Storage, Statement, MigrationResult, Dialect } from '../storage/types'

/** The ingest input for an event a backend records: the tracker's payload, with the request it came from. */
async function serverEvent(ctx: Context, options: TrackOptions, event: Record<string, unknown>): Promise<IngestInput> {
  const { site, url, props, request, visitorId, sessionId, visitorKey, defer } = options
  const ids = visitorId && sessionId ? { m: 'persistent', vid: visitorId, sid: sessionId } : {}
  const payload = { w: site, u: url, p: props, ...ids, ...event }
  if (!request) return { payload, visitorKey, defer, server: true }
  return {
    payload,
    visitorKey,
    ip: ctx.clientIp(request),
    userAgent: request.headers.get('user-agent'),
    geo: await ctx.geo(request),
    doNotTrack: doNotTrack(request),
    defer,
  }
}

/**
 * Creates the analytics server: a Hono app with the tracker, API, webhook and admin routes, plus the same
 * operations as functions for server code. Runs on Cloudflare Workers, Vercel, Bun and Node.
 */
export function createAnalytik(options: CreateAnalytikOptions): Analytik {
  const ctx = createContext(options)
  let migrated: Promise<unknown> | undefined
  const ready = () => {
    if (options.autoMigrate === false) return Promise.resolve()
    migrated ??= ctx.storage.migrate().catch((error: unknown) => {
      // Let the next request try again instead of caching the failure.
      migrated = undefined
      throw error
    })
    return migrated
  }

  // `basePath()` returns Hono's base class typed as `Hono`, which is what the routes and `Analytik.app` use.
  // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
  const app = new Hono().basePath(ctx.basePath) as Hono
  app.onError((error, c) => {
    if (error instanceof AnalytikError) return c.json({ error: error.message, code: error.code }, error.status)
    console.error(error)
    return c.json({ error: 'internal error', code: 'internal_error' }, 500)
  })
  app.notFound((c) => c.json({ error: `not found (routes are under ${ctx.basePath || '/'})`, code: 'not_found' }, 404))

  app.get('/health', async (c) => {
    try {
      await ready()
      await ctx.storage.query('SELECT 1 AS ok')
      return c.json({ ok: true, dialect: ctx.storage.dialect })
    } catch (error) {
      // The message can name hosts or connection details: only admins and debug mode may see it.
      const detail = ctx.debug || (await adminMethod(ctx, c)) ? { error: (error as Error).message } : {}
      return c.json({ ok: false, dialect: ctx.storage.dialect, ...detail }, 503)
    }
  })
  app.use(async (c, next) => {
    await ready()
    await next()
    // Admin and stats responses must never be cached or sniffed; the tracker endpoint and favicons set their own.
    c.res.headers.set('x-content-type-options', 'nosniff')
    if (!c.res.headers.has('cache-control') && !/\/(event|attribution)$/.test(c.req.path)) {
      c.res.headers.set('cache-control', 'no-store')
    }
  })
  publicRoutes(app, ctx)
  cronRoute(app, ctx)
  const admin = new Hono<AdminEnv>()
  adminRoutes(admin, ctx, (request) => app.fetch(request))
  app.route('/', admin)
  // The same routes under `/v1`, the stable address for API keys; the dashboard keeps using the plain ones.
  const versioned = new Hono<AdminEnv>()
  adminRoutes(versioned, ctx, (request) => app.fetch(request))
  app.route('/v1', versioned)

  return {
    app,
    storage: ctx.storage,
    async ingest(input) {
      await ready()
      return ingest(ctx, input)
    },
    async trackPageview({ referrer, ...options }) {
      await ready()
      return ingest(ctx, await serverEvent(ctx, options, { t: 'pageview', r: referrer }))
    },
    async trackGoal({ name, ...options }) {
      await ready()
      return ingest(ctx, await serverEvent(ctx, options, { t: 'goal', n: name }))
    },
    async recordPayment({ siteId, provider = 'api', ...input }) {
      await ready()
      return recordPayment(ctx, await requireSite(ctx, siteId), input, provider)
    },
    stats: createStatsApi(ctx, ready),
    async scheduled(options) {
      await ready()
      const retention = await runRetention(ctx)
      const ratings = await refreshDueRatings(ctx, await listSites(ctx)).catch(() => 0)
      return { ...(await runScheduled(ctx, options?.url)), retention, ...(ratings > 0 && { ratings }) }
    },
  }
}
