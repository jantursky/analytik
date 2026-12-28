import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { BreakdownRow, FunnelResult, Site, TargetsResult } from '../src/shared/types'
import { storageKinds } from './helpers/databases'
import { type TestServer, testServer } from './helpers/server'

const START = Date.parse('2026-03-20T12:00:00Z')
const RANGE = 'from=2026-03-01&to=2026-03-20'

describe.each(storageKinds())('page goals on %s', (kind) => {
  let server: TestServer
  let site: Site

  beforeEach(async () => {
    server = await testServer(kind)
    server.now = START
    site = (await server.createSite({ privacyMode: 'persistent' })).site
  })

  afterEach(async () => {
    await server.close()
  })

  const view = (visitor: string, path: string) =>
    server.event({
      w: site.id,
      t: 'pageview',
      u: `https://example.com${path}`,
      m: 'persistent',
      vid: `visitor-${visitor}`,
      sid: `session-${visitor}`,
    })
  const goal = (visitor: string, name: string) =>
    server.event({
      w: site.id,
      t: 'goal',
      n: name,
      u: 'https://example.com/',
      m: 'persistent',
      vid: `visitor-${visitor}`,
      sid: `session-${visitor}`,
    })
  const define = (pageGoals: unknown) => server.admin(`/sites/${site.id}`, { method: 'PATCH', json: { pageGoals } })
  const goals = async (filter = ''): Promise<Record<string, [number, number]>> => {
    const rows = await server.adminJson<BreakdownRow[]>(`/sites/${site.id}/breakdown?dimension=goal&${RANGE}${filter}`)
    return Object.fromEntries(rows.map((row) => [row.key, [row.visitors, row.pageviews]]))
  }
  const visitors = async (filter: string): Promise<number> => {
    const rows = await server.adminJson<BreakdownRow[]>(`/sites/${site.id}/breakdown?dimension=page&${RANGE}${filter}`)
    return rows.find((row) => row.key === '/')?.visitors ?? 0
  }

  it('counts past visits, a prefix, and one goal for a shared name, until removed', async () => {
    await view('a', '/')
    await view('a', '/thank-you')
    await goal('a', 'Purchase')
    await view('b', '/')
    await view('b', '/thank-you')
    await view('c', '/')
    await view('c', '/docs/start')
    await goal('c', 'signup')
    expect(await goals()).toEqual({ Purchase: [1, 1], signup: [1, 1] })

    await define([
      { name: 'Purchase', path: '/thank-you' },
      { name: 'Read the docs', path: '/docs/*' },
      { name: 'Also docs', path: '/docs/start' },
    ])
    // The visitor with both the event and the page counts once; the events themselves are all counted.
    expect(await goals()).toEqual({ Purchase: [2, 3], signup: [1, 1], 'Read the docs': [1, 1], 'Also docs': [1, 1] })
    expect(await visitors('&goal=Purchase')).toBe(2)
    expect(await visitors('&goal=Read*')).toBe(1)
    expect(await visitors('&goal=!Purchase')).toBe(1)
    expect(await goals('&country=ZZ')).toEqual({})

    await define([])
    expect(await goals()).toEqual({ Purchase: [1, 1], signup: [1, 1] })
    expect(await visitors('&goal=Purchase')).toBe(1)
  })

  it('is a goal for targets and funnel steps', async () => {
    await define([{ name: 'Purchase', path: '/thank-you' }])
    await server.admin(`/sites/${site.id}`, {
      method: 'PATCH',
      json: { targets: [{ goal: 'Purchase', target: 100, period: 'month' }] },
    })
    await view('a', '/')
    await view('a', '/thank-you')
    await view('b', '/thank-you')
    const { targets } = await server.adminJson<TargetsResult>(`/sites/${site.id}/targets`)
    expect(targets[0]?.count).toBe(2)

    const funnel = await server.adminJson<{ id: string }>(`/sites/${site.id}/funnels`, {
      method: 'POST',
      json: {
        name: 'Buy',
        steps: [
          { type: 'page', match: '/' },
          { type: 'goal', match: 'Purchase' },
        ],
      },
    })
    const result = await server.adminJson<FunnelResult>(`/sites/${site.id}/funnels/${funnel.id}?${RANGE}`)
    expect(result.steps.map((step) => step.visitors)).toEqual([1, 1])
  })

  it('binds fewer values than D1 allows with twenty goals and filters', async () => {
    await define(Array.from({ length: 20 }, (_, i) => ({ name: `goal ${i}`, path: i % 2 ? `/p${i}` : `/p${i}/*` })))
    await view('a', '/p1')
    const filter = '&channel=Direct&device=Desktop&browser=Chrome&goal=goal*&page=/p1'
    expect(await goals(filter)).toEqual({ 'goal 1': [1, 1] })
  })
})
