import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { createTestAnalytik, seedEvents, type TestAnalytik } from '../src/testing'

describe('analytik/testing', () => {
  let test: TestAnalytik
  afterEach(() => test.close())

  it('counts a posted page view in the summary', async () => {
    test = await createTestAnalytik()
    expect((await test.postEvent({ u: 'https://example.com/pricing' })).status).toBe(202)
    const summary = (await test.summary()) as { visitors: { value: number }; pageviews: { value: number } }
    expect(summary.visitors.value).toBe(1)
    expect(summary.pageviews.value).toBe(1)
  })

  it('posts goals and moves the clock on with each event', async () => {
    test = await createTestAnalytik({ now: Date.UTC(2026, 0, 5, 12) })
    const before = test.now
    await test.postEvent({ t: 'goal', n: 'signup', p: { plan: 'pro' } })
    expect(test.now).toBe(before + 1)
    test.advance(1000)
    expect(test.now).toBe(before + 1001)
    const goals = await test.request(
      `/sites/${test.siteId}/breakdown?from=2026-01-05&to=2026-01-05&tz=UTC&dimension=goal`,
    )
    expect(((await goals.json()) as { key: string }[]).map((row) => row.key)).toEqual(['signup'])
  })

  it('resets the data and keeps the site', async () => {
    test = await createTestAnalytik()
    await test.postEvent()
    await test.reset()
    const summary = (await test.summary()) as { pageviews: { value: number } }
    expect(summary.pageviews.value).toBe(0)
    expect((await test.postEvent()).status).toBe(202)
  })

  it('takes the domain, the privacy mode and server options', async () => {
    test = await createTestAnalytik({ domain: 'shop.test', privacyMode: 'persistent', basePath: '/api' })
    const site = (await (await test.request(`/sites/${test.siteId}`)).json()) as { domain: string; privacyMode: string }
    expect(site).toMatchObject({ domain: 'shop.test', privacyMode: 'persistent' })
    expect(test.apiKey).toMatch(/^[\w-]+$/)
  })

  it('reports a summary that fails', async () => {
    test = await createTestAnalytik()
    await expect(test.summary({ from: 'not-a-date' })).rejects.toThrow('summary failed')
  })
})

describe('seedEvents', () => {
  const NOW = Date.UTC(2026, 3, 10, 12)
  const run = async (options: Parameters<typeof seedEvents>[1]) => {
    const test = await createTestAnalytik({ now: NOW })
    const seeded = await seedEvents(test, options)
    const summary = (await test.summary({ from: seeded.from, to: seeded.to })) as Record<string, { value: number }>
    const goals = await test.request(
      `/sites/${test.siteId}/breakdown?from=${seeded.from}&to=${seeded.to}&tz=UTC&dimension=goal`,
    )
    await test.close()
    return { seeded, summary, goals: (await goals.json()) as { key: string }[] }
  }

  it('gives the same numbers for the same seed and other numbers for another', async () => {
    const one = await run({ seed: 7, visitors: 6, days: 2 })
    const again = await run({ seed: 7, visitors: 6, days: 2 })
    const other = await run({ seed: 8, visitors: 6, days: 2 })
    expect(again.seeded).toEqual(one.seeded)
    expect(again.summary).toEqual(one.summary)
    expect(other.seeded.events).not.toBe(one.seeded.events)
  })

  it('fills the days up to the clock, with visitors, page views and the goal', async () => {
    const { seeded, summary, goals } = await run({ visitors: 8, days: 3 })
    expect([seeded.from, seeded.to]).toEqual(['2026-04-08', '2026-04-10'])
    expect(summary.pageviews?.value).toBeGreaterThanOrEqual(24)
    expect(summary.visitors?.value).toBe(24)
    expect(goals.map((row) => row.key)).toEqual(['signup'])
  })

  it('leaves the goal out when asked', async () => {
    expect((await run({ goal: null })).goals).toEqual([])
  })
})

describe('isolation', () => {
  it('is imported by no other source file, and is only a build entry of its own', () => {
    const importers: string[] = []
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name)
        if (entry.isDirectory()) walk(path)
        else if (/\.tsx?$/.test(entry.name) && !path.includes(join('src', 'testing'))) {
          if (/from ['"][./]*(\.\.\/)*testing(\/index)?['"]/.test(readFileSync(path, 'utf8'))) importers.push(path)
        }
      }
    }
    walk(join(import.meta.dirname, '../src'))
    expect(importers).toEqual([])
  })
})
