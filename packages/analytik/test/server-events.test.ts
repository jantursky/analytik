import { afterEach, describe, expect, it } from 'vitest'

import { DAY, MINUTE } from '../src/shared/time'
import type { Site } from '../src/shared/types'
import { storageKinds } from './helpers/databases'
import { CHROME, PASSWORD, type TestServer, testServer } from './helpers/server'

describe.each(storageKinds())('POST /v1/events on %s', (kind) => {
  let server: TestServer
  let site: Site
  let key: string
  afterEach(() => server.close())

  async function setup(options: Record<string, unknown> = {}) {
    server = await testServer(kind)
    const created = await server.createSite(options)
    site = created.site
    key = created.apiKey
  }

  const post = (body: unknown, apiKey: string | null = key) =>
    server.request('/v1/events', {
      method: 'POST',
      headers: apiKey ? { authorization: `Bearer ${apiKey}` } : {},
      body: JSON.stringify(body),
    })
  const page = (extra: Record<string, unknown> = {}) => ({
    type: 'pageview',
    url: 'https://example.com/pricing?utm_source=news',
    ip: '203.0.113.9',
    userAgent: CHROME,
    ...extra,
  })
  const rows = (sql: string) => server.rows(sql)

  it('records a page view as the tracker would and needs a site key', async () => {
    await setup()
    expect((await post(page(), null)).status).toBe(401)
    expect((await post(page(), 'wrong')).status).toBe(401)
    const response = await post(page())
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ ok: true, accepted: 1, results: [{ status: 'accepted' }] })
    expect(await rows('SELECT entry_page, source, browser FROM sessions')).toEqual([
      { entry_page: '/pricing', source: 'news', browser: 'Chrome' },
    ])
  })

  it('records a goal with properties on the visitor of the same address and browser', async () => {
    await setup()
    await post(page())
    await post({
      type: 'goal',
      name: 'signup',
      props: { plan: 'pro' },
      url: 'https://example.com/',
      ip: '203.0.113.9',
      userAgent: CHROME,
    })
    expect((await rows('SELECT id FROM sessions')).length).toBe(1)
    expect(await rows("SELECT name, props FROM events WHERE type = 'goal'")).toEqual([
      { name: 'signup', props: '{"plan":"pro"}' },
    ])
  })

  it('keeps events without an address or key apart and groups them by key', async () => {
    await setup()
    const goal = { type: 'goal', name: 'signup', url: 'https://example.com/' }
    for (let batch = 0; batch < 6; batch++) {
      const response = await post(Array.from({ length: 100 }, () => goal))
      expect(await response.json()).toMatchObject({ accepted: 100 })
    }
    const counted = async () => {
      const [row] = await server.rows<{ goals: number | string; visitors: number | string }>(
        "SELECT COUNT(*) AS goals, COUNT(DISTINCT visitor_id) AS visitors FROM events WHERE type = 'goal'",
      )
      return [Number(row?.goals), Number(row?.visitors)]
    }
    expect(await counted()).toEqual([600, 600])
    // A user agent alone names nobody either.
    await post([
      { ...goal, userAgent: CHROME },
      { ...goal, userAgent: CHROME },
    ])
    expect(await counted()).toEqual([602, 602])
    await post([
      { ...goal, visitorKey: 'user-1' },
      { ...goal, visitorKey: 'user-1' },
    ])
    expect(await counted()).toEqual([604, 603])
  }, 60_000)

  it('takes a batch, reports each event and rejects too many', async () => {
    await setup()
    const response = await post([
      page(),
      { type: 'nope', url: 'https://example.com/' },
      page({ url: 'https://example.com/b' }),
    ])
    expect(await response.json()).toMatchObject({
      accepted: 2,
      results: [{ status: 'accepted' }, { status: 'error', code: 'invalid_request' }, { status: 'accepted' }],
    })
    expect((await post(Array.from({ length: 101 }, () => page()))).status).toBe(400)
    expect((await post([])).status).toBe(400)
  })

  it('answers a single refused event with its own status', async () => {
    await setup()
    expect((await post({ type: 'goal', url: 'https://example.com/' })).status).toBe(400)
    expect((await post(page({ url: 'https://other.org/' }))).status).toBe(403)
  })

  it('dates events and refuses dates that are too old, in the future or not dates', async () => {
    await setup()
    const at = server.now - 3 * 60 * MINUTE
    expect((await post(page({ timestamp: at }))).status).toBe(200)
    expect((await post(page({ timestamp: new Date(at).toISOString(), url: 'https://example.com/iso' }))).status).toBe(
      200,
    )
    expect(await rows('SELECT ts FROM events ORDER BY ts')).toEqual([{ ts: at }, { ts: at }])
    for (const timestamp of [server.now - 2 * DAY, server.now + 3_600_000, 'soon']) {
      expect((await post(page({ timestamp }))).status).toBe(400)
    }
  })

  it('records an event with the same idempotency key once, and again after the first one failed', async () => {
    await setup()
    const event = page({ idempotencyKey: 'order-1' })
    expect(await (await post(event)).json()).toMatchObject({ accepted: 1 })
    expect(await (await post(event)).json()).toMatchObject({ accepted: 0, results: [{ status: 'duplicate' }] })
    expect(await rows("SELECT id FROM events WHERE type = 'pageview'")).toHaveLength(1)
    // A refused event does not use up its key.
    const bad = page({ idempotencyKey: 'order-2', url: 'https://other.org/' })
    expect((await post(bad)).status).toBe(403)
    expect(await rows("SELECT key FROM event_keys WHERE key = 'order-2'")).toEqual([])
    // A key is free again after a day.
    server.advance(DAY + MINUTE)
    expect(await (await post(event)).json()).toMatchObject({ accepted: 1 })
    expect(await rows("SELECT key FROM event_keys WHERE key = 'order-1'")).toHaveLength(1)
  })

  it('follows the site: paused, ignored addresses, path rules and crawlers', async () => {
    await setup({ pathRules: [{ type: 'exclude', pattern: '/admin/**' }], ignoredIps: ['198.51.100.0/24'] })
    const filtered = async (event: Record<string, unknown>) =>
      ((await (await post(event)).json()) as { results: { filtered?: string }[] }).results[0]?.filtered
    expect(await filtered(page({ url: 'https://example.com/admin/x' }))).toBe('path-rule')
    expect(await filtered(page({ ip: '198.51.100.4' }))).toBe('ignored-ip')
    expect(await filtered(page({ userAgent: 'Googlebot/2.1 (+http://www.google.com/bot.html)' }))).toBe('bot')
    await server.admin(`/sites/${site.id}`, { method: 'PATCH', json: { paused: true } })
    expect(await filtered(page())).toBe('paused')
    expect(await rows('SELECT id FROM events')).toEqual([])
  })

  it('continues the sessions of a persistent site from the ids it is given', async () => {
    await setup({ privacyMode: 'persistent' })
    const ids = { visitorId: 'visitor-0001', sessionId: 'session-0001' }
    await post(page(ids))
    await post(page({ ...ids, url: 'https://example.com/two' }))
    expect(await rows('SELECT id, visitor_id, pageviews FROM sessions')).toEqual([
      { id: 'session-0001', visitor_id: 'visitor-0001', pageviews: 2 },
    ])
  })

  it('deletes its keys with the site', async () => {
    await setup()
    await post(page({ idempotencyKey: 'k' }))
    await server.admin(`/sites/${site.id}`, { method: 'DELETE', json: { confirm: 'example.com', password: PASSWORD } })
    expect(await rows('SELECT key FROM event_keys')).toEqual([])
  })
})
