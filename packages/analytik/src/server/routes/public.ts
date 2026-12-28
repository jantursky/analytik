import type { Context as HonoContext, Hono } from 'hono'
import { cors } from 'hono/cors'

import * as dodo from '../../adapters/dodo'
import * as creem from '../../adapters/creem'
import * as gumroad from '../../adapters/gumroad'
import * as lemonsqueezy from '../../adapters/lemonsqueezy'
import * as paddle from '../../adapters/paddle'
import * as polar from '../../adapters/polar'
import * as razorpay from '../../adapters/razorpay'
import type { WebhookRequest } from '../../adapters/shared'
import * as stripe from '../../adapters/stripe'
import { isId, isSiteId, randomId } from '../../shared/ids'
import { MINUTE } from '../../shared/time'
import type { PaymentInput, PaymentProvider, SubscriptionStart } from '../../shared/types'
import { clip } from '../../shared/url'
import { createAnnotation } from '../annotations'
import { hasAdminSession } from '../auth'
import { AnalytikError, type Context } from '../context'
import { after, eventStored } from '../hooks'
import { SESSION_WINDOW, cleanProps, hookGoal, ingest, sessionUpdate } from '../ingest'
import { belongsElsewhere, recordPayment, recordSubscriptionStart } from '../payments'
import { recordBots } from '../stats/bots'
import { hashedKey, strictVisitorId } from '../privacy'
import { hit } from '../ratelimit'
import { doNotTrack, readText } from '../request'
import { recordEvents } from '../server-events'
import { getSite, siteByApiKey } from '../sites'

const EVENT_LIMIT = 8 * 1024
const API_LIMIT = 64 * 1024
const BOTS_LIMIT = 256 * 1024
const WEBHOOK_LIMIT = 512 * 1024
const ATTRIBUTION_PER_MINUTE = 60

/** A transparent 1x1 GIF. */
const PIXEL = Uint8Array.from(atob('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'), (c) => c.charCodeAt(0))

const ADAPTERS: Record<
  PaymentProvider,
  {
    verify(request: WebhookRequest): Promise<boolean>
    toPayment(event: unknown): PaymentInput | null
    toSubscriptionStart?(event: unknown): SubscriptionStart | null
    /** For providers that do not send JSON. */
    parse?(body: string): unknown
  }
> = {
  stripe,
  dodo,
  lemonsqueezy,
  paddle,
  polar,
  razorpay,
  creem,
  gumroad,
}

async function readJson(request: Request, limit: number): Promise<unknown> {
  const text = await readText(request, limit)
  if (text === null) throw new AnalytikError('payload too large', 413)
  try {
    return JSON.parse(text) as unknown
  } catch {
    throw new AnalytikError('body must be JSON')
  }
}

const bearer = (request: Request) => /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1]

/** Counts one event against the per-client and per-site limits; returns the seconds to wait when one is passed. */
async function checkIngestLimit(ctx: Context, payload: unknown, ip: string | null): Promise<number | null> {
  const { perClient, perSite, store } = ctx.rateLimit
  const w = (payload as { w?: unknown } | null)?.w
  const site = typeof w === 'string' ? w.slice(0, 64) : ''
  const now = ctx.now()
  const waits: number[] = []
  const count = async (key: string, max: number): Promise<number | null> => {
    if (store === 'memory') return ctx.ingestLimit.hit(key, max, now)
    // Counted in the database: the key is hashed, so an address never reaches it.
    const used = await hit(ctx, await hashedKey(ctx, 'ingest', key), MINUTE)
    return used <= max ? null : Math.max(1, Math.ceil((Math.floor(now / MINUTE) * MINUTE + MINUTE - now) / 1000))
  }
  // Without a client address everyone would share one key, and one flood would block them all.
  if (perClient !== false && ip) {
    const wait = await count(`c:${site}:${ip}`, perClient)
    if (wait !== null) waits.push(wait)
  }
  if (perSite !== false) {
    const wait = await count(`s:${site}`, perSite)
    if (wait !== null) waits.push(wait)
  }
  return waits.length ? Math.max(...waits) : null
}

/** Runs work after the response where the runtime has `waitUntil`, otherwise on its own with errors logged. */
function deferrer(c: HonoContext): (work: Promise<unknown>) => void {
  let waitUntil: ((work: Promise<unknown>) => void) | undefined
  try {
    // Hono's getter throws outside Cloudflare Workers.
    waitUntil = c.executionCtx.waitUntil.bind(c.executionCtx)
  } catch {
    waitUntil = undefined
  }
  return (work) => {
    const safe = work.catch((error: unknown) => console.error('analytik: background work failed', error))
    if (waitUntil) waitUntil(safe)
  }
}

/** An image request names no `Origin`; the page's address, when the browser sends it, stands in for it. */
function pageOrigin(request: Request): string | null {
  const origin = request.headers.get('origin')
  if (origin) return origin
  try {
    return new URL(request.headers.get('referer') ?? '').origin
  } catch {
    return null
  }
}

/**
 * Records the page view an image tag asks for, through the same limits and filters as the tracker. It has no ids of its
 * own, so it is always counted as in strict mode, on the site's own domain.
 */
async function recordPixel(c: HonoContext, ctx: Context): Promise<void> {
  const request = c.req.raw
  const siteId = c.req.query('site') ?? ''
  if (!isSiteId(siteId)) return
  const ip = ctx.clientIp(request)
  if ((await checkIngestLimit(ctx, { w: siteId }, ip)) !== null) return
  const site = await getSite(ctx, siteId)
  if (!site) return
  const path = c.req.query('path') ?? '/'
  await ingest(ctx, {
    payload: { w: siteId, t: 'pageview', u: `https://${site.domain}${path.startsWith('/') ? '' : '/'}${path}` },
    ip,
    defer: deferrer(c),
    userAgent: c.req.header('user-agent') ?? null,
    origin: pageOrigin(request),
    geo: await ctx.geo(request),
    doNotTrack: doNotTrack(request),
    admin: await hasAdminSession(ctx, c),
  })
}

/** Tracker, attribution, server-side API and payment webhooks. */
export function publicRoutes(app: Hono, ctx: Context): void {
  const open = cors({ origin: '*', allowMethods: ['POST', 'OPTIONS'], maxAge: 86400 })
  app.use('/event', open)
  app.use('/attribution', open)

  // Tracking without JavaScript. The image is the answer whatever happens to the page view: a broken image on a page
  // would tell a visitor, and a scraper, more than the site means to.
  app.get('/pixel.gif', async (c) => {
    // A HEAD request loads no image.
    if (c.req.raw.method !== 'HEAD') {
      await recordPixel(c, ctx).catch((error: unknown) => console.error('analytik: pixel failed', error))
    }
    return c.body(PIXEL, 200, {
      'content-type': 'image/gif',
      'cache-control': 'no-store',
      'cross-origin-resource-policy': 'cross-origin',
    })
  })

  app.post('/event', async (c) => {
    const text = await readText(c.req.raw, EVENT_LIMIT)
    if (text === null) return c.json({ error: 'payload too large', code: 'payload_too_large' }, 413)
    let payload: unknown
    try {
      payload = JSON.parse(text)
    } catch {
      return c.json({ error: 'body must be JSON', code: 'invalid_body' }, 400)
    }
    const request = c.req.raw
    const ip = ctx.clientIp(request)
    const retryAfter = await checkIngestLimit(ctx, payload, ip)
    if (retryAfter !== null) {
      return c.json({ error: 'too many requests', code: 'rate_limited' }, 429, { 'retry-after': String(retryAfter) })
    }
    const result = await ingest(ctx, {
      payload,
      ip,
      defer: deferrer(c),
      userAgent: c.req.header('user-agent') ?? null,
      origin: c.req.header('origin') ?? null,
      geo: await ctx.geo(request),
      doNotTrack: doNotTrack(request),
      admin: await hasAdminSession(ctx, c),
    })
    return 'error' in result ? c.json({ error: result.error, code: result.code }, result.status) : c.body(null, 202)
  })

  // Strict mode keeps nothing on the device, so checkout code asks the server for the ids to put in metadata.
  app.post('/attribution', async (c) => {
    const body = (await readJson(c.req.raw, EVENT_LIMIT)) as {
      w?: unknown
      site?: unknown
      m?: unknown
      sid?: unknown
    } | null
    const siteId = body?.w ?? body?.site
    const site = isSiteId(siteId) ? await getSite(ctx, siteId) : null
    if (!site) throw new AnalytikError('site not found', 404)
    const ip = ctx.clientIp(c.req.raw) ?? ''
    if ((await hit(ctx, await hashedKey(ctx, 'attribution', ip), MINUTE)) > ATTRIBUTION_PER_MINUTE) {
      throw new AnalytikError('too many requests', 429)
    }
    const now = ctx.now()
    const visitorId = await strictVisitorId(ctx, site.id, ip, c.req.header('user-agent') ?? '', now)
    const [session] = await ctx.storage.query<{ id: string }>(
      `SELECT id FROM sessions WHERE site_id = ? AND visitor_id = ? AND last_seen_at > ?
       ORDER BY last_seen_at DESC LIMIT 1`,
      [site.id, visitorId, now - SESSION_WINDOW],
    )
    // In enriched mode the tab id is the session id.
    const tabSession = body?.m === 'enriched' && isId(body.sid) && site.privacyMode !== 'strict' ? body.sid : null
    return c.json({ visitorId, sessionId: tabSession ?? session?.id ?? null })
  })

  app.post('/v1/payments', async (c) => {
    const site = await siteByApiKey(ctx, bearer(c.req.raw))
    if (!site) throw new AnalytikError('invalid api key', 401)
    const body = await readJson(c.req.raw, API_LIMIT)
    if (!body || typeof body !== 'object') throw new AnalytikError('body must be a JSON object')
    const { payment, duplicate } = await recordPayment(ctx, site, body as PaymentInput, 'api', deferrer(c))
    return c.json({ ok: true, duplicate, payment, attributed: payment.sessionId !== null })
  })

  app.post('/v1/bots', async (c) => {
    const site = await siteByApiKey(ctx, bearer(c.req.raw))
    if (!site) throw new AnalytikError('invalid api key', 401)
    const body = (await readJson(c.req.raw, BOTS_LIMIT)) as { requests?: unknown } | null
    const result = await recordBots(ctx, site, body?.requests)
    return c.json({ ok: true, ...result })
  })

  // A deploy script marks the chart: `{ "text": "Deployed v2", "ts": "2026-03-03" }`, ts optional (default now).
  app.post('/v1/annotations', async (c) => {
    const site = await siteByApiKey(ctx, bearer(c.req.raw))
    if (!site) throw new AnalytikError('invalid api key', 401)
    const body = await readJson(c.req.raw, API_LIMIT)
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new AnalytikError('body must be a JSON object')
    return c.json({ ok: true, note: await createAnnotation(ctx, site.id, body as Record<string, unknown>) }, 201)
  })

  // A backend records page views and goals itself: one event or up to 100, each optionally dated and keyed so a
  // retry records nothing twice. The caller names the visitor's address and browser, so the key holder is trusted.
  app.post('/v1/events', async (c) => {
    const site = await siteByApiKey(ctx, bearer(c.req.raw))
    if (!site) throw new AnalytikError('invalid api key', 401)
    const { single, outcomes } = await recordEvents(ctx, site, await readJson(c.req.raw, API_LIMIT), deferrer(c))
    const [first] = outcomes
    // One event that was refused answers with its own status; a batch reports each event in its result.
    if (single && first?.status === 'error') {
      return c.json({ error: first.error, code: first.code }, first.http as 400 | 403 | 404)
    }
    const results = outcomes.map(({ status, ...rest }) => ({
      status,
      ...('http' in rest ? { error: rest.error, code: rest.code } : rest),
    }))
    return c.json({ ok: true, accepted: outcomes.filter((o) => o.status === 'accepted').length, results })
  })

  app.post('/v1/goals', async (c) => {
    const site = await siteByApiKey(ctx, bearer(c.req.raw))
    if (!site) throw new AnalytikError('invalid api key', 401)
    if (site.paused) return c.json({ ok: true, filtered: 'paused' }, 202)
    const body = ((await readJson(c.req.raw, API_LIMIT)) ?? {}) as Record<string, unknown>
    const name = clip(body.name, 100)
    const visitorId = body.visitorId
    const email = clip(body.email, 200)?.toLowerCase() ?? null
    if (!name || (!isId(visitorId) && !email)) throw new AnalytikError('name and visitorId or email are required')
    const [session] = await ctx.storage.query<{ id: string; visitor_id: string; exit_page: string | null }>(
      `SELECT s.id, s.visitor_id, s.exit_page FROM sessions s
       WHERE s.site_id = ? AND s.visitor_id = COALESCE(?, (SELECT v.id FROM visitors v WHERE v.site_id = ? AND v.email = ?
         ORDER BY v.first_seen DESC LIMIT 1))
       ORDER BY s.started_at DESC LIMIT 1`,
      [site.id, isId(visitorId) ? visitorId : null, site.id, email ?? ''],
    )
    if (!session) throw new AnalytikError('visitor not found', 404)
    const now = ctx.now()
    const page = session.exit_page ?? '/'
    const event = await hookGoal(ctx, {
      siteId: site.id,
      type: 'goal',
      name,
      path: page,
      props: cleanProps(body.props),
      ts: now,
    })
    if (!event) return c.json({ ok: true, filtered: 'hook' }, 202)
    // A server-supplied email identifies the visitor even in strict mode: it comes from the integrator, not the browser.
    if (isId(visitorId) && email) {
      await ctx.storage.run('UPDATE visitors SET email = ? WHERE site_id = ? AND id = ?', [email, site.id, visitorId])
    }
    await ctx.storage.batch([
      sessionUpdate(site.id, session.id, { goals: 1 }),
      {
        sql: `INSERT INTO events (id, site_id, session_id, visitor_id, ts, type, name, path, props)
              VALUES (?, ?, ?, ?, ?, 'goal', ?, ?, ?)`,
        params: [
          randomId(20, ctx.random),
          site.id,
          session.id,
          session.visitor_id,
          now,
          event.name,
          // A session without a page view has no page: it stays empty unless a hook named one.
          event.path === page ? session.exit_page : event.path,
          event.props ? JSON.stringify(event.props) : null,
        ],
      },
    ])
    const stored = { ...event, visitorId: session.visitor_id, sessionId: session.id }
    await after(deferrer(c), eventStored(ctx, site, stored))
    return c.json({ ok: true, visitorId: session.visitor_id, sessionId: session.id })
  })

  app.post('/webhooks/:provider/:siteId', async (c) => {
    const provider = c.req.param('provider') as PaymentProvider
    const adapter = Object.hasOwn(ADAPTERS, provider) ? ADAPTERS[provider] : undefined
    if (!adapter) throw new AnalytikError('unknown provider', 404)
    const site = await getSite(ctx, c.req.param('siteId'))
    if (!site) throw new AnalytikError('site not found', 404)
    const secret = site.webhookSecrets[provider]
    if (!secret) throw new AnalytikError(`no ${provider} webhook secret configured for this site`)
    const body = await readText(c.req.raw, WEBHOOK_LIMIT)
    if (body === null) throw new AnalytikError('payload too large', 413)
    if (!(await adapter.verify({ headers: c.req.raw.headers, body, secret, now: ctx.now(), url: c.req.url }))) {
      throw new AnalytikError('invalid signature', 401)
    }
    let event: unknown
    try {
      event = adapter.parse ? adapter.parse(body) : JSON.parse(body)
    } catch {
      throw new AnalytikError('body must be JSON')
    }
    const start = adapter.toSubscriptionStart?.(event)
    if (start && !(await belongsElsewhere(ctx, site, start))) await recordSubscriptionStart(ctx, site, start)
    const input = adapter.toPayment(event)
    // Every other event type is acknowledged so the provider doesn't retry it.
    if (!input) return c.json(start ? { ok: true } : { ok: true, ignored: true })
    // One provider account can feed several sites, each with its own webhook; a site keeps only its own payments.
    if (await belongsElsewhere(ctx, site, input)) return c.json({ ok: true, ignored: true })
    const { duplicate } = await recordPayment(ctx, site, input, provider, deferrer(c))
    return c.json({ ok: true, duplicate })
  })
}
