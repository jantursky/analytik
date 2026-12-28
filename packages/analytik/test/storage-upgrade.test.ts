import { afterEach, describe, expect, it } from 'vitest'

import { applyMigrations } from '../src/storage/migrator'
import { migrations as postgresMigrations } from '../src/storage/migrations/postgres'
import { migrations as sqliteMigrations } from '../src/storage/migrations/sqlite'
import type { Storage } from '../src/storage/types'
import { createStorage, storageKinds } from './helpers/databases'

const NOON = Date.UTC(2026, 2, 16, 12)

/** Totals a site's owner would notice changing. Bot requests are rows before `0016` and counts after it. */
async function totals(storage: Storage, bots: 'bot_requests' | 'bot_counts') {
  const one = async (sql: string) => {
    const [row] = await storage.query<Record<string, number | string>>(sql)
    return Object.fromEntries(Object.entries(row ?? {}).map(([key, value]) => [key, Number(value)]))
  }
  return {
    sites: await one('SELECT COUNT(*) AS n FROM sites'),
    visitors: await one('SELECT COUNT(*) AS n FROM visitors'),
    sessions: await one(
      'SELECT COUNT(*) AS n, SUM(pageviews) AS pageviews, SUM(goals) AS goals, SUM(duration) AS duration FROM sessions',
    ),
    events: await one('SELECT COUNT(*) AS n, COUNT(DISTINCT visitor_id) AS visitors FROM events'),
    payments: await one('SELECT COUNT(*) AS n, SUM(amount) AS amount, SUM(renewal) AS renewals FROM payments'),
    bots: await one(`SELECT ${bots === 'bot_counts' ? 'SUM(requests)' : 'COUNT(*)'} AS n FROM ${bots}`),
  }
}

/** Rows written the way the first releases wrote them: only columns their schema had. */
async function fill(storage: Storage): Promise<void> {
  await storage.run(
    `INSERT INTO sites (id, name, domain, api_key_hash, created_at) VALUES ('s', 'Site', 'example.com', 'hash', ?)`,
    [NOON],
  )
  for (let i = 0; i < 25; i++) {
    const visitor = `visitor-${i % 10}`
    const at = NOON + i * 60_000
    await storage.batch([
      {
        sql: 'INSERT INTO visitors (site_id, id, first_seen) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
        params: ['s', visitor, at],
      },
      {
        sql: `INSERT INTO sessions (site_id, id, visitor_id, started_at, last_seen_at, duration, pageviews, goals, source, channel)
              VALUES ('s', ?, ?, ?, ?, 30000, 2, 1, 'direct', 'Direct')`,
        params: [`session-${i}`, visitor, at, at],
      },
      ...['pageview', 'pageview', 'goal'].map((type, index) => ({
        sql: `INSERT INTO events (id, site_id, session_id, visitor_id, ts, type, name, path) VALUES (?, 's', ?, ?, ?, ?, ?, '/')`,
        params: [`event-${i}-${index}`, `session-${i}`, visitor, at, type, type === 'goal' ? 'signup' : null],
      })),
    ])
  }
  for (const [id, amount, kind, renewal] of [
    ['pay-1', 4900, 'payment', 0],
    ['pay-2', 4900, 'payment', 1],
    ['refund-1', -900, 'refund', 0],
  ] as const) {
    await storage.run(
      `INSERT INTO payments (id, site_id, provider, ts, amount, kind, currency, renewal)
       VALUES (?, 's', 'api', ?, ?, ?, 'USD', ?)`,
      [id, NOON, amount, kind, renewal],
    )
  }
}

describe.each(storageKinds())('upgrading a database with data on %s', (kind) => {
  let storage: Storage
  afterEach(async () => {
    await storage.close?.()
  })

  it('keeps every total from the first schema to the newest', async () => {
    storage = await createStorage(kind)
    const migrations = storage.dialect === 'postgres' ? postgresMigrations : sqliteMigrations
    const upTo = (version: string) => migrations.slice(0, migrations.findIndex((m) => m.version === version) + 1)
    await applyMigrations(storage, upTo('0001_init'))
    await fill(storage)
    // Crawler requests came later than the first schema, and were folded into counts later still.
    await applyMigrations(storage, upTo('0015_api_key_allowlist'))
    for (let i = 0; i < 40; i++) {
      await storage.run(
        `INSERT INTO bot_requests (site_id, ts, crawler, category, path) VALUES ('s', ?, 'GPTBot', 'ai', ?)`,
        [NOON + i * 60_000, i % 2 ? '/a' : '/b'],
      )
    }
    const before = await totals(storage, 'bot_requests')
    expect(before.events).toEqual({ n: 75, visitors: 10 })

    const result = await storage.migrate()
    expect(result.version).toBe(migrations.at(-1)?.version)
    expect(await totals(storage, 'bot_counts')).toEqual(before)
  })
})
