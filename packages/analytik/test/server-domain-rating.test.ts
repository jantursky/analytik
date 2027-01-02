import { afterEach, describe, expect, it, vi } from 'vitest'

import { DAY, HOUR, MINUTE } from '../src/shared/time'
import { refreshDueRatings } from '../src/server/domain-rating'
import type { Site } from '../src/shared/types'
import { listSites } from '../src/server/sites'
import { type TestServer, testServer } from './helpers/server'

let server: TestServer | undefined

afterEach(async () => {
  vi.unstubAllGlobals()
  await server?.close()
  server = undefined
})

/** An Ahrefs answer for the free Domain Rating endpoint, with `rating` as its number. */
const answer = (rating: number) =>
  new Response(JSON.stringify({ domain_rating: { domain_rating: rating, license: 'Domain Rating by Ahrefs' } }), {
    headers: { 'content-type': 'application/json' },
  })

/** A key-holding server whose Ahrefs calls go to `reply`, which is recorded with each request. */
async function withAhrefs(reply: () => Response) {
  const calls: { url: string; authorization: string | null }[] = []
  const fetch = vi.fn((input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    calls.push({ url, authorization: new Headers(init?.headers).get('authorization') })
    return Promise.resolve(reply())
  })
  server = await testServer('memory', { ahrefs: { apiKey: 'key-123', fetch } })
  return { calls, server }
}

describe('Domain Rating', () => {
  it('is off without an Ahrefs key: no rating, no request, and a check is refused', async () => {
    server = await testServer()
    const { site } = await server.createSite({ domain: 'shop.example.com' })
    const status = await server.adminJson<{ enabled: boolean; site: { domainRating: unknown } }>(
      `/sites/${site.id}/domain-rating`,
    )
    expect(status).toMatchObject({ enabled: false, site: { domainRating: null, domainRatingAt: null } })
    expect((await server.admin(`/sites/${site.id}/domain-rating`, { method: 'POST' })).status).toBe(400)
  })

  it('asks Ahrefs for the domain with the key, and keeps the rating and its time', async () => {
    const { calls, server: s } = await withAhrefs(() => answer(42.04))
    const { site } = await s.createSite({ domain: 'shop.example.com' })
    const status = await s.adminJson<{ enabled: boolean; site: { domainRating: number; domainRatingAt: number } }>(
      `/sites/${site.id}/domain-rating`,
      { method: 'POST' },
    )
    expect(status.enabled).toBe(true)
    expect(status.site.domainRating).toBe(42)
    expect(status.site.domainRatingAt).toBe(s.now)
    expect(calls).toHaveLength(1)
    const url = new URL(calls[0]?.url ?? '')
    expect(url.origin + url.pathname).toBe('https://api.ahrefs.com/v3/public/domain-rating-free')
    expect(url.searchParams.get('target')).toBe('shop.example.com')
    expect(url.searchParams.get('version')).toBe('dr3')
    expect(calls[0]?.authorization).toBe('Bearer key-123')
  })

  it('is part of what a shared dashboard and the menu bar app read', async () => {
    const { server: s } = await withAhrefs(() => answer(42))
    const { site } = await s.createSite({ domain: 'shop.example.com' })
    await s.admin(`/sites/${site.id}/domain-rating`, { method: 'POST' })
    expect(await s.adminJson(`/sites/${site.id}/shared`)).toMatchObject({
      site: { domainRating: 42, domainRatingPrevious: null },
    })
  })

  it('is refreshed by scheduled(), like by /v1/cron', async () => {
    const { calls, server: s } = await withAhrefs(() => answer(33))
    await s.createSite({ domain: 'shop.example.com' })
    expect(await s.analytik.scheduled()).toMatchObject({ ratings: 1 })
    expect(calls).toHaveLength(1)
    expect(await s.rows('SELECT domain_rating FROM sites')).toEqual([{ domain_rating: 33 }])
    // A second run within the day asks nothing.
    expect(await s.analytik.scheduled()).not.toHaveProperty('ratings')
    expect(calls).toHaveLength(1)
  })

  it('reads each site once a day, and waits an hour after a failed ask before it asks again', async () => {
    let answering = false
    const { calls, server: s } = await withAhrefs(() => (answering ? answer(10) : new Response('no', { status: 503 })))
    await s.createSite({ domain: 'shop.example.com' })
    const ctx = s.context

    expect(await refreshDueRatings(ctx, await listSites(ctx))).toBe(1)
    expect(calls).toHaveLength(1)
    // The failed ask leaves no rating and holds the next one back.
    expect((await listSites(ctx))[0]?.domainRating ?? null).toBeNull()
    s.advance(HOUR - 1)
    expect(await refreshDueRatings(ctx, await listSites(ctx))).toBe(0)

    answering = true
    s.advance(2)
    expect(await refreshDueRatings(ctx, await listSites(ctx))).toBe(1)
    expect((await listSites(ctx))[0]?.domainRating).toBe(10)

    // A good reading is kept for a day: nothing is asked in between.
    s.advance(DAY - MINUTE)
    expect(await refreshDueRatings(ctx, await listSites(ctx))).toBe(0)
    s.advance(MINUTE)
    expect(await refreshDueRatings(ctx, await listSites(ctx))).toBe(1)
    expect(calls).toHaveLength(3)
  })

  it('lets the admin check again, at most once a minute', async () => {
    const { server: s } = await withAhrefs(() => answer(7))
    const { site } = await s.createSite({ domain: 'shop.example.com' })
    await s.adminJson(`/sites/${site.id}/domain-rating`, { method: 'POST' })
    expect((await s.admin(`/sites/${site.id}/domain-rating`, { method: 'POST' })).status).toBe(429)
    s.advance(MINUTE)
    expect((await s.admin(`/sites/${site.id}/domain-rating`, { method: 'POST' })).status).toBe(200)
  })

  it('shows the rating in the site list the dashboard reads', async () => {
    const { server: s } = await withAhrefs(() => answer(55))
    const { site } = await s.createSite({ domain: 'shop.example.com' })
    await s.adminJson(`/sites/${site.id}/domain-rating`, { method: 'POST' })
    const listed = await s.adminJson<{ id: string; domainRating: number | null }[]>('/sites')
    expect(listed.find((x) => x.id === site.id)?.domainRating).toBe(55)
  })

  it('keeps the value a change replaced and when it happened, but not for the same value again', async () => {
    let rating = 42
    const { server: s } = await withAhrefs(() => answer(rating))
    const { site } = await s.createSite({ domain: 'shop.example.com' })
    const check = () => s.adminJson<{ site: Site }>(`/sites/${site.id}/domain-rating`, { method: 'POST' })
    const first = await check()
    expect(first.site).toMatchObject({ domainRating: 42, domainRatingPrevious: null, domainRatingChangedAt: null })

    s.advance(MINUTE)
    rating = 42
    const same = await check()
    expect(same.site).toMatchObject({ domainRating: 42, domainRatingPrevious: null })

    s.advance(MINUTE)
    rating = 45
    const changedAt = s.now
    const changed = await check()
    expect(changed.site).toMatchObject({ domainRating: 45, domainRatingPrevious: 42, domainRatingChangedAt: changedAt })

    s.advance(MINUTE)
    rating = 45
    const kept = await check()
    expect(kept.site).toMatchObject({ domainRating: 45, domainRatingPrevious: 42, domainRatingChangedAt: changedAt })
  })
})
