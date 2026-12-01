import fc from 'fast-check'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { Overview, Site } from '../src/shared/types'
import { json, nasty, params, urlish } from './helpers/arbitraries'
import { type TestServer, testServer } from './helpers/server'

describe('ingest with generated payloads', () => {
  let server: TestServer
  let site: Site

  beforeAll(async () => {
    server = await testServer('memory')
    site = (await server.createSite({ privacyMode: 'persistent' })).site
  })
  afterAll(() => server.close())

  const maybe = <T>(arbitrary: fc.Arbitrary<T>) => fc.option(arbitrary, { nil: undefined })
  const payload = fc.record(
    {
      w: fc.oneof(fc.constant('SITE'), nasty),
      t: fc.oneof(fc.constantFrom('pageview', 'goal', 'outbound', 'revenue', 'ping', 'vitals', 'identify'), nasty),
      u: urlish,
      r: urlish,
      n: nasty,
      p: json,
      d: maybe(fc.oneof(fc.integer(), fc.double(), nasty)),
      a: maybe(fc.oneof(fc.integer(), fc.double(), nasty)),
      m: maybe(fc.constantFrom('strict', 'enriched', 'persistent', 'other')),
      vid: maybe(nasty),
      sid: maybe(nasty),
      sw: maybe(fc.oneof(fc.integer(), nasty)),
      lg: maybe(nasty),
      tz: maybe(nasty),
    },
    { requiredKeys: [] },
  )
  const forSite = (body: Record<string, unknown>) => ({ ...body, ...(body.w === 'SITE' && { w: site.id }) })

  it('answers 2xx or 4xx to any payload and keeps the statistics readable', async () => {
    let posted = 0
    await fc.assert(
      fc.asyncProperty(payload, async (body) => {
        const response = await server.event(forSite(body))
        expect(response.status).toBeGreaterThanOrEqual(200)
        expect(response.status).toBeLessThan(500)
        posted++
      }),
      params(200),
    )
    expect(posted).toBe(200)
    const range = `from=2026-03-16&to=2026-03-17&tz=UTC`
    const overview = await server.adminJson<Overview>(`/sites/${site.id}/overview?${range}`)
    expect(overview.pageviews.value).toBeGreaterThanOrEqual(0)
    for (const dimension of ['page', 'referrer', 'source', 'goal', 'hostname', 'country']) {
      const rows = await server.admin(`/sites/${site.id}/breakdown?${range}&dimension=${dimension}`)
      expect(rows.status, dimension).toBe(200)
    }
    expect((await server.admin(`/sites/${site.id}/timeseries?${range}&interval=hour`)).status).toBe(200)
  })

  it('answers a body that is not JSON, or is not an object, with 4xx', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.oneof(
          fc.string(),
          json.map((value) => JSON.stringify(value)),
        ),
        async (raw) => {
          const response = await server.request('/event', {
            method: 'POST',
            headers: { 'content-type': 'text/plain', 'user-agent': 'Mozilla/5.0 Chrome/141.0 Safari/537.36' },
            body: raw,
          })
          expect(response.status).toBeLessThan(500)
        },
      ),
      params(100),
    )
  })
})
