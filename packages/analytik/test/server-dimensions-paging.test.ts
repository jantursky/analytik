import { afterEach, describe, expect, it } from 'vitest'

import { screenBucket } from '../src/server/ingest'
import type { BreakdownRow } from '../src/shared/types'
import { storageKinds } from './helpers/databases'
import { type TestServer, testServer } from './helpers/server'

const RANGE = 'from=2026-03-16&to=2026-03-16&tz=UTC'

describe('screenBucket', () => {
  it.each([
    [undefined, null],
    [0, null],
    [390, 'xs'],
    [575, 'xs'],
    [576, 'sm'],
    [800, 'md'],
    [1280, 'lg'],
    [1400, 'xl'],
    [3840, 'xl'],
  ])('puts %s px in %s', (width, bucket) => {
    expect(screenBucket(width)).toBe(bucket)
  })
})

describe.each(storageKinds())('language and screen dimensions, paging on %s', (kind) => {
  let server: TestServer
  afterEach(() => server.close())

  const visit = (siteId: string, id: string, extra: Record<string, unknown>, path = '/') =>
    server.event({
      w: siteId,
      t: 'pageview',
      u: `https://example.com${path}`,
      m: 'persistent',
      vid: `visitor-${id}`,
      sid: `session-${id}`,
      ...extra,
    })

  it('groups sessions by language and screen size, with old sessions as unknown', async () => {
    server = await testServer(kind)
    const siteId = (await server.createSite({ privacyMode: 'persistent' })).site.id
    await visit(siteId, '1', { lg: 'de', sw: 390 })
    await visit(siteId, '2', { lg: 'de', sw: 1920 })
    await visit(siteId, '3', { lg: 'EN', sw: 1920 })
    await visit(siteId, '4', { lg: 'not a language', sw: 'wide' })

    // Rows of equal size come in a different order on each database, so compare them sorted.
    const rows = async (dimension: string) =>
      (await server.adminJson<BreakdownRow[]>(`/sites/${siteId}/breakdown?${RANGE}&dimension=${dimension}`))
        .map((row) => `${row.key || 'unknown'}:${row.visitors}`)
        .sort()
    expect(await rows('language')).toEqual(['de:2', 'en:1', 'unknown:1'])
    expect(await rows('screen')).toEqual(['unknown:1', 'xl:2', 'xs:1'])
    const filtered = await server.adminJson<{ visitors: { value: number } }>(
      `/sites/${siteId}/overview?${RANGE}&language=de&screen=xs`,
    )
    expect(filtered.visitors.value).toBe(1)
  })

  it('pages a breakdown with offset and reports the total in a header', async () => {
    server = await testServer(kind)
    const siteId = (await server.createSite({ privacyMode: 'persistent' })).site.id
    for (let i = 0; i < 5; i++) await visit(siteId, String(i), {}, `/page-${i}`)
    const page = (query: string) => server.admin(`/sites/${siteId}/breakdown?${RANGE}&dimension=page&${query}`)

    const all = (await (await page('limit=100')).json()) as BreakdownRow[]
    const second = await page('limit=2&offset=2')
    expect(((await second.json()) as BreakdownRow[]).map((row) => row.key)).toEqual(
      all.slice(2, 4).map((row) => row.key),
    )
    expect(second.headers.get('x-total-count')).toBe('5')
    const past = await page('limit=2&offset=50')
    expect(await past.json()).toEqual([])
    expect(past.headers.get('x-total-count')).toBe('5')
    expect((await page('limit=2')).headers.get('x-total-count')).toBeNull()
    expect(
      (await server.admin(`/sites/${siteId}/breakdown?${RANGE}&dimension=country&offset=1`)).headers.get(
        'x-total-count',
      ),
    ).toBe('1')
    expect((await page('offset=-1')).status).toBe(400)
    expect((await page('offset=x')).status).toBe(400)
  })
})
