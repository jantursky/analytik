import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'

import { testServer } from './helpers/server'

// The snippet on the Hono framework page: a catch-all route hands the whole request to the server.
describe('framework mounts shown in the docs', () => {
  it('Hono: app.all keeps the /api prefix the server expects', async () => {
    const server = await testServer('memory')
    try {
      const app = new Hono()
      app.all('/api/*', (c) => server.analytik.app.fetch(c.req.raw))
      const health = await app.request('http://localhost/api/health')
      expect(health.status).toBe(200)
      expect(await health.json()).toMatchObject({ ok: true })
      const { site } = await server.createSite()
      const event = await app.request('http://localhost/api/event', {
        method: 'POST',
        headers: { origin: 'https://example.com', 'user-agent': 'Mozilla/5.0 (Macintosh) Chrome/141.0' },
        body: JSON.stringify({ w: site.id, t: 'pageview', u: 'https://example.com/' }),
      })
      expect(event.status).toBe(202)
    } finally {
      await server.close()
    }
  })
})
