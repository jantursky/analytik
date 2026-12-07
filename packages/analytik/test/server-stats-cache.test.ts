import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Overview, Site } from '../src/shared/types'
import { type TestServer, testServer } from './helpers/server'

const RANGE = 'from=2026-03-16&to=2026-03-17&tz=UTC'
const TTL = 10_000

let server: TestServer
let site: Site
let reads: ReturnType<typeof vi.fn>

async function open(options: { ttlMs?: number } = {}) {
  server = await testServer('memory', { statsCache: { ttlMs: options.ttlMs ?? TTL } })
  site = (await server.createSite()).site
  await server.event({ w: site.id, t: 'pageview', u: 'https://example.com/a' })
  // Counts what reaches the database from here on.
  const original = server.storage.query.bind(server.storage)
  reads = vi.fn(original)
  server.storage.query = reads as typeof server.storage.query
}
afterEach(() => server.close())

/** Reads of the data tables since the start; looking up the site and the login are not stats reads. */
const statsReads = () => reads.mock.calls.filter(([sql]) => /\b(events|sessions|payments)\b/.test(String(sql))).length

const overview = (query = RANGE, id = site.id) => server.adminJson<Overview>(`/sites/${id}/overview?${query}`)

describe('the stats cache', () => {
  beforeEach(() => open())

  it('answers the same read twice within the time without asking the database again', async () => {
    const first = await overview()
    const asked = statsReads()
    expect(asked).toBeGreaterThan(0)
    expect(await overview()).toEqual(first)
    expect(statsReads()).toBe(asked)
  })

  it('does not show a visit that came after, until the time has passed, then does', async () => {
    const before = (await overview()).pageviews.value
    await server.event({ w: site.id, t: 'pageview', u: 'https://example.com/b' })
    expect((await overview()).pageviews.value).toBe(before)
    server.advance(TTL + 1)
    expect((await overview()).pageviews.value).toBe(before + 1)
  })

  it('keeps entries apart by filters, range, site and what is asked', async () => {
    await overview()
    let asked = statsReads()
    for (const query of [`${RANGE}&country=DE`, 'from=2026-03-15&to=2026-03-17&tz=UTC', `${RANGE}&compare=previous`]) {
      await overview(query)
      expect(statsReads(), query).toBeGreaterThan(asked)
      asked = statsReads()
    }
    const other = (await server.createSite({ domain: 'other.example' })).site
    asked = statsReads()
    await overview(RANGE, other.id)
    expect(statsReads()).toBeGreaterThan(asked)
    // A breakdown is not an overview.
    asked = statsReads()
    await server.adminJson(`/sites/${site.id}/breakdown?${RANGE}&dimension=page`)
    expect(statsReads()).toBeGreaterThan(asked)
  })

  it('pages a programmatic breakdown and keeps the pages apart in the cache', async () => {
    for (const path of ['/b', '/c']) await server.event({ w: site.id, t: 'pageview', u: `https://example.com${path}` })
    const query = { from: Date.UTC(2026, 2, 16), to: Date.UTC(2026, 2, 17), tz: 'UTC' }
    const all = await server.analytik.stats.breakdown(site.id, 'page', query)
    expect(all.length).toBeGreaterThanOrEqual(3)
    const first = await server.analytik.stats.breakdown(site.id, 'page', query, { limit: 2 })
    const second = await server.analytik.stats.breakdown(site.id, 'page', query, { limit: 2, offset: 2 })
    expect(first).toEqual(all.slice(0, 2))
    expect(second).toEqual(all.slice(2, 4))
    expect(second).not.toEqual(first)
    // An offset that is not a whole number counts as 0.
    expect(await server.analytik.stats.breakdown(site.id, 'page', query, { limit: 2, offset: Number.NaN })).toEqual(
      first,
    )
  })

  it('never serves the live view from the cache', async () => {
    const path = `/sites/${site.id}/realtime`
    expect((await server.admin(path)).status).toBe(200)
    const asked = statsReads()
    await server.admin(path)
    expect(statsReads()).toBeGreaterThan(asked)
  })

  it('shares one entry between requests for a range that ends now, however many milliseconds apart', async () => {
    const now = () => new Date(server.now).toISOString()
    await server.adminJson(
      `/sites/${site.id}/overview?from=${new Date(server.now - 86_400_000).toISOString()}&to=${now()}&tz=UTC`,
    )
    const asked = statsReads()
    server.advance(25)
    await server.adminJson(
      `/sites/${site.id}/overview?from=${new Date(server.now - 86_400_000).toISOString()}&to=${now()}&tz=UTC`,
    )
    expect(statsReads()).toBe(asked)
  })

  it('hands out copies, so a caller that changes a result does not change the next answer', async () => {
    const first = await server.analytik.stats.overview(site.id, { from: 0, to: server.now + 1 })
    first.visitors.value = 999
    const second = await server.analytik.stats.overview(site.id, { from: 0, to: server.now + 1 })
    expect(second.visitors.value).not.toBe(999)
  })

  it('does not share an entry between the admin and a share link', async () => {
    const link = await server.adminJson<{ token: string }>(`/sites/${site.id}/share-links`, {
      method: 'POST',
      json: { label: 'Cache', views: [] },
    })
    await overview()
    const asked = statsReads()
    const shared = await server.request(`/sites/${site.id}/overview?${RANGE}&share=${link.token}`)
    expect(shared.status).toBe(200)
    expect(statsReads()).toBeGreaterThan(asked)
  })
})

describe('the stats cache turned off', () => {
  beforeEach(() => open({ ttlMs: 0 }))

  it('asks the database every time and shows a new visit at once', async () => {
    const before = (await overview()).pageviews.value
    await server.event({ w: site.id, t: 'pageview', u: 'https://example.com/b' })
    expect((await overview()).pageviews.value).toBe(before + 1)
  })
})
