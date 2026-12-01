import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { parseFilterValue } from '../src/server/stats/query'
import type { Overview, Site } from '../src/shared/types'
import { storageKinds } from './helpers/databases'
import { type TestServer, testServer } from './helpers/server'

const RANGE = 'from=2026-03-16&to=2026-03-16&tz=UTC'

describe('filter values', () => {
  it('split on | and turn around with a leading !', () => {
    expect(parseFilterValue('DE')).toEqual(['DE'])
    expect(parseFilterValue('DE|AT')).toEqual(['DE', 'AT'])
    expect(parseFilterValue('!Direct')).toEqual(['!Direct'])
    expect(parseFilterValue('!DE|AT')).toEqual(['!DE', '!AT'])
    expect(parseFilterValue('')).toEqual([''])
  })
})

describe.each(storageKinds())('filter operators on %s', (kind) => {
  let server: TestServer
  let site: Site

  const sessions = async (query: string) =>
    (await server.adminJson<Overview>(`/sites/${site.id}/overview?${RANGE}&${query}`)).sessions.value

  beforeAll(async () => {
    server = await testServer(kind)
    site = (await server.createSite({ privacyMode: 'persistent' })).site
    const visit = (n: number, path: string, referrer?: string, host = 'example.com') =>
      server.event({
        w: site.id,
        t: 'pageview',
        u: `https://${host}${path}`,
        ...(referrer && { r: referrer }),
        m: 'persistent',
        vid: `visitor-000${n}`,
        sid: `session-000${n}`,
      })
    await visit(1, '/blog/a', 'https://www.google.com/')
    await visit(2, '/docs/start')
    await visit(3, '/blog/b', 'https://www.google.com/')
    await server.event({
      w: site.id,
      t: 'goal',
      n: 'signup',
      u: 'https://example.com/blog/b',
      p: { plan: 'pro' },
      m: 'persistent',
      vid: 'visitor-0003',
      sid: 'session-0003',
    })
    await visit(4, '/docs/api', 'https://news.example.org/post', 'blog.example.com')
  })

  afterAll(() => server.close())

  it('keeps matching exactly, by prefix and by several values', async () => {
    expect(await sessions('channel=Direct')).toBe(1)
    expect(await sessions('page=/blog/*')).toBe(2)
    expect(await sessions('page=/docs/start|/blog/a')).toBe(2)
    expect(await sessions('page=/docs/start&page=/blog/a')).toBe(2)
  })

  it('excludes with a leading !, counting visits with no value as not matching', async () => {
    expect(await sessions('channel=!Direct')).toBe(3)
    expect(await sessions('source=!Google')).toBe(2)
    expect(await sessions('source=!Google|news.example.org')).toBe(1)
    expect(await sessions('referrer=')).toBe(1)
    expect(await sessions('referrer=!')).toBe(3)
  })

  it('excludes pages and goals a visit does not have', async () => {
    expect(await sessions('page=!/blog/*')).toBe(2)
    expect(await sessions('goal=!signup')).toBe(3)
    expect(await sessions('prop:plan=!pro')).toBe(3)
    expect(await sessions('prop:plan=pro')).toBe(1)
  })

  it('matches text anywhere in the value with * on both sides', async () => {
    expect(await sessions('page=*docs*')).toBe(2)
    expect(await sessions('page=*blog*')).toBe(2)
    expect(await sessions('page=!*docs*')).toBe(2)
    expect(await sessions('page=*DOCS*')).toBe(0)
  })

  it('breaks down and filters by hostname', async () => {
    const rows = await server.adminJson<{ key: string | null; visitors: number }[]>(
      `/sites/${site.id}/breakdown?${RANGE}&dimension=hostname`,
    )
    expect(rows.map((row) => [row.key, row.visitors]).sort()).toEqual([
      ['blog.example.com', 1],
      ['example.com', 3],
    ])
    expect(await sessions('hostname=blog.example.com')).toBe(1)
    expect(await sessions('hostname=!blog.example.com')).toBe(3)
  })

  it('combines different dimensions with and', async () => {
    expect(await sessions('page=*docs*&source=!Google')).toBe(2)
    expect(await sessions('page=*blog*&source=!Google')).toBe(0)
  })

  it('answers 200 for parameters that are not filters and 400 for a bad filter key in code', async () => {
    expect(await sessions('contry=DE')).toBe(4)
    const { stats } = server.analytik
    await expect(
      stats.overview(site.id, {
        from: Date.UTC(2026, 2, 16),
        to: Date.UTC(2026, 2, 17),
        filters: { contry: 'DE' },
      }),
    ).rejects.toMatchObject({ code: 'invalid_filter', status: 400 })
    expect(
      (
        await stats.overview(site.id, {
          from: Date.UTC(2026, 2, 16),
          to: Date.UTC(2026, 2, 17),
          filters: { source: '!Google' },
        })
      ).sessions.value,
    ).toBe(2)
  })
})
