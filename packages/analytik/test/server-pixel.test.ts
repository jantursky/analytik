import { afterEach, describe, expect, it, vi } from 'vitest'

import type { Site } from '../src/shared/types'
import { storageKinds } from './helpers/databases'
import { CHROME, type TestServer, testServer } from './helpers/server'

describe.each(storageKinds())('tracking pixel on %s', (kind) => {
  let server: TestServer
  let site: Site

  afterEach(async () => {
    vi.restoreAllMocks()
    await server.close()
  })

  const open = async (options: Parameters<typeof testServer>[1] = {}, input: Record<string, unknown> = {}) => {
    server = await testServer(kind, options)
    site = (await server.createSite(input)).site
  }
  const pixel = (query = `site=${site.id}&path=/pricing`, headers: Record<string, string> = {}, method = 'GET') =>
    server.request(`/pixel.gif?${query}`, {
      method,
      headers: { 'user-agent': CHROME, 'cf-connecting-ip': '203.0.113.7', ...headers },
    })
  const views = () =>
    server.rows<{ path: string; visitor_id: string }>(
      "SELECT path, visitor_id FROM events WHERE type = 'pageview' ORDER BY ts, path",
    )
  const expectGif = async (response: Response) => {
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/gif')
    expect(response.headers.get('cache-control')).toBe('no-store')
    const bytes = new Uint8Array(await response.arrayBuffer())
    expect(new TextDecoder().decode(bytes.slice(0, 6))).toBe('GIF89a')
  }

  it('records one page view for an image tag', async () => {
    await open({}, { privacyMode: 'persistent' })
    await expectGif(await pixel(undefined, { referer: 'https://example.com/' }))
    server.advance(1)
    await expectGif(await pixel(`site=${site.id}`))
    server.advance(1)
    await expectGif(await pixel(`site=${site.id}&path=${encodeURIComponent('//other.test/x')}`))
    const rows = await views()
    expect(rows.map((row) => row.path)).toEqual(['/pricing', '/', '/other.test/x'])
    // No ids come with an image, so the three are one anonymous visitor.
    expect(new Set(rows.map((row) => row.visitor_id)).size).toBe(1)
  })

  it('answers with the image and stores nothing for bots, other domains, HEAD and unknown sites', async () => {
    await open()
    await expectGif(await pixel(undefined, { 'user-agent': 'Googlebot/2.1 (+http://www.google.com/bot.html)' }))
    await expectGif(await pixel(undefined, { referer: 'https://elsewhere.test/page' }))
    await expectGif(await pixel(undefined, { origin: 'https://elsewhere.test' }))
    await expectGif(await pixel('site=nothing-here'))
    await expectGif(await pixel('path=/'))
    expect((await pixel(undefined, {}, 'HEAD')).status).toBe(200)
    expect(await views()).toEqual([])
  })

  it('keeps to the ingest rate limit', async () => {
    await open({ rateLimit: { perClient: 2 } })
    for (let i = 0; i < 4; i++) {
      await expectGif(await pixel())
      server.advance(1)
    }
    expect(await views()).toHaveLength(2)
  })

  it('still answers when storing fails', async () => {
    await open()
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.spyOn(server.storage, 'query').mockRejectedValue(new Error('database gone'))
    await expectGif(await pixel())
    expect(log).toHaveBeenCalledWith('analytik: pixel failed', expect.any(Error))
  })
})
