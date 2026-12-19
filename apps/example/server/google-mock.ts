/**
 * A stand-in for Google, so the demo can show the Search Console report: it answers the three calls the server makes
 * with made-up searches and sends nothing anywhere.
 */
export const googleMock: typeof fetch = (input) => {
  const url = input instanceof Request ? input.url : String(input)
  const json = (body: unknown): Promise<Response> => Promise.resolve(Response.json(body))
  if (url.startsWith('https://oauth2.googleapis.com/')) return json({ access_token: 'demo', refresh_token: 'demo' })
  if (url.endsWith('/searchAnalytics/query')) return json({ rows: ROWS })
  return json({ siteEntry: [{ siteUrl: 'sc-domain:demo.analytik.dev', permissionLevel: 'siteOwner' }] })
}

const page = (path: string): string => `https://demo.analytik.dev${path}`

const ROWS = [
  { keys: ['privacy friendly analytics', page('/')], clicks: 214, impressions: 3900, position: 3.2 },
  { keys: ['self hosted web analytics', page('/')], clicks: 131, impressions: 2750, position: 4.8 },
  { keys: ['analytics without cookies', page('/blog/cookieless')], clicks: 96, impressions: 1480, position: 2.1 },
  { keys: ['analytik pricing', page('/pricing')], clicks: 58, impressions: 140, position: 1.1 },
  { keys: ['cloudflare workers analytics', page('/docs')], clicks: 37, impressions: 1220, position: 8.4 },
]
