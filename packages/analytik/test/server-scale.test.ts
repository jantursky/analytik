import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { BreakdownRow } from '../src/shared/types'
import { type TestServer, testServer } from './helpers/server'

// 25,000 sessions with four events each: 100,000 events. The assertions are counts and query plans, never timings, so
// they hold on a slow machine. Plans are read from the SQL the server actually ran, through `EXPLAIN QUERY PLAN`.

const SESSIONS = 25_000
const PER_SESSION = 4
const COUNTRIES = ['US', 'DE', 'FR', 'GB', 'SK', 'CZ', 'PL', 'NL']
const SOURCES = ['google', 'news.example.org', 'twitter', 'newsletter', 'Direct']
const PAGES = 50
const DAY = 86_400_000
const RANGE = 'from=2026-03-01&to=2026-03-30&tz=UTC'

interface Logged {
  sql: string
  params: unknown[]
}

describe('a site with 100,000 events', () => {
  let server: TestServer
  let siteId = ''
  const log: Logged[] = []

  beforeAll(async () => {
    server = await testServer('memory')
    siteId = (await server.createSite({ domain: 'scale.example' })).site.id
    const base = Date.UTC(2026, 2, 1)
    const batch: { sql: string; params: unknown[] }[] = []
    const flush = async () => {
      while (batch.length > 0) await server.storage.batch(batch.splice(0, 500))
    }
    for (let i = 0; i < SESSIONS; i++) {
      const start = base + (i % 29) * DAY + (i % 1000) * 60_000
      const visitor = `v${i % 15_000}`
      const session = `s${i}`
      const source = SOURCES[i % SOURCES.length] ?? 'Direct'
      batch.push({
        sql: `INSERT INTO sessions (site_id, id, visitor_id, started_at, last_seen_at, duration, pageviews, goals,
                entry_page, exit_page, referrer_domain, source, channel, country) VALUES (?, ?, ?, ?, ?, 30000, ?, ?, ?, ?, ?, ?, ?, ?)`,
        params: [
          siteId,
          session,
          visitor,
          start,
          start + 30_000,
          // Every tenth session ends with a goal instead of a fourth page view.
          i % 10 === 0 ? PER_SESSION - 1 : PER_SESSION,
          i % 10 === 0 ? 1 : 0,
          `/p${i % PAGES}`,
          `/p${(i + 2) % PAGES}`,
          source === 'Direct' ? null : source,
          source,
          source === 'Direct' ? 'Direct' : 'Referral',
          COUNTRIES[i % COUNTRIES.length],
        ],
      })
      for (let e = 0; e < PER_SESSION; e++) {
        const goal = e === PER_SESSION - 1
        // Every tenth session ends with a goal, the others with a third page view.
        const isGoal = goal && i % 10 === 0
        batch.push({
          sql: 'INSERT INTO events (id, site_id, session_id, visitor_id, ts, type, name, path) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          params: [
            `e${i}-${e}`,
            siteId,
            session,
            visitor,
            start + e * 1000,
            isGoal ? 'goal' : 'pageview',
            isGoal ? 'signup' : null,
            `/p${(i + e) % PAGES}`,
          ],
        })
      }
      if (batch.length >= 2000) await flush()
    }
    await flush()
    // From here on, record every statement the server runs.
    const query = server.storage.query.bind(server.storage)
    server.storage.query = (sql, params) => {
      log.push({ sql, params: params ?? [] })
      return query(sql, params)
    }
  }, 120_000)
  afterAll(() => server.close())

  const get = async <T>(path: string): Promise<T> => server.adminJson<T>(`/sites/${siteId}${path}`)
  const total = (rows: BreakdownRow[]) => rows.reduce((sum, row) => sum + row.visitors, 0)

  it('holds every seeded row', async () => {
    const [events] = await server.rows<{ n: number }>('SELECT COUNT(*) AS n FROM events WHERE site_id = ?', [siteId])
    expect(events?.n).toBe(SESSIONS * PER_SESSION)
  })

  it('breaks down by path with counts that add up', async () => {
    const rows = await get<BreakdownRow[]>(`/breakdown?${RANGE}&dimension=page&limit=100`)
    expect(rows).toHaveLength(PAGES)
    const goals = SESSIONS / 10
    expect(rows.reduce((sum, row) => sum + row.pageviews, 0)).toBe(SESSIONS * PER_SESSION - goals)
  })

  it('breaks down by country and by source across every session', async () => {
    const countries = await get<BreakdownRow[]>(`/breakdown?${RANGE}&dimension=country&limit=100`)
    expect(countries.map((row) => row.key).sort()).toEqual([...COUNTRIES].sort())
    const sources = await get<BreakdownRow[]>(`/breakdown?${RANGE}&dimension=source&limit=100`)
    expect(sources).toHaveLength(SOURCES.length)
    // Each session belongs to one country and one source; a visitor's sessions can differ, so only an upper bound.
    expect(total(countries)).toBeGreaterThanOrEqual(15_000)
    expect(total(sources)).toBeGreaterThanOrEqual(15_000)
  })

  it('counts the goals', async () => {
    const goals = await get<BreakdownRow[]>(`/breakdown?${RANGE}&dimension=goal`)
    expect(goals.map((row) => row.key)).toEqual(['signup'])
    expect(goals[0]?.visitors).toBeGreaterThan(0)
    expect(goals[0]?.sessions).toBe(SESSIONS / 10)
  })

  it('summarises visitors, page views and sessions', async () => {
    const overview = await get<{ visitors: { value: number }; pageviews: { value: number } }>(`/overview?${RANGE}`)
    expect(overview.pageviews.value).toBe(SESSIONS * PER_SESSION - SESSIONS / 10)
    expect(overview.visitors.value).toBe(15_000)
  })

  /** The plan of every statement the server ran for a request, as the lines `EXPLAIN QUERY PLAN` prints. */
  const plansFor = async (path: string): Promise<{ sql: string; plan: string[] }[]> => {
    log.length = 0
    await get(path)
    const ran = log.splice(0).filter((entry) => /^\s*(SELECT|WITH)/i.test(entry.sql))
    return Promise.all(
      ran.map(async (entry) => ({
        sql: entry.sql,
        plan: (await server.rows<{ detail: string }>(`EXPLAIN QUERY PLAN ${entry.sql}`, entry.params)).map(
          (row) => row.detail,
        ),
      })),
    )
  }

  /** Table scans in a plan. A co-routine's inner scan (`SCAN v`) reads a derived table, not a stored one. */
  const scans = (plans: { plan: string[] }[]): string[] =>
    plans.flatMap((entry) => entry.plan.filter((line) => /^SCAN (events|sessions|payments|visitors)\b/.test(line)))

  it.each(['source', 'country', 'page', 'referrer'])('reads the breakdown by %s through indexes', async (dimension) => {
    const plans = await plansFor(`/breakdown?${RANGE}&dimension=${dimension}&limit=100`)
    expect(plans.length).toBeGreaterThan(1)
    expect(scans(plans)).toEqual([])
    // The reads of the data search one of the time indexes, so a day of a big site is not a full scan.
    const searches = plans.flatMap((entry) => entry.plan).filter((line) => /^SEARCH (e|s|p) USING/.test(line))
    expect(searches.length).toBeGreaterThan(0)
  })

  it('reads goals with page goals through indexes, and filters by one', async () => {
    const define = (pageGoals: unknown) => server.admin(`/sites/${siteId}`, { method: 'PATCH', json: { pageGoals } })
    await define([{ name: 'Read the docs', path: '/docs/*' }])
    for (const path of [`/breakdown?${RANGE}&dimension=goal`, `/breakdown?${RANGE}&dimension=source&goal=Read*`]) {
      const plans = await plansFor(path)
      expect(scans(plans)).toEqual([])
    }
    await define([])
  })

  it('matches a payment to a checkout click without a pattern scan of the events', async () => {
    const shop = (await server.createSite({ domain: 'shop.example', privacyMode: 'persistent' })).site.id
    const ts = Date.UTC(2026, 2, 10, 12)
    await server.storage.batch([
      {
        sql: "INSERT INTO events (id, site_id, session_id, visitor_id, ts, type, name, path) VALUES ('c1', ?, 's1', 'buyer', ?, 'goal', 'begin_checkout', '/cart')",
        params: [shop, ts - 600_000],
      },
      {
        sql: "INSERT INTO events (id, site_id, session_id, visitor_id, ts, type, name, path) VALUES ('c2', ?, 's2', 'other', ?, 'goal', 'newsletter', '/')",
        params: [shop, ts - 500_000],
      },
    ])
    log.length = 0
    const { payment } = await server.analytik.recordPayment({
      siteId: shop,
      id: 'pay_scale',
      amount: 1000,
      currency: 'USD',
      ts,
    })
    // A goal whose name only contains a purchase word still counts, as before.
    expect(payment).toMatchObject({ visitorId: 'buyer', matchedBy: 'timing' })
    const ran = log.splice(0).filter((entry) => entry.sql.includes('MAX(e.ts)'))
    expect(ran).toHaveLength(1)
    expect(ran[0]?.sql).not.toMatch(/LIKE/i)
    const plan = (await server.rows<{ detail: string }>(`EXPLAIN QUERY PLAN ${ran[0]?.sql}`, ran[0]?.params)).map(
      (row) => row.detail,
    )
    expect(plan.filter((line) => /^SCAN e\b/.test(line))).toEqual([])
  })

  it('pages through an export without asking for everything at once', async () => {
    log.length = 0
    const response = await server.admin(`/sites/${siteId}/export?format=json`)
    expect(response.status).toBe(200)
    const reader = response.body?.getReader()
    if (!reader) throw new Error('the export has no body')
    let chunks = 0
    let bytes = 0
    let text = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      chunks++
      bytes += value.length
      text += new TextDecoder().decode(value)
    }
    const rows = text.split('\n').filter(Boolean)
    // One header line, then every visitor, session and event.
    const events = rows.filter((row) => row.includes('"table":"events"')).length
    expect(events).toBe(SESSIONS * PER_SESSION)
    expect(chunks).toBeGreaterThan(10)
    expect(bytes).toBeGreaterThan(1_000_000)
    // Every read of the data was a page: a LIMIT, never the whole table.
    const reads = log.filter((entry) => /FROM (events|sessions|visitors)/.test(entry.sql))
    expect(reads.length).toBeGreaterThan(5)
    for (const read of reads) expect(read.sql).toMatch(/LIMIT/i)
  }, 120_000)

  it('purges by retention, in bounded steps', async () => {
    const response = await server.admin(`/sites/${siteId}/data?before=2026-03-15`, { method: 'DELETE' })
    expect(response.ok).toBe(true)
    const [left] = await server.rows<{ n: number; first: number }>(
      'SELECT COUNT(*) AS n, MIN(ts) AS first FROM events WHERE site_id = ?',
      [siteId],
    )
    expect(left?.n).toBeLessThan(SESSIONS * PER_SESSION)
    expect(left?.first).toBeGreaterThanOrEqual(Date.UTC(2026, 2, 15))
  })
})
