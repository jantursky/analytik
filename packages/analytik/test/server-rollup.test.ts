import { afterEach, describe, expect, it } from 'vitest'

import type { Rollup, Site } from '../src/shared/types'
import { DAY } from '../src/shared/time'
import { storageKinds } from './helpers/databases'
import { PASSWORD, type TestServer, testServer } from './helpers/server'

describe.each(storageKinds())('all sites added up on %s', (kind) => {
  let server: TestServer
  let sites: Site[] = []

  afterEach(async () => {
    await server.close()
  })

  /** Three sites with 1, 2 and 3 visitors; each visitor views two pages. */
  const open = async (options: Parameters<typeof testServer>[1] = {}) => {
    server = await testServer(kind, options)
    sites = []
    for (const [n, domain] of ['a.test', 'b.test', 'c.test'].entries()) {
      const { site } = await server.createSite({ domain, name: domain })
      sites.push(site)
      for (let i = 0; i <= n; i++) {
        for (const path of ['/', '/more']) await visit(site, `203.0.113.${i + 1}`, path)
      }
    }
    server.advance(1000)
  }
  const visit = (site: Site, ip: string, path = '/') =>
    server.event(
      { w: site.id, t: 'pageview', u: `https://${site.domain}${path}` },
      { 'cf-connecting-ip': ip, origin: `https://${site.domain}` },
    )
  const key = async (siteIds: string[]) => {
    const { secret } = await server.adminJson<{ secret: string }>('/api-keys', {
      method: 'POST',
      json: { label: 'rollup', scope: 'read', siteIds, password: PASSWORD },
    })
    return () => server.request('/rollup', { headers: { authorization: `Bearer ${secret}` } })
  }

  it('totals every site, with what each contributes', async () => {
    await open()
    const all = await server.adminJson<Rollup>('/rollup')
    expect(all).toMatchObject({ visitors: 6, pageviews: 12 })
    expect(all.sites).toEqual(sites.map((site, n) => ({ siteId: site.id, visitors: n + 1, pageviews: (n + 1) * 2 })))
    const before = await server.adminJson<Rollup>(
      `/rollup?to=${new Date(server.now - DAY).toISOString()}&from=2026-01-01`,
    )
    expect(before).toMatchObject({ visitors: 0, pageviews: 0 })
    expect((await server.admin('/rollup?from=nonsense')).status).toBe(400)
    expect((await server.admin('/rollup?from=2026-02-01&to=2026-01-01')).status).toBe(400)
  })

  it('gives a key limited to some sites only those, from its own cache entry', async () => {
    await open({ statsCache: { ttlMs: 60_000 } })
    const limited = await key([sites[0]!.id, sites[1]!.id])
    expect((await server.adminJson<Rollup>('/rollup')).visitors).toBe(6)
    const own = (await (await limited()).json()) as Rollup
    expect(own).toMatchObject({ visitors: 3, pageviews: 6 })
    expect(own.sites.map((row) => row.siteId)).toEqual([sites[0]!.id, sites[1]!.id])
    await visit(sites[0]!, '198.51.100.1')
    // Answered from the cache until it is stale.
    expect(await server.adminJson<Rollup>('/rollup')).toMatchObject({ visitors: 6 })
    server.advance(61_000)
    expect(await server.adminJson<Rollup>('/rollup')).toMatchObject({ visitors: 7 })
  })

  it('is closed to share links and to anyone without a login', async () => {
    await open()
    const shared = await server.adminJson<Site>(`/sites/${sites[0]!.id}`, {
      method: 'PATCH',
      json: { shareToken: true },
    })
    const through = await server.request('/rollup', { headers: { 'x-analytik-share': shared.shareToken! } })
    expect(through.status).toBe(401)
    expect((await server.request('/rollup')).status).toBe(401)
  })
})
