import { afterEach, describe, expect, it } from 'vitest'

import type { BreakdownRow } from '../src/shared/types'
import { storageKinds } from './helpers/databases'
import { type TestServer, testServer } from './helpers/server'

const RANGE = 'from=2026-03-16&to=2026-03-16&tz=UTC'
const CHROME_131 = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36'
const FIREFOX_140 = 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0'

describe.each(storageKinds())('browser and system version dimensions on %s', (kind) => {
  let server: TestServer
  afterEach(() => server.close())

  it('breaks visits down by browser and system version and filters on them', async () => {
    server = await testServer(kind)
    const siteId = (await server.createSite({ privacyMode: 'persistent' })).site.id
    const visit = (id: string, userAgent: string) =>
      server.event(
        {
          w: siteId,
          t: 'pageview',
          u: 'https://example.com/',
          m: 'persistent',
          vid: `visitor-${id}`,
          sid: `session-${id}`,
        },
        { 'user-agent': userAgent },
      )
    await visit('1', CHROME_131)
    await visit('2', CHROME_131)
    await visit('3', FIREFOX_140)

    const rows = async (dimension: string) =>
      (await server.adminJson<BreakdownRow[]>(`/sites/${siteId}/breakdown?${RANGE}&dimension=${dimension}`))
        .map((row) => `${row.key || 'unknown'}:${row.visitors}`)
        .sort()
    expect(await rows('browser_version')).toEqual(['Chrome 131:2', 'Firefox 140:1'])
    expect(await rows('os_version')).toEqual(['Android 14:2', 'unknown:1'])
    // The browser still counts the same visits, versions or not.
    expect(await rows('browser')).toEqual(['Chrome:2', 'Firefox:1'])

    const filtered = await server.adminJson<{ visitors: { value: number } }>(
      `/sites/${siteId}/overview?${RANGE}&browser_version=${encodeURIComponent('Chrome 131')}`,
    )
    expect(filtered.visitors.value).toBe(2)
  })

  it('keeps sessions stored before the migration under their browser with no version', async () => {
    server = await testServer(kind)
    const siteId = (await server.createSite({ privacyMode: 'persistent' })).site.id
    await server.event(
      { w: siteId, t: 'pageview', u: 'https://example.com/', m: 'persistent', vid: 'visitor-old', sid: 'session-old' },
      { 'user-agent': CHROME_131 },
    )
    await server.rows('UPDATE sessions SET browser_version = NULL, os_version = NULL', [])
    const rows = await server.adminJson<BreakdownRow[]>(`/sites/${siteId}/breakdown?${RANGE}&dimension=browser`)
    expect(rows.map((row) => row.key)).toEqual(['Chrome'])
    const versions = await server.adminJson<BreakdownRow[]>(
      `/sites/${siteId}/breakdown?${RANGE}&dimension=browser_version`,
    )
    expect(versions.map((row) => row.key)).toEqual([''])
  })
})
