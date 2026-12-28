import { afterEach, describe, expect, it } from 'vitest'

import { createAnalytik, createProxyHandler } from '../src/server'
import { CHROME, PASSWORD, type TestServer, testServer } from './helpers/server'

let server: TestServer
afterEach(() => server.close())

const TARGET = 'https://analytics.example.com/api'
const viaServer =
  (calls: Request[] = []) =>
  async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init)
    calls.push(request)
    return await server.analytik.app.fetch(request)
  }

describe('createProxyHandler', () => {
  it('passes events on with the visitor address, so the visitor id is the visitor’s', async () => {
    server = await testServer('memory', { trustProxy: 'forwarded' })
    const { site } = await server.createSite()
    const calls: Request[] = []
    const proxy = createProxyHandler({ target: TARGET, trustProxy: 'cloudflare', fetch: viaServer(calls) })
    const event = { w: site.id, t: 'pageview', u: 'https://example.com/' }

    const response = await proxy(
      new Request('https://example.com/stats/event', {
        method: 'POST',
        headers: {
          'content-type': 'text/plain',
          'user-agent': CHROME,
          origin: 'https://example.com',
          'cf-connecting-ip': '203.0.113.50',
          // A browser can send this itself; the proxy replaces it.
          'x-forwarded-for': '198.51.100.1',
          cookie: 'secret=1',
        },
        body: JSON.stringify(event),
      }),
    )
    expect(response.status).toBe(202)
    expect(calls[0]?.url).toBe(`${TARGET}/event`)
    expect(calls[0]?.headers.get('x-forwarded-for')).toBe('203.0.113.50')
    expect(calls[0]?.headers.get('cookie')).toBeNull()

    // The same visitor, sent straight to the server, is the same visitor.
    await server.event(event, { 'x-forwarded-for': '203.0.113.50' })
    expect(await server.rows('SELECT id FROM sessions')).toHaveLength(1)
  })

  it('passes on the visitor’s location, which a server behind a trusted proxy stores', async () => {
    server = await testServer('memory', { trustProxy: 'forwarded' })
    const { site } = await server.createSite()
    // The server sits on Cloudflare, so its own headers describe the proxy, in the United States.
    const fromUnitedStates = async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init)
      request.headers.set('cf-ipcountry', 'US')
      return await server.analytik.app.fetch(request)
    }
    const proxy = createProxyHandler({ target: TARGET, trustProxy: 'cloudflare', fetch: fromUnitedStates })
    const visit = (ip: string, headers: Record<string, string>) =>
      proxy(
        new Request('https://example.com/stats/event', {
          method: 'POST',
          headers: { 'user-agent': CHROME, origin: 'https://example.com', 'cf-connecting-ip': ip, ...headers },
          body: JSON.stringify({ w: site.id, t: 'pageview', u: 'https://example.com/' }),
        }),
      )
    const countries = async () =>
      (await server.rows<{ country: string | null }>('SELECT country FROM sessions ORDER BY visitor_id')).map(
        (row) => row.country,
      )
    await visit('203.0.113.1', { 'cf-ipcountry': 'SK' })
    expect(await countries()).toEqual(['SK'])
    await server.storage.run('DELETE FROM sessions')
    await visit('203.0.113.2', {})
    expect(await countries()).toEqual([null])
    await server.storage.run('DELETE FROM sessions')
    // A location the browser states itself is replaced.
    await visit('203.0.113.3', { 'x-analytik-geo': encodeURIComponent('{"country":"DE"}'), 'cf-ipcountry': 'SK' })
    expect(await countries()).toEqual(['SK'])
  })

  it('ignores a stated location when the server does not trust a proxy', async () => {
    server = await testServer('memory', { trustProxy: 'cloudflare' })
    const { site } = await server.createSite()
    await server.event(
      { w: site.id, t: 'pageview', u: 'https://example.com/' },
      { 'x-analytik-geo': encodeURIComponent('{"country":"DE"}'), 'cf-ipcountry': 'SK' },
    )
    expect(await server.rows('SELECT country FROM sessions')).toEqual([{ country: 'SK' }])
  })

  it('answers the preflight, keeps the server’s status and refuses other paths, methods and big bodies', async () => {
    server = await testServer('memory', { trustProxy: 'forwarded' })
    const { site } = await server.createSite()
    const proxy = createProxyHandler({ target: `${TARGET}/`, fetch: viaServer() })
    const preflight = await proxy(
      new Request('https://example.com/s/event', { method: 'OPTIONS', headers: { origin: 'https://example.com' } }),
    )
    expect(preflight.status).toBeLessThan(300)
    expect(preflight.headers.get('access-control-allow-origin')).toBe('*')

    const post = (path: string, body: string, method = 'POST') =>
      proxy(new Request(`https://example.com${path}`, { method, ...(method === 'POST' && { body }) }))
    expect((await post('/s/event', '{}')).status).toBe(400)
    expect((await post('/s/other', '{}')).status).toBe(404)
    expect((await post('/s/event', '', 'GET')).status).toBe(405)
    expect((await post('/s/event', 'x'.repeat(9000))).status).toBe(413)
    const attribution = await post('/s/attribution', JSON.stringify({ w: site.id }))
    expect(attribution.status).toBe(200)
    expect(await attribution.json()).toHaveProperty('visitorId')
  })

  it('answers 502 when the server cannot be reached', async () => {
    server = await testServer('memory')
    const proxy = createProxyHandler({
      target: TARGET,
      fetch: () => Promise.reject(new Error('down')),
    })
    const response = await proxy(new Request('https://example.com/s/event', { method: 'POST', body: '{}' }))
    expect(response.status).toBe(502)
    expect(await response.json()).toMatchObject({ code: 'bad_gateway' })
  })

  it('moves every route under a chosen prefix with basePath', async () => {
    server = await testServer('memory')
    const { site } = await server.createSite()
    const moved = createAnalytik({
      storage: server.storage,
      admin: { password: PASSWORD, secret: 'analytik-testing-secret-0123456789abcdef' },
      basePath: '/m',
    })
    const send = (path: string) =>
      moved.app.request(`https://analytics.example.com${path}`, {
        method: 'POST',
        headers: { 'user-agent': CHROME, origin: 'https://example.com' },
        body: JSON.stringify({ w: site.id, t: 'pageview', u: 'https://example.com/' }),
      })
    expect((await send('/m/event')).status).toBe(202)
    expect((await send('/api/event')).status).toBe(404)
  })
})
