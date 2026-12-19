import { afterEach, describe, expect, it, vi } from 'vitest'

import { createContext } from '../src/server/context'
import type { SearchConsoleStatus, SearchReport, Site } from '../src/shared/types'
import { storageKinds } from './helpers/databases'
import { PASSWORD, START, type TestServer, testServer } from './helpers/server'

const BASE = 'https://analytics.example.com/api'

/** Google, answering the three calls the report makes. */
function fakeGoogle() {
  const calls: { url: string; init: RequestInit }[] = []
  const state = {
    properties: [
      { siteUrl: 'sc-domain:example.com', permissionLevel: 'siteOwner' },
      { siteUrl: 'https://other.test/', permissionLevel: 'siteFullUser' },
      { siteUrl: 'https://unverified.test/', permissionLevel: 'siteUnverifiedUser' },
    ],
    refresh: 'refresh-token-value' as string | undefined,
    fail: undefined as { status: number; error?: string } | undefined,
  }
  const fetcher = vi.fn((url: string, init: RequestInit = {}) => {
    calls.push({ url, init })
    const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }))
    if (state.fail) return json({ error: state.fail.error }, state.fail.status)
    if (url === 'https://oauth2.googleapis.com/token') {
      return json({ access_token: 'access', ...(state.refresh && { refresh_token: state.refresh }) })
    }
    if (url === 'https://www.googleapis.com/webmasters/v3/sites') return json({ siteEntry: state.properties })
    return json({ rows: [{ keys: ['analytics', 'https://example.com/'], clicks: 3, impressions: 40, position: 2.5 }] })
  })
  return { calls, state, fetcher: fetcher as unknown as typeof fetch }
}

describe('without a Google client', () => {
  let server: TestServer
  afterEach(() => server.close())

  it('has no route, says nothing about it and calls nobody', async () => {
    server = await testServer()
    const { site } = await server.createSite()
    for (const path of [`/sites/${site.id}/search-console`, `/sites/${site.id}/search-console/report`]) {
      expect((await server.admin(path)).status).toBe(404)
    }
    expect((await server.admin('/search-console/callback')).status).toBe(404)
    expect(await server.adminJson('/auth/me')).not.toHaveProperty('searchConsole')
  })

  it('refuses to start when tokens could not be encrypted', () => {
    const searchConsole = { clientId: 'id', clientSecret: 'secret' }
    expect(() => createContext({ storage: undefined as never, admin: { verify: () => true }, searchConsole })).toThrow(
      'searchConsole needs a secret',
    )
  })
})

describe.each(storageKinds())('Search Console on %s', (kind) => {
  let server: TestServer
  let site: Site
  let google: ReturnType<typeof fakeGoogle>

  afterEach(async () => {
    await server.close()
  })

  const open = async () => {
    google = fakeGoogle()
    server = await testServer(kind, {
      searchConsole: { clientId: 'client', clientSecret: 'shh', fetch: google.fetcher },
    })
    site = (await server.createSite({ timezone: 'Europe/Bratislava' })).site
  }
  const route = () => `/sites/${site.id}/search-console`
  const consent = async (back?: string) => {
    const { url } = await server.adminJson<{ url: string }>(`${route()}/connect`, { method: 'POST', json: { back } })
    return new URL(url)
  }
  const returnWith = (consentUrl: URL, extra = '&code=abc') =>
    server.admin(`/search-console/callback?state=${consentUrl.searchParams.get('state')}${extra}`)
  const connect = async () => returnWith(await consent())
  const status = () => server.adminJson<SearchConsoleStatus>(route())

  it('links a site, stores the token encrypted and picks its property', async () => {
    await open()
    expect(await server.adminJson('/auth/me')).toMatchObject({ searchConsole: true })
    const url = await consent()
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth')
    expect(url.searchParams.get('redirect_uri')).toBe(`${BASE}/search-console/callback`)
    expect(url.searchParams.get('scope')).toBe('https://www.googleapis.com/auth/webmasters.readonly')
    const back = await returnWith(url)
    expect(await back.text()).toBe('Connected. You can close this tab.')
    const [row] = await server.rows<{ token: string }>('SELECT token FROM search_console')
    expect(row!.token).not.toContain('refresh-token-value')
    expect(await status()).toEqual({
      linked: true,
      property: 'sc-domain:example.com',
      properties: ['https://other.test/', 'sc-domain:example.com'],
    })
  })

  it('returns to the dashboard only on its own origin', async () => {
    await open()
    const own = await returnWith(await consent('https://analytics.example.com/?view=settings'))
    expect(own.headers.get('location')).toBe('https://analytics.example.com/?view=settings')
    const other = await returnWith(await consent('https://evil.test/'))
    expect(other.headers.get('location')).toBeNull()
  })

  it('refuses a forged or expired state and a caller without a session, and stores nothing on a refusal', async () => {
    await open()
    const url = await consent()
    const state = url.searchParams.get('state')!
    expect((await server.request(`/search-console/callback?state=${state}&code=abc`)).status).toBe(401)
    expect((await server.admin(`/search-console/callback?state=${state}x&code=abc`)).status).toBe(400)
    expect((await returnWith(url, '&error=access_denied')).status).toBe(200)
    server.now = START + 11 * 60_000
    expect((await returnWith(url)).status).toBe(400)
    expect(await status()).toEqual({ linked: false, property: '', properties: [] })
  })

  it('reports queries for the range in the site time zone', async () => {
    await open()
    const report = () => server.adminJson<SearchReport>(`${route()}/report?from=2026-03-01&to=2026-03-07`)
    expect(await report()).toEqual({ property: '', rows: [] })
    await connect()
    expect(await report()).toEqual({
      property: 'sc-domain:example.com',
      rows: [{ query: 'analytics', page: 'https://example.com/', clicks: 3, impressions: 40, position: 2.5 }],
    })
    const last = google.calls.at(-1)!
    expect(last.url).toContain('/sites/sc-domain%3Aexample.com/searchAnalytics/query')
    expect(JSON.parse(last.init.body as string)).toMatchObject({ startDate: '2026-03-01', endDate: '2026-03-07' })
  })

  it('lets the owner choose a property it can read', async () => {
    await open()
    await connect()
    const put = (property: string) => server.admin(route(), { method: 'PUT', json: { property } })
    expect((await put('https://unverified.test/')).status).toBe(400)
    expect((await put('https://other.test/')).status).toBe(200)
    expect((await status()).property).toBe('https://other.test/')
  })

  it('reports what Google refuses, so it can be tried again', async () => {
    await open()
    await connect()
    google.state.fail = { status: 500 }
    expect((await server.admin(`${route()}/report`)).status).toBe(502)
    google.state.fail = { status: 400, error: 'invalid_grant' }
    expect((await server.admin(route())).status).toBe(409)
    google.state.fail = undefined
    google.state.refresh = undefined
    expect((await connect()).status).toBe(502)
  })

  it('deletes the token on unlink and with the site', async () => {
    await open()
    await connect()
    await server.admin(route(), { method: 'DELETE' })
    expect(await server.rows('SELECT * FROM search_console')).toEqual([])
    await connect()
    await server.admin(`/sites/${site.id}`, { method: 'DELETE', json: { password: PASSWORD, confirm: 'example.com' } })
    expect(await server.rows('SELECT * FROM search_console')).toEqual([])
  })
})
