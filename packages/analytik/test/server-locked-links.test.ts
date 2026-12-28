import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { SHARED_ROUTES } from '../src/server/share'
import type { Funnel, ShareLink, Site } from '../src/shared/types'
import { storageKinds } from './helpers/databases'
import { type TestServer, testServer } from './helpers/server'

const DAY = 'from=2026-03-16&to=2026-03-16'

describe.each(storageKinds())('locked share links on %s', (kind) => {
  let server: TestServer
  let site: Site
  let funnel: Funnel
  let token: string

  const link = async (body: Record<string, unknown>) =>
    server.adminJson<{ link: ShareLink; token: string }>(`/sites/${site.id}/share-links`, {
      method: 'POST',
      json: body,
    })
  const shared = (path: string, query = '', as = token) =>
    server.request(`/sites/${site.id}${path}?${DAY}${query}`, { headers: { 'x-analytik-share': as } })
  const json = async (path: string, query = '') => {
    const response = await shared(path, query)
    expect(response.status, path).toBe(200)
    return (await response.json()) as never
  }

  // One visit under /blog from SK and one elsewhere from CZ.
  beforeAll(async () => {
    server = await testServer(kind)
    site = (await server.createSite({ privacyMode: 'persistent' })).site
    for (const [vid, country, path, name] of [
      ['blog', 'SK', '/blog/post', 'read'],
      ['shop', 'CZ', '/shop', 'buy'],
    ] as const) {
      const send = (extra: Record<string, unknown>) =>
        server.event(
          {
            w: site.id,
            u: `https://example.com${path}`,
            m: 'persistent',
            vid: `visitor-${vid}`,
            sid: `session-${vid}`,
            ...extra,
          },
          { 'cf-ipcountry': country },
        )
      await send({ t: 'pageview' })
      await send({ t: 'goal', n: name, p: { kind: vid } })
    }
    funnel = await server.adminJson<Funnel>(`/sites/${site.id}/funnels`, {
      method: 'POST',
      json: {
        name: 'f',
        steps: [
          { type: 'page', match: '/*' },
          { type: 'page', match: '/x' },
        ],
      },
    })
    token = (await link({ filter: { page: '/blog*' } })).token
  })
  afterAll(() => server.close())

  interface Answer {
    visitors: { value: number }
    online: number
    total: number
    items: unknown[]
    recent: unknown[]
    steps: { visitors: number }[]
  }

  /** For each route: a request, and how many visits its answer shows. */
  const READS: Record<string, { path: () => string; query?: string; visits: (answer: never) => number }> = {
    overview: { path: () => '/overview', visits: (a: Answer) => a.visitors.value },
    timeseries: {
      path: () => '/timeseries',
      visits: (a: { visitors: number }[]) => a.reduce((sum, point) => sum + point.visitors, 0),
    },
    breakdown: { path: () => '/breakdown', query: '&dimension=country', visits: (a: unknown[]) => a.length },
    properties: {
      path: () => '/properties',
      query: '&name=read&key=kind',
      visits: (a: { values: unknown[] }) => a.values.length,
    },
    realtime: { path: () => '/realtime', visits: (a: Answer) => a.online },
    sessions: { path: () => '/sessions', visits: (a: Answer) => a.items.length },
    events: { path: () => '/events', query: '&type=pageview', visits: (a: Answer) => a.items.length },
    'event-log': { path: () => '/event-log', query: '&type=pageview', visits: (a: Answer) => a.items.length },
    funnels: { path: () => `/funnels/${funnel.id}`, visits: (a: Answer) => a.steps[0]?.visitors ?? 0 },
  }
  /** Routes that hold no visit data, and the ones a locked link is refused. */
  const NO_VISITS = ['shared', 'favicon']
  const REFUSED = ['bots']

  it('states for every shared route whether the lock applies to it', () => {
    const applies = Object.entries(SHARED_ROUTES).filter(([, lock]) => lock === 'applies')
    expect(applies.map(([name]) => name).sort()).toEqual([...Object.keys(READS), ...NO_VISITS].sort())
    const refuses = Object.keys(SHARED_ROUTES).filter((name) => !applies.some(([n]) => n === name))
    expect(refuses).toEqual(REFUSED)
  })

  it.each(Object.keys(READS))('limits %s to the locked visits, whatever the viewer asks', async (name) => {
    const read = READS[name]!
    const visits = async (query = '') => read.visits(await json(read.path(), (read.query ?? '') + query))
    expect(await visits()).toBe(1)
    // The live view takes no filters of its own.
    if (name === 'realtime') return
    expect(await visits('&country=SK')).toBe(1)
    expect(await visits('&country=CZ')).toBe(0)
    // The same key as the lock narrows further and cannot replace it.
    expect(await visits('&page=/shop')).toBe(0)
  })

  it('lists only events of locked visits in the live view', async () => {
    const realtime = (await json('/realtime')) as unknown as Answer
    expect(realtime.recent).toHaveLength(2)
  })

  it('refuses what cannot be filtered and leaves it out of the views', async () => {
    expect((await shared('/bots')).status).toBe(403)
    const info = (await json('/shared')) as unknown as { views: string[]; filter: unknown }
    expect(info.views).not.toContain('bots')
    expect(info.views).toContain('pages')
    expect(info.filter).toEqual({ page: '/blog*' })
  })

  it('locks to a country against a request for another', async () => {
    const { token: sk } = await link({ filter: { country: 'SK' } })
    const read = async (query: string) => (await (await shared('/overview', query, sk)).json()) as Answer
    expect((await read('')).visitors.value).toBe(1)
    expect((await read('&country=CZ')).visitors.value).toBe(0)
  })

  it('keeps a link without a filter as it was, and lists the filter of a locked one', async () => {
    const open = await link({ filter: {} })
    expect(open.link).not.toHaveProperty('filter')
    expect((await shared('/bots', '', open.token)).status).toBe(200)
    const links = await server.adminJson<ShareLink[]>(`/sites/${site.id}/share-links`)
    expect(links.map((l) => l.filter).filter(Boolean)).toContainEqual({ page: '/blog*' })
  })

  it('refuses a filter it cannot apply', async () => {
    for (const filter of [{ nope: 'x' }, { page: 5 }, ['page'], 'page', { page: 'a|'.repeat(30) }]) {
      const response = await server.admin(`/sites/${site.id}/share-links`, { method: 'POST', json: { filter } })
      expect(response.status, JSON.stringify(filter)).toBe(400)
    }
  })

  it('opens nothing through a link whose stored filter is damaged', async () => {
    const made = await link({ filter: { country: 'SK' } })
    await server.context.storage.run('UPDATE share_links SET filter = ? WHERE id = ?', ['{', made.link.id])
    expect((await shared('/overview', '', made.token)).status).toBe(401)
  })
})
