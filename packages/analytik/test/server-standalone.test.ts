import { describe, expect, it } from 'vitest'

import { createAnalytik } from '../src/server'
import { withDashboard } from '../src/standalone'
import { memoryStorage } from '../src/storage/memory'

const app = () => createAnalytik({ storage: memoryStorage(), admin: { password: 'pw', secret: 'x'.repeat(40) } }).app
const get = (handler: { fetch: (request: Request) => Response | Promise<Response> }, path: string, method = 'GET') =>
  handler.fetch(new Request(`https://analytics.example.com${path}`, { method }))

describe('the dashboard served in front of the app', () => {
  it('sends the page with the API path and links to fingerprinted files', async () => {
    const page = await get(withDashboard(app()), '/')
    expect(page.status).toBe(200)
    expect(page.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(page.headers.get('x-frame-options')).toBe('DENY')
    expect(page.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
    const html = await page.text()
    expect(html).toContain('<div id="root" data-api="/api"></div>')
    expect(html).toContain('<title>Analytik - privacy-first analytics</title>')
    expect(html).toContain('<link rel="icon" href="/favicon.svg" type="image/svg+xml">')
    expect(html).toMatch(/href="\/_analytik\/[0-9a-f]{12}\.css"/)
    expect(html).toMatch(/src="\/_analytik\/[0-9a-f]{12}\.js"/)
  })

  it('serves the script and the stylesheet from the paths the page names, cached for good', async () => {
    const handler = withDashboard(app())
    const html = await (await get(handler, '/')).text()
    const js = /src="(\/_analytik\/[0-9a-f]{12}\.js)"/.exec(html)?.[1] ?? ''
    const css = /href="(\/_analytik\/[0-9a-f]{12}\.css)"/.exec(html)?.[1] ?? ''
    const script = await get(handler, js)
    expect(await script.text()).toContain('dashboard')
    expect(script.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    expect(script.headers.get('content-type')).toBe('text/javascript; charset=utf-8')
    expect(await (await get(handler, css)).text()).toBe('body{margin:0}')
    // A path with another fingerprint is not the file; it falls through to the app, which has no such route.
    expect((await get(handler, '/_analytik/000000000000.js')).status).toBe(404)
  })

  it('serves the brand mark as the page icon', async () => {
    const icon = await get(withDashboard(app()), '/favicon.svg')
    expect(icon.headers.get('content-type')).toBe('image/svg+xml')
    expect(await icon.text()).toContain('<svg')
  })

  it('serves the opt-in vitals script next to the tracker', async () => {
    const vitals = await get(withDashboard(app()), '/js/analytik-vitals.js')
    expect(await vitals.text()).toContain('vitals')
    expect(vitals.headers.get('content-type')).toBe('text/javascript; charset=utf-8')
    expect(vitals.headers.get('cache-control')).toBe('public, max-age=86400')
  })

  it('serves the opt-in extras script with the same headers as the vitals script', async () => {
    const extras = await get(withDashboard(app()), '/js/analytik-extras.js')
    expect(extras.status).toBe(200)
    expect(await extras.text()).toContain('extras')
    expect(extras.headers.get('content-type')).toBe('text/javascript; charset=utf-8')
    expect(extras.headers.get('cache-control')).toBe('public, max-age=86400')
    expect(extras.headers.get('x-content-type-options')).toBe('nosniff')
  })

  it('serves the tracker at /js/analytik.js, and still at the old /analytik.js, and leaves everything else to the app', async () => {
    const handler = withDashboard(app())
    const tracker = await get(handler, '/js/analytik.js')
    expect(await tracker.text()).toBe('(function(){})()')
    expect(await (await get(handler, '/analytik.js')).text()).toBe('(function(){})()')
    expect(tracker.headers.get('cache-control')).toBe('public, max-age=86400')
    expect(await (await get(handler, '/api/health')).json()).toEqual({ ok: true, dialect: 'memory' })
    // Only reads are answered here; a POST to the same paths belongs to the app.
    expect((await get(handler, '/', 'POST')).status).toBe(404)
    expect((await get(handler, '/index.html')).status).toBe(200)
  })

  it('gzips its own files for a client that accepts it, when asked to', async () => {
    const handler = withDashboard(app(), { compress: true })
    const ask = (path: string, encoding?: string) =>
      handler.fetch(
        new Request(`https://analytics.example.com${path}`, {
          headers: encoding ? { 'accept-encoding': encoding } : {},
        }),
      )
    const unzip = (response: Response) =>
      new Response(response.body!.pipeThrough(new DecompressionStream('gzip'))).text()
    const html = await (await ask('/')).text()
    const js = /src="(\/_analytik\/[0-9a-f]{12}\.js)"/.exec(html)?.[1] ?? ''
    const css = /href="(\/_analytik\/[0-9a-f]{12}\.css)"/.exec(html)?.[1] ?? ''
    for (const path of ['/', js, css, '/js/analytik.js']) {
      const plain = await ask(path)
      expect(plain.headers.get('content-encoding')).toBeNull()
      expect(plain.headers.get('vary')).toBe('accept-encoding')
      const content = await plain.text()
      // Twice: the second answer comes from the kept copy.
      for (let i = 0; i < 2; i++) {
        const zipped = await ask(path, 'br, gzip;q=0.8')
        expect(zipped.headers.get('content-encoding')).toBe('gzip')
        expect(zipped.headers.get('vary')).toBe('accept-encoding')
        expect(await unzip(zipped)).toBe(content)
      }
    }
    expect((await ask(js, 'gzip;q=0')).headers.get('content-encoding')).toBeNull()
    const off = await withDashboard(app()).fetch(
      new Request('https://analytics.example.com/', { headers: { 'accept-encoding': 'gzip' } }),
    )
    expect([off.headers.get('content-encoding'), off.headers.get('vary')]).toEqual([null, null])
  })

  it('takes the API location and the title from the options, escaped', async () => {
    const html = await (await get(withDashboard(app(), { api: '/s/api"><x', title: 'A <b> site' }), '/')).text()
    expect(html).toContain('data-api="/s/api&quot;>&lt;x"')
    expect(html).toContain('<title>A &lt;b> site</title>')
  })
})

describe('a branded standalone dashboard', () => {
  const app = { fetch: () => new Response('api') }
  const pageOf = async (brand: { name: string; logoUrl?: string }) =>
    (await withDashboard(app, { brand }).fetch(new Request('https://x.test/'))).text()

  it('carries the name and logo on the page, and names the tab', async () => {
    const html = await pageOf({ name: 'Acme "Stats"', logoUrl: '/logo.svg' })
    expect(html).toContain('data-brand-name="Acme &quot;Stats&quot;" data-brand-logo="/logo.svg"')
    expect(html).toContain('<title>Acme &quot;Stats&quot;</title>')
    expect(await pageOf({ name: 'Acme', logoUrl: 'data:image/svg+xml,<svg/>' })).toContain(
      'data-brand-logo="data:image',
    )
  })

  it.each([
    'https://cdn.example.com/logo.png',
    '//cdn.example.com/logo.png',
    '/\\cdn.example.com',
    'logo.png',
    'data:text/html,x',
  ])('refuses the logo address %s', (logoUrl) => {
    expect(() => withDashboard(app, { brand: { name: 'Acme', logoUrl } })).toThrow(/path on this origin.*data:image/)
  })
})
