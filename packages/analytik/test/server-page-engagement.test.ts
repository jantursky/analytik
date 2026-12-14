import { afterEach, describe, expect, it } from 'vitest'

import type { BreakdownRow } from '../src/shared/types'
import { storageKinds } from './helpers/databases'
import { type TestServer, testServer } from './helpers/server'

const RANGE = 'from=2026-03-16&to=2026-03-16&tz=UTC'

describe.each(storageKinds())('time on page and scroll depth on %s', (kind) => {
  let server: TestServer
  afterEach(() => server.close())

  it('averages the time between page views and the time to the last ping, and the scroll depth', async () => {
    server = await testServer(kind)
    const siteId = (await server.createSite({ privacyMode: 'persistent' })).site.id
    const send = (id: string, type: string, path: string, extra: Record<string, unknown> = {}) =>
      server.event({
        w: siteId,
        t: type,
        u: `https://example.com${path}`,
        m: 'persistent',
        vid: `visitor-${id}`,
        sid: `session-${id}`,
        ...extra,
      })
    // Visit one reads /a for 30 s, then /b. Visit two reads /a for 90 s, then /b and is pinged 20 s later.
    await send('1', 'pageview', '/a')
    await send('1', 'goal', '/a', { n: 'scroll', p: { depth: '50' } })
    server.advance(30_000)
    await send('1', 'pageview', '/b')
    await send('2', 'pageview', '/a')
    await send('2', 'goal', '/a', { n: 'scroll', p: { depth: '100' } })
    server.advance(90_000)
    await send('2', 'pageview', '/b')
    server.advance(20_000)
    await send('2', 'ping', '/b', { d: 20_000 })

    const rows = await server.adminJson<BreakdownRow[]>(`/sites/${siteId}/breakdown?${RANGE}&dimension=page`)
    const byKey = Object.fromEntries(rows.map((row) => [row.key, row]))
    expect(byKey['/a']).toMatchObject({ avgTimeOnPage: 60, avgScrollDepth: 75 })
    // /b: visit one never pinged and left no time, visit two has the 20 s until its ping.
    expect(byKey['/b']?.avgTimeOnPage).toBe(20)
    expect(byKey['/b']).not.toHaveProperty('avgScrollDepth')
  })

  it('leaves the fields out when there is nothing to average, and for other dimensions', async () => {
    server = await testServer(kind)
    const siteId = (await server.createSite({ privacyMode: 'persistent' })).site.id
    await server.event({
      w: siteId,
      t: 'pageview',
      u: 'https://example.com/only',
      m: 'persistent',
      vid: 'visitor-1',
      sid: 'session-1',
    })
    const [page] = await server.adminJson<BreakdownRow[]>(`/sites/${siteId}/breakdown?${RANGE}&dimension=page`)
    expect(page).toBeDefined()
    expect(page).not.toHaveProperty('avgTimeOnPage')
    expect(page).not.toHaveProperty('avgScrollDepth')
    const [country] = await server.adminJson<BreakdownRow[]>(`/sites/${siteId}/breakdown?${RANGE}&dimension=browser`)
    expect(country).not.toHaveProperty('avgTimeOnPage')
  })

  it('measures more pages than one statement can bind', async () => {
    server = await testServer(kind)
    const siteId = (await server.createSite({ privacyMode: 'persistent' })).site.id
    // 120 one-page visits, each pinged 10 s later, and one scroll on the last page.
    for (let index = 0; index < 120; index++) {
      const visit = { w: siteId, m: 'persistent', vid: `visitor-${index}`, sid: `session-${index}` }
      const u = `https://example.com/page-${index}`
      await server.event({ ...visit, t: 'pageview', u })
      if (index === 119) await server.event({ ...visit, t: 'goal', u, n: 'scroll', p: { depth: '40' } })
      server.advance(10_000)
      await server.event({ ...visit, t: 'ping', u, d: 10_000 })
    }
    const rows = await server.adminJson<BreakdownRow[]>(`/sites/${siteId}/breakdown?${RANGE}&dimension=page&limit=500`)
    expect(rows).toHaveLength(120)
    expect(rows.every((row) => row.avgTimeOnPage === 10)).toBe(true)
    expect(rows.find((row) => row.key === '/page-119')).toMatchObject({ avgScrollDepth: 40 })
  })
})
