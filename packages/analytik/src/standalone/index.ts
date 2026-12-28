import assets from 'virtual:analytik-standalone'

import icon from './icon.svg?raw'

export interface StandaloneOptions {
  /** Where the analytik API is mounted, as a path or a full URL. Defaults to `/api`. */
  api?: string
  /** The browser tab's title. */
  title?: string
  /**
   * Your own name and logo in place of the analytik mark. The logo is a path on this origin (`/logo.svg`) or a
   * `data:image/` address; the page's content security policy loads nothing from elsewhere.
   */
  brand?: { name: string; logoUrl?: string }
  /**
   * Gzips the page, scripts and styles for browsers that accept it, once per process. Off by default: Cloudflare and
   * Vercel compress by themselves. Turn it on for a server with nothing in front that does.
   */
  compress?: boolean
}

type Fetch<A extends unknown[]> = (request: Request, ...args: A) => Response | Promise<Response>

const escapeAttribute = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

async function fingerprint(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest).slice(0, 6)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** Whether `Accept-Encoding` takes gzip: named, and not turned off with `q=0`. */
const acceptsGzip = (header: string | null): boolean =>
  (header ?? '').split(',').some((part) => {
    const [name, ...params] = part.split(';').map((piece) => piece.trim().toLowerCase())
    return name === 'gzip' && !params.some((param) => /^q=0(\.0*)?$/.test(param))
  })

const gzip = async (body: string): Promise<ArrayBuffer> =>
  new Response(new Blob([body]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()

const SECURITY = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
  'x-frame-options': 'DENY',
  // The dashboard styles some elements inline; site icons are served by the analytik server, never loaded from the sites.
  'content-security-policy':
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
}

/** A path on this origin, not `//host` or `/\host` which browsers read as another one, or an inline image. */
const isOwnImage = (url: string): boolean => /^\/(?![/\\])/.test(url) || url.startsWith('data:image/')

/**
 * Puts the dashboard and the tracker script in front of an analytik app, so one deployment serves everything:
 * `/` is the dashboard (sign in with the admin password), `/js/analytik.js` is the tracker, and every other request
 * goes to `app`. Returns an object with the same `fetch` as `app`, ready to export from a Worker or hand to a server.
 *
 * The dashboard is built into this module, so importing it adds about a megabyte to the bundle; leave it out of
 * deployments that only collect data and embed the dashboard elsewhere.
 */
export function withDashboard<A extends unknown[]>(
  app: { fetch: Fetch<A> },
  options: StandaloneOptions = {},
): { fetch: Fetch<A> } {
  const api = options.api ?? '/api'
  const { brand } = options
  if (brand?.logoUrl !== undefined && !isOwnImage(brand.logoUrl)) {
    throw new Error('brand.logoUrl must be a path on this origin, like /logo.svg, or a data:image/ address')
  }
  const title = options.title ?? brand?.name ?? 'Analytik - privacy-first analytics'
  const branding = brand
    ? ` data-brand-name="${escapeAttribute(brand.name)}"` +
      (brand.logoUrl ? ` data-brand-logo="${escapeAttribute(brand.logoUrl)}"` : '')
    : ''
  const names = Promise.all([fingerprint(assets.js), fingerprint(assets.css)])

  // Each body is compressed when first asked for and kept: the content of a name never changes while the process runs.
  const compressed = new Map<string, Promise<ArrayBuffer>>()
  const respond = async (request: Request, name: string, body: string, headers: Record<string, string>) => {
    if (!options.compress) return new Response(body, { headers })
    const varied = { ...headers, vary: 'accept-encoding' }
    if (!acceptsGzip(request.headers.get('accept-encoding'))) return new Response(body, { headers: varied })
    let zipped = compressed.get(name)
    if (!zipped) compressed.set(name, (zipped = gzip(body)))
    return new Response(await zipped, {
      headers: { ...varied, 'content-encoding': 'gzip' },
      // Workers would otherwise compress the compressed body again; other runtimes ignore this.
      encodeBody: 'manual',
    } as ResponseInit)
  }

  const page = async (request: Request): Promise<Response> => {
    const [js, css] = await names
    const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="color-scheme" content="light dark">
<title>${escapeAttribute(title)}</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/_analytik/${css}.css">
<style>body{margin:0}#root>.analytik{min-height:100vh;min-height:100dvh;overflow-x:clip}</style>
</head>
<body>
<div id="root" data-api="${escapeAttribute(api)}"${branding}></div>
<script type="module" src="/_analytik/${js}.js"></script>
</body>
</html>`
    return respond(request, 'page', html, {
      ...SECURITY,
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-cache',
    })
  }

  return {
    async fetch(request, ...args) {
      const asset = (name: string, body: string, type: string, cache: string) =>
        respond(request, name, body, { ...SECURITY, 'content-type': type, 'cache-control': cache })
      if (request.method === 'GET' || request.method === 'HEAD') {
        const { pathname } = new URL(request.url)
        if (pathname === '/' || pathname === '/index.html') return page(request)
        if (pathname === '/favicon.svg') return asset('icon', icon, 'image/svg+xml', 'public, max-age=86400')
        // The old path keeps working for snippets pasted before the tracker moved under /js.
        if (pathname === '/js/analytik.js' || pathname === '/analytik.js') {
          return asset('tracker', assets.tracker, 'text/javascript; charset=utf-8', 'public, max-age=86400')
        }
        // Loaded by the tracker only for sites that turned on Core Web Vitals.
        if (pathname === '/js/analytik-vitals.js') {
          return asset('vitals', assets.vitals, 'text/javascript; charset=utf-8', 'public, max-age=86400')
        }
        // Loaded by the page itself, only on sites that turned on downloads, 404 pages, scroll depth or forms.
        if (pathname === '/js/analytik-extras.js') {
          return asset('extras', assets.extras, 'text/javascript; charset=utf-8', 'public, max-age=86400')
        }
        const match = /^\/_analytik\/([0-9a-f]{12})\.(js|css)$/.exec(pathname)
        if (match) {
          const [js, css] = await names
          if (match[2] === 'js' && match[1] === js) {
            return asset('js', assets.js, 'text/javascript; charset=utf-8', 'public, max-age=31536000, immutable')
          }
          if (match[2] === 'css' && match[1] === css) {
            return asset('css', assets.css, 'text/css; charset=utf-8', 'public, max-age=31536000, immutable')
          }
        }
      }
      return app.fetch(request, ...args)
    },
  }
}
