import { createAnalytik } from '../server'
import type { Analytik, CreateAnalytikOptions } from '../server/types'
import { memoryStorage } from '../storage/memory'
import type { Storage } from '../storage/types'

const PASSWORD = 'analytik-testing-password'
const SECRET = 'analytik-testing-secret-0123456789abcdef'
const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36'

export interface TestAnalytikOptions extends Omit<CreateAnalytikOptions, 'storage' | 'admin' | 'now'> {
  /** The test site's domain. Default `example.com`. */
  domain?: string
  /** The site's privacy mode. Default `strict`. */
  privacyMode?: 'strict' | 'enriched' | 'persistent'
  /** Unix ms the test clock starts at. Default now. The clock only moves when an event is posted or `advance` is called. */
  now?: number
}

/** A tracker payload; every field is optional here and filled in like a page view of the test site's home page. */
export interface TestEvent {
  /** `pageview` (default), `goal`, `outbound` or `revenue`. */
  t?: string
  /** The page address. Default `https://<domain>/`. */
  u?: string
  /** The goal name, for `t: 'goal'`. */
  n?: string
  /** Referrer address. */
  r?: string
  /** Event properties. */
  p?: Record<string, string | number | boolean | null>
  /** Anything else the tracker sends (`w`, `m`, `d`, `lg`, …). */
  [key: string]: unknown
}

export interface TestHeaders {
  'user-agent'?: string
  'cf-connecting-ip'?: string
  origin?: string
  [header: string]: string | undefined
}

export interface TestAnalytik {
  /** The address of the API, for a client's `api` option: `https://analytics.test/api`. */
  apiUrl: string
  /** The test site's domain. */
  domain: string
  /** The server, with everything `createAnalytik` returns. */
  analytik: Analytik
  /** The in-memory database. */
  storage: Storage
  /** The id of the test site. */
  siteId: string
  /** The site's API key, for calls under `/v1`. */
  apiKey: string
  /** A request to the API as the admin: `request('/sites/' + siteId + '/overview')`. Paths are relative to the API base. */
  request: (path: string, init?: RequestInit) => Promise<Response>
  /** Posts a tracker event as a browser would and moves the clock on by a millisecond. Resolves with the response. */
  postEvent: (event?: TestEvent, headers?: TestHeaders) => Promise<Response>
  /** The site's overview for the day of the test clock, or for `from`–`to` (ISO dates). */
  summary: (range?: { from?: string; to?: string }) => Promise<Record<string, unknown>>
  /** Deletes everything recorded for the site, keeping the site and its key. */
  reset: () => Promise<void>
  /** Moves the test clock on. */
  advance: (ms: number) => void
  /** The test clock in Unix ms. */
  readonly now: number
  /** Closes the database. */
  close: () => Promise<void>
}

/**
 * A real analytik server on an in-memory SQLite database with one site, a controllable clock and a helper that posts
 * events like the tracker, for testing code that embeds analytik. Needs Node 22.19 or newer, or Bun. Not for production
 * code: nothing else in the package imports it.
 */
export async function createTestAnalytik(options: TestAnalytikOptions = {}): Promise<TestAnalytik> {
  const { domain = 'example.com', privacyMode = 'strict', now: start, ...rest } = options
  const storage = memoryStorage()
  await storage.migrate()
  let clock = start ?? Date.now()
  const analytik = createAnalytik({
    // The helpers send `cf-connecting-ip` the way Cloudflare does; `auto` would trust it only with `request.cf`.
    trustProxy: 'cloudflare',
    // A test reads right after it writes, so it must not be shown the numbers from before.
    statsCache: { ttlMs: 0 },
    ...rest,
    storage,
    admin: { password: PASSWORD, secret: SECRET },
    now: () => clock,
  })
  const base = 'https://analytics.test/api'
  const request = (path: string, init?: RequestInit) => Promise.resolve(analytik.app.request(`${base}${path}`, init))

  const login = await request('/auth/login', { method: 'POST', body: JSON.stringify({ password: PASSWORD }) })
  const { token } = (await login.json()) as { token: string }
  const asAdmin = (path: string, init: RequestInit = {}) =>
    request(path, { ...init, headers: { authorization: `Bearer ${token}`, ...(init.headers as object | undefined) } })

  const created = await asAdmin('/sites', {
    method: 'POST',
    body: JSON.stringify({ name: 'Test', domain, privacyMode }),
  })
  if (!created.ok) throw new Error(`creating the test site failed: ${created.status} ${await created.text()}`)
  const { site, apiKey } = (await created.json()) as { site: { id: string }; apiKey: string }

  const day = () => new Date(clock).toISOString().slice(0, 10)
  return {
    apiUrl: base,
    domain,
    analytik,
    storage,
    siteId: site.id,
    apiKey,
    request: asAdmin,
    postEvent: (event = {}, headers = {}) => {
      clock += 1
      const payload = { w: site.id, t: 'pageview', u: `https://${domain}/`, ...event }
      return request('/event', {
        method: 'POST',
        headers: {
          'content-type': 'text/plain',
          'user-agent': USER_AGENT,
          'cf-connecting-ip': '203.0.113.7',
          origin: `https://${domain}`,
          ...(headers as Record<string, string>),
        },
        body: JSON.stringify(payload),
      })
    },
    summary: async ({ from = day(), to = day() } = {}) => {
      const response = await asAdmin(`/sites/${site.id}/overview?from=${from}&to=${to}&tz=UTC`)
      if (!response.ok) throw new Error(`summary failed: ${response.status} ${await response.text()}`)
      return (await response.json()) as Record<string, unknown>
    },
    reset: async () => {
      const response = await asAdmin(`/sites/${site.id}/data?before=2100-01-01`, { method: 'DELETE' })
      if (!response.ok) throw new Error(`reset failed: ${response.status} ${await response.text()}`)
    },
    advance: (ms) => {
      clock += ms
    },
    get now() {
      return clock
    },
    close: async () => {
      await storage.close?.()
    },
  }
}

export interface SeedOptions {
  /** Same seed, same events. Default 1. */
  seed?: number
  /** Visitors per day. Default 10. */
  visitors?: number
  /** Days to fill, ending on the day of the test clock when the call starts. Default 3. */
  days?: number
  /** Pages a visit may open. Default `/`, `/pricing`, `/docs`, `/blog/hello`. */
  pages?: string[]
  /** A goal that about a third of the visitors reach. Default `signup`; `null` for none. */
  goal?: string | null
}

export interface Seeded {
  /** Events posted: page views and goals. */
  events: number
  /** The first and last day filled, as `YYYY-MM-DD` dates (UTC), for `summary({ from, to })`. */
  from: string
  to: string
}

// mulberry32: a small generator whose sequence depends only on the seed.
function random(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const DAY_MS = 86_400_000

/**
 * Fills the test site with visits from a seed: each day, `visitors` visitors (one address each) open one to four pages,
 * and about a third reach the goal. The clock moves on a day at a time, so the last day is the day the call ends on.
 */
export async function seedEvents(test: TestAnalytik, options: SeedOptions = {}): Promise<Seeded> {
  const {
    seed = 1,
    visitors = 10,
    days = 3,
    pages = ['/', '/pricing', '/docs', '/blog/hello'],
    goal = 'signup',
  } = options
  const next = random(seed)
  const day = (at: number) => new Date(at).toISOString().slice(0, 10)
  // Go back to the first day; the clock then moves forward a day at a time.
  test.advance(-(days - 1) * DAY_MS)
  const from = day(test.now)
  let events = 0
  for (let d = 0; d < days; d++) {
    for (let v = 0; v < visitors; v++) {
      const address = `198.51.${(d * 7 + 1) % 250}.${v + 1}`
      const headers = { 'cf-connecting-ip': address }
      const count = 1 + Math.floor(next() * 4)
      for (let i = 0; i < count; i++) {
        const path = pages[Math.floor(next() * pages.length)] ?? '/'
        await test.postEvent({ u: `https://${test.domain}${path}` }, headers)
        events++
      }
      if (goal !== null && next() < 1 / 3) {
        await test.postEvent({ t: 'goal', n: goal }, headers)
        events++
      }
    }
    if (d < days - 1) test.advance(DAY_MS)
  }
  return { events, from, to: day(test.now) }
}

/**
 * A `fetch` that sends requests to the test server instead of the network, for a client or a React tree under test:
 * `vi.stubGlobal('fetch', createFakeFetch(test))`. A request without a user agent, origin or address gets those of a
 * visitor on the test site, as a browser would send them.
 */
export function createFakeFetch(test: TestAnalytik): typeof fetch {
  return (input, init) => {
    const request = new Request(input, init)
    const headers = new Headers(request.headers)
    if (!headers.has('user-agent')) headers.set('user-agent', USER_AGENT)
    if (!headers.has('origin')) headers.set('origin', `https://${test.domain}`)
    if (!headers.has('cf-connecting-ip')) headers.set('cf-connecting-ip', '203.0.113.7')
    return Promise.resolve(test.analytik.app.fetch(new Request(request, { headers })))
  }
}
