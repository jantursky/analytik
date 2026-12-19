import { seedDemo } from 'analytik/migrate'
import { createAnalytik } from 'analytik/server'
import { memoryStorage } from 'analytik/storage/memory'

import { API_BASE, DEMO_SHARE_TOKEN, SITE_ID } from '../src/config.js'
import { readOnlyMessage, seedFeatures } from './features.js'
import { googleMock } from './google-mock.js'
import { createSimulator, type Simulator } from './simulator.js'

type Handle = (request: Request) => Promise<Response>

const DOMAIN = 'demo.analytik.dev'

const sha256Hex = async (text: string): Promise<string> =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')

// The demo is public, so the only writes visitors may make are the tracker's own.
const WRITABLE = new Set([
  `${API_BASE}/event`,
  `${API_BASE}/attribution`,
  `${API_BASE}/auth/login`,
  `${API_BASE}/auth/logout`,
])
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

export const isAllowed = (method: string, pathname: string): boolean =>
  SAFE_METHODS.has(method) || (method === 'POST' && WRITABLE.has(pathname.replace(/\/+$/, '')))

/** Links the demo site the way an owner would, so its report has something to show. */
const linkSearchConsole = async (app: { fetch: (request: Request) => Response | Promise<Response> }) => {
  const api = `https://${DOMAIN}${API_BASE}`
  const connect = await app.fetch(
    new Request(`${api}/sites/${SITE_ID}/search-console/connect`, { method: 'POST', body: '{}' }),
  )
  const { url } = (await connect.json()) as { url: string }
  const state = new URL(url).searchParams.get('state') ?? ''
  await app.fetch(new Request(`${api}/search-console/callback?code=demo&state=${state}`))
}

// Cold start: in-memory database, seeded with a few weeks of traffic ending now, plus a trickle of live visitors
// while the instance is warm. Locally, the debug tools are on for generating test data.
const boot = async (local: boolean): Promise<{ handle: Handle; simulator: Simulator }> => {
  const storage = memoryStorage()
  await storage.migrate()
  const now = Date.now()
  await seedDemo(storage, { siteId: SITE_ID, domain: DOMAIN, now })
  await seedFeatures(storage, now)
  // A fixed share link, so the read-only dashboard can be opened in the demo (the demo's own API refuses to make one).
  await storage.run(
    'INSERT INTO share_links (id, site_id, token_hash, label, views, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ['sl_demo', SITE_ID, await sha256Hex(DEMO_SHARE_TOKEN), 'Demo link', '[]', Date.now()],
  )
  const analytik = createAnalytik({
    storage,
    admin: { verify: () => Promise.resolve(true) },
    privacy: { mode: 'strict' },
    basePath: API_BASE,
    debug: local,
    searchConsole: {
      clientId: 'demo',
      clientSecret: 'demo',
      // Nothing secret is stored: the token the mock hands out is the word "demo".
      secret: 'the-public-demo-has-nothing-to-protect',
      fetch: googleMock,
    },
    // The demo is read-only and not meant to be updated.
    updateCheck: false,
  })
  await linkSearchConsole(analytik.app)
  return {
    handle: (request) => Promise.resolve(analytik.app.fetch(request)),
    simulator: createSimulator({ analytik, siteId: SITE_ID, origin: `https://${DOMAIN}` }),
  }
}

const instances = new Map<boolean, ReturnType<typeof boot>>()

const serve = async (request: Request, local: boolean): Promise<Response> => {
  let ready = instances.get(local)
  if (!ready) {
    ready = boot(local).catch((error: unknown) => {
      instances.delete(local)
      throw error
    })
    instances.set(local, ready)
  }
  const demo = await ready
  demo.simulator.touch()
  return demo.handle(request)
}

/** The public demo: read-only apart from the tracker and login. */
export const handle: Handle = async (request) => {
  const { pathname } = new URL(request.url)
  if (!isAllowed(request.method, pathname)) {
    return Response.json({ error: readOnlyMessage(request.method, pathname) }, { status: 403 })
  }
  return serve(request, false)
}

/** There is no Google behind the mock, so its consent page is skipped: the browser goes straight to the callback. */
const skipConsent = async (request: Request, response: Response): Promise<Response> => {
  const { pathname, origin } = new URL(request.url)
  if (request.method !== 'POST' || !pathname.endsWith('/search-console/connect') || !response.ok) return response
  const { url } = (await response.json()) as { url: string }
  const state = new URL(url).searchParams.get('state') ?? ''
  return Response.json({ url: `${origin}${API_BASE}/search-console/callback?code=demo&state=${state}` })
}

/** The dev server's demo: every write allowed and the debug tools on, for trying settings and test data. */
export const localHandle: Handle = async (request) => skipConsent(request, await serve(request.clone(), true))
