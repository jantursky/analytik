import { afterEach, describe, expect, it } from 'vitest'

import { ERROR_CODES } from '../src/server/context'
import type { BreakdownRow } from '../src/shared/types'
import { storageKinds } from './helpers/databases'
import { CHROME, type TestServer, testServer } from './helpers/server'

const RANGE = 'from=2026-03-16&to=2026-03-16&tz=UTC'

describe.each(storageKinds())('server-side tracking on %s', (kind) => {
  let server: TestServer
  afterEach(() => server.close())

  const keys = async (siteId: string, dimension: string) =>
    (await server.adminJson<BreakdownRow[]>(`/sites/${siteId}/breakdown?${RANGE}&dimension=${dimension}`)).map(
      (row) => row.key,
    )
  const visitor = (ip = '203.0.113.9') =>
    new Request('https://example.com/pricing', { headers: { 'user-agent': CHROME, 'cf-connecting-ip': ip } })

  it('records a page view and a goal for the visitor of a request', async () => {
    server = await testServer(kind)
    const siteId = (await server.createSite()).site.id
    const request = visitor()
    expect(
      await server.analytik.trackPageview({
        site: siteId,
        url: 'https://example.com/pricing?utm_source=news',
        referrer: 'https://news.example.org/post',
        props: { plan: 'pro' },
        request,
      }),
    ).toMatchObject({ status: 202 })
    await server.analytik.trackGoal({ site: siteId, name: 'signup', url: 'https://example.com/pricing', request })
    expect(await keys(siteId, 'page')).toEqual(['/pricing'])
    expect(await keys(siteId, 'goal')).toEqual(['signup'])
    expect(await keys(siteId, 'source')).toEqual(['news'])
    const overview = await server.adminJson<{ visitors: { value: number } }>(`/sites/${siteId}/overview?${RANGE}`)
    // One visitor: the page view and the goal came from the same request address and browser.
    expect(overview.visitors.value).toBe(1)
  })

  it('drops events from an ignored address without an error', async () => {
    server = await testServer(kind)
    const siteId = (await server.createSite({ ignoredIps: ['203.0.113.9'] })).site.id
    const result = await server.analytik.trackGoal({
      site: siteId,
      name: 'signup',
      url: 'https://example.com/',
      request: visitor(),
    })
    expect(result).toMatchObject({ status: 202, filtered: 'ignored-ip' })
    expect(await keys(siteId, 'goal')).toEqual([])
  })

  it('takes the visitor and session ids of a persistent site, and counts as strict without them', async () => {
    server = await testServer(kind)
    const siteId = (await server.createSite({ privacyMode: 'persistent' })).site.id
    const missing = await server.analytik.trackGoal({ site: siteId, name: 'x', url: 'https://example.com/' })
    expect(missing).toMatchObject({ status: 202 })
    expect((missing as { visitorId: string }).visitorId).not.toBe('visitor-0001')
    const ok = await server.analytik.trackGoal({
      site: siteId,
      name: 'x',
      url: 'https://example.com/',
      visitorId: 'visitor-0001',
      sessionId: 'session-0001',
    })
    expect(ok).toMatchObject({ status: 202, visitorId: 'visitor-0001' })
  })

  it('answers an unknown site with the invalid_site code', async () => {
    server = await testServer(kind)
    const result = await server.analytik.trackPageview({ site: 'nosuchsite12', url: 'https://example.com/' })
    expect(result).toMatchObject({ status: 404, code: 'invalid_site' })
  })
})

describe('error codes', () => {
  let server: TestServer
  afterEach(() => server.close())

  it('come with every error body, and only from the documented list', async () => {
    server = await testServer()
    const codeOf = async (response: Response | Promise<Response>): Promise<string> =>
      ((await (await response).json()) as { code: string }).code
    const codes = await Promise.all([
      codeOf(server.request('/event', { method: 'POST', body: '{nope' })),
      codeOf(server.event({ w: 'nosuchsite12', t: 'pageview', u: 'https://example.com/' })),
      codeOf(server.admin('/sites/nosuchsite12')),
      codeOf(server.request('/sites')),
      codeOf(server.request('/nowhere')),
      codeOf(server.admin('/sites', { method: 'POST', json: {} })),
    ])
    expect(codes).toEqual([
      'invalid_body',
      'invalid_site',
      'invalid_site',
      'unauthorized',
      'not_found',
      'invalid_request',
    ])
    for (const code of codes) expect(ERROR_CODES).toContain(code)
  })
})
