import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { createTestAnalytik, type TestAnalytik } from '../src/testing'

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
