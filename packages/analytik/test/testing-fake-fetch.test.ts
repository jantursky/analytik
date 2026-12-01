import { afterEach, describe, expect, it, vi } from 'vitest'

import { createClient } from '../src/client/index'
import { createFakeFetch, createTestAnalytik, type TestAnalytik } from '../src/testing'
import { captureWire } from './tracker-harness'

captureWire('https://example.com/start')

let test: TestAnalytik
afterEach(() => test.close())

describe('createFakeFetch', () => {
  it('lets a browser client send an event that the test server records', async () => {
    test = await createTestAnalytik()
    // Stub after captureWire's own stub, so this one is the global the client uses.
    vi.stubGlobal('fetch', createFakeFetch(test))
    Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: undefined })
    const client = createClient({
      site: test.siteId,
      api: test.apiUrl,
      requireInteraction: false,
      autoPageviews: false,
    })
    client.track('signup', { plan: 'pro' })
    await vi.waitFor(async () => {
      const goals = await test.request(
        `/sites/${test.siteId}/breakdown?from=${new Date(test.now).toISOString().slice(0, 10)}&to=${new Date(test.now).toISOString().slice(0, 10)}&tz=UTC&dimension=goal`,
      )
      expect(((await goals.json()) as { key: string }[]).map((row) => row.key)).toEqual(['signup'])
    })
    client.destroy()
  })

  it('keeps the headers a caller sets', async () => {
    test = await createTestAnalytik()
    const fake = createFakeFetch(test)
    const response = await fake(`${test.apiUrl}/event`, {
      method: 'POST',
      headers: { 'user-agent': 'curl/8.0', origin: `https://${test.domain}`, 'cf-connecting-ip': '203.0.113.9' },
      body: JSON.stringify({ w: test.siteId, t: 'pageview', u: `https://${test.domain}/` }),
    })
    // A command-line agent is counted as a bot, not as a visit.
    expect(response.status).toBeLessThan(300)
    const summary = (await test.summary()) as { pageviews: { value: number } }
    expect(summary.pageviews.value).toBe(0)
  })
})
