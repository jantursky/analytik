import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { seedDemo, type SeedResult } from '../src/migrate/seed'
import { createAnalytik } from '../src/server'
import { DAY } from '../src/shared/time'
import type { Analytik } from '../src/server/types'
import type { Storage } from '../src/storage/types'
import { createStorage, storageKinds } from './helpers/databases'

const NOW = Date.UTC(2026, 3, 10, 12)
// SQLite and Postgres: the engines whose planners decide, so the checks that read their plans run on both.
const kinds = storageKinds().filter((kind) => kind === 'sqlite' || kind === 'postgres')

describe.each(kinds)('stats over 100,000 events on %s', (kind) => {
  let storage: Storage
  let analytik: Analytik
  let seeded: SeedResult
  const statements: { sql: string; params: unknown[] }[] = []

  beforeAll(async () => {
    storage = await createStorage(kind)
    await storage.migrate()
    seeded = await seedDemo(storage, { siteId: 'scale', now: NOW, days: 30, visitorsPerDay: 1200 })
    // The planner of Postgres chooses by statistics, which a bulk load has not gathered yet.
    if (storage.dialect === 'postgres')
      for (const table of ['sessions', 'events', 'payments']) await storage.run(`ANALYZE ${table}`)
    const recording: Storage = new Proxy(storage, {
      get(target, key) {
        if (key === 'query') {
          return (sql: string, params: unknown[] = []) => {
            statements.push({ sql, params })
            return target.query(sql, params)
          }
        }
        const value: unknown = Reflect.get(target, key)
        return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value
      },
    })
    analytik = createAnalytik({
      storage: recording,
      admin: { password: 'scale-test-password', secret: 'scale-test-secret-0123456789abcdef' },
      now: () => NOW,
    })
  }, 120_000)
  afterAll(() => storage.close?.())

  it('holds the volume it was asked for and counts all of it', async () => {
    expect(seeded.counts.events).toBeGreaterThanOrEqual(100_000)
    const [events] = await storage.query<{ n: number | string }>('SELECT COUNT(*) AS n FROM events')
    expect(Number(events?.n)).toBe(seeded.counts.events)
    const overview = await analytik.stats.overview('scale', { from: 0, to: NOW + 1 })
    expect(overview.sessions.value).toBe(seeded.counts.sessions)
    expect(overview.visitors.value).toBe(seeded.counts.visitors)
  })

  it('reads the main stats queries through an index', async () => {
    // One day of the month: a range the planner can answer from an index even where it would scan for all of it.
    const query = { from: NOW - DAY, to: NOW }
    statements.length = 0
    await analytik.stats.overview('scale', query)
    await analytik.stats.timeseries('scale', { ...query, interval: 'hour' })
    await analytik.stats.breakdown('scale', 'page', query)
    await analytik.stats.breakdown('scale', 'country', query)
    const reads = statements.filter(
      ({ sql }) =>
        /^\s*(SELECT|WITH)/i.test(sql) && /\b(events|sessions|payments)\b/.test(sql) && !sql.includes('FROM sites'),
    )
    expect(reads.length).toBeGreaterThan(5)
    for (const { sql, params } of reads) {
      const explained =
        storage.dialect === 'postgres'
          ? (await storage.query<Record<string, string>>(`EXPLAIN ${sql}`, params))
              .map((row) => Object.values(row)[0])
              .join('\n')
          : (await storage.query<{ detail: string }>(`EXPLAIN QUERY PLAN ${sql}`, params))
              .map((row) => row.detail)
              .join('\n')
      const label = sql.replace(/\s+/g, ' ').slice(0, 80)
      if (storage.dialect === 'postgres') {
        expect(explained, label).toMatch(/Index (Only )?Scan|Bitmap Index Scan/)
        // The range is read through an index. A hash join may still read `sessions` whole: that is the planner's cost
        // choice for few events, not a missing index (its key is the primary key).
        expect(explained, `${label}\n${explained}`).not.toMatch(/Seq Scan on (events|payments)/)
      } else {
        expect(explained, label).toMatch(/USING (COVERING )?INDEX/)
        // A bare `SCAN s` reads the whole table; `SCAN b` is a small built-in list and `SCAN s USING …` an index.
        expect(explained, label).not.toMatch(/\bSCAN (e|s|p|fe|events|sessions|payments)\b(?! USING)/)
      }
    }
  })
})

describe.each(kinds)('funnels over 300,000 events on %s', (kind) => {
  let storage: Storage
  let analytik: Analytik
  let seeded: SeedResult

  beforeAll(async () => {
    storage = await createStorage(kind)
    await storage.migrate()
    seeded = await seedDemo(storage, { siteId: 'scale', now: NOW, days: 30, visitorsPerDay: 3800 })
    if (storage.dialect === 'postgres')
      for (const table of ['sessions', 'events', 'payments']) await storage.run(`ANALYZE ${table}`)
    analytik = createAnalytik({
      storage,
      admin: { password: 'scale-test-password', secret: 'scale-test-secret-0123456789abcdef' },
      now: () => NOW,
      statsCache: { ttlMs: 0 },
    })
  }, 300_000)
  afterAll(() => storage.close?.())

  it('counts every event of the range, with no cut, as an in-memory pass over the same rows does', async () => {
    expect(seeded.counts.events).toBeGreaterThanOrEqual(300_000)
    const funnels = await storage.query<{ id: string; steps: string }>(
      'SELECT id, steps FROM funnels WHERE site_id = ?',
      ['scale'],
    )
    expect(funnels.length).toBeGreaterThan(0)
    const rows = await storage.query<{ visitor_id: string; type: string; name: string | null; path: string | null }>(
      'SELECT visitor_id, type, name, path FROM events WHERE site_id = ? ORDER BY ts, id',
      ['scale'],
    )
    expect(rows.length).toBe(seeded.counts.events)
    for (const { id, steps: json } of funnels) {
      const steps = JSON.parse(json) as { type: 'page' | 'goal'; match: string }[]
      const reached = new Map<string, number>()
      for (const row of rows) {
        const at = reached.get(row.visitor_id) ?? 0
        const step = steps[at]
        if (!step) continue
        const hit =
          step.type === 'goal'
            ? row.type === 'goal' && row.name === step.match
            : row.type === 'pageview' &&
              (step.match.endsWith('*')
                ? (row.path ?? '').startsWith(step.match.slice(0, -1))
                : row.path === step.match)
        if (hit) reached.set(row.visitor_id, at + 1)
      }
      const expected = steps.map((_, index) => [...reached.values()].filter((done) => done > index).length)
      const result = await analytik.stats.funnel('scale', id, { from: 0, to: NOW + 1 })
      expect(result?.truncated).toBe(false)
      expect(result?.steps.map((step) => step.visitors)).toEqual(expected)
      expect(expected[0]).toBeGreaterThan(0)
    }
  }, 300_000)
})
