import { PROXY_GEO, clientIpFrom, geoFromRequest } from './request'
import type { TrustProxy } from './types'

export interface ProxyOptions {
  /** The analytik API the events go to, with its base path: `https://stats.example.com/api`. */
  target: string
  /**
   * Where the visitor's address comes from on the platform that runs the proxy, as for `createAnalytik({ trustProxy })`.
   * Default `auto`. The address is sent on in `X-Forwarded-For`, so the analytik server needs `trustProxy: 'forwarded'`.
   */
  trustProxy?: TrustProxy
  /** Your own address lookup; overrides `trustProxy`. */
  clientIp?: (request: Request) => string | null
  /** Replaces `fetch`, e.g. to add a header or a timeout. */
  fetch?: typeof fetch
}

/** What a tracker sends is a few hundred bytes; the server refuses more than this too. */
const MAX_BODY = 8 * 1024
/** Request headers worth passing on: the browser, the privacy signals and the edge's location headers. */
const FORWARDED = [
  'content-type',
  'user-agent',
  'origin',
  'dnt',
  'sec-gpc',
  'cf-ipcountry',
  'x-vercel-ip-country',
  'x-vercel-ip-country-region',
  'x-vercel-ip-city',
  'x-vercel-ip-latitude',
  'x-vercel-ip-longitude',
]
/** Response headers worth passing back. */
const RETURNED = [
  'content-type',
  'retry-after',
  'access-control-allow-origin',
  'access-control-allow-methods',
  'access-control-max-age',
]

const json = (status: number, error: string, code: string): Response =>
  new Response(JSON.stringify({ error, code }), { status, headers: { 'content-type': 'application/json' } })

/**
 * A handler for a route on your own domain (`/stats/event`, `/stats/attribution`) that passes tracker requests on to
 * the analytik server. Blockers match third-party hosts, so the tracker keeps working, and the visitor's address and
 * browser and location reach the server, so they are the visitor's and not the proxy's. Mount it in any framework that
 * hands you a `Request`.
 */
export function createProxyHandler(options: ProxyOptions): (request: Request) => Promise<Response> {
  const target = options.target.replace(/\/+$/, '')
  const send = options.fetch ?? ((input, init) => fetch(input, init))
  const addressOf = options.clientIp ?? ((request: Request) => clientIpFrom(request, options.trustProxy ?? 'auto'))

  return async (request) => {
    const route = /\/(event|attribution)\/?$/.exec(new URL(request.url).pathname)?.[1]
    if (!route) return json(404, 'not found', 'not_found')
    if (request.method !== 'POST' && request.method !== 'OPTIONS')
      return json(405, 'method not allowed', 'invalid_request')

    const headers = new Headers()
    for (const name of FORWARDED) {
      const value = request.headers.get(name)
      if (value) headers.set(name, value)
    }
    // Replaces whatever the browser sent: the server reads the last address, and only this one is known to be real.
    const ip = addressOf(request)
    if (ip) headers.set('x-forwarded-for', ip)
    // Always sent, so the server never takes the proxy's own location for the visitor's.
    headers.set(PROXY_GEO, encodeURIComponent(JSON.stringify(geoFromRequest(request))))

    let body: ArrayBuffer | undefined
    if (request.method === 'POST') {
      if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY)
        return json(413, 'payload too large', 'payload_too_large')
      body = await request.arrayBuffer()
      if (body.byteLength > MAX_BODY) return json(413, 'payload too large', 'payload_too_large')
    }

    let upstream: Response
    try {
      upstream = await send(`${target}/${route}`, { method: request.method, headers, body })
    } catch {
      return json(502, 'the analytics server did not answer', 'bad_gateway')
    }
    const returned = new Headers()
    for (const name of RETURNED) {
      const value = upstream.headers.get(name)
      if (value) returned.set(name, value)
    }
    return new Response(upstream.status === 204 || upstream.status === 202 ? null : upstream.body, {
      status: upstream.status,
      headers: returned,
    })
  }
}
