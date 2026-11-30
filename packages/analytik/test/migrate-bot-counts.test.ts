import { describe, expect, it } from 'vitest'

import { applyMigrations } from '../src/storage/migrator'
import { memoryStorage } from '../src/storage/memory'
import { migrations } from '../src/storage/migrations/sqlite'

const MIGRATION_0016 = migrations.findIndex((migration) => migration.version === '0016_bot_counts')

describe('0016_bot_counts', () => {
  it('folds bot_requests rows into 15-minute slots with exact totals, then drops the old table', async () => {
    const storage = memoryStorage()
    await applyMigrations(storage, migrations.slice(0, MIGRATION_0016))
    const base = Date.UTC(2026, 2, 16, 10)
    const rows: [string, number, string, string][] = [
      ['site_a', base + 1 * 60_000, 'GPTBot', '/a'],
      ['site_a', base + 2 * 60_000, 'GPTBot', '/a'],
      ['site_a', base + 14 * 60_000, 'GPTBot', '/a'],
      ['site_a', base + 16 * 60_000, 'GPTBot', '/a'],
      ['site_a', base + 16 * 60_000, 'Googlebot', '/'],
      ['site_b', base + 1 * 60_000, 'GPTBot', '/a'],
    ]
    for (const [site, ts, crawler, path] of rows) {
      await storage.run(
        "INSERT INTO bot_requests (site_id, ts, crawler, category, path) VALUES (?, ?, ?, 'training', ?)",
        [site, ts, crawler, path],
      )
    }

    const result = await applyMigrations(storage, migrations.slice(MIGRATION_0016, MIGRATION_0016 + 1))
    expect(result.applied).toEqual(['0016_bot_counts'])

    const totals = await storage.query<{ site_id: string; total: number }>(
      'SELECT site_id, SUM(requests) AS total FROM bot_counts GROUP BY site_id ORDER BY site_id',
    )
    expect(totals).toEqual([
      { site_id: 'site_a', total: 5 },
      { site_id: 'site_b', total: 1 },
    ])

    const slots = await storage.query<{ slot: number; crawler: string; path: string; requests: number }>(
      'SELECT slot, crawler, path, requests FROM bot_counts WHERE site_id = ? ORDER BY slot, crawler',
      ['site_a'],
    )
    expect(slots).toEqual([
      { slot: base, crawler: 'GPTBot', path: '/a', requests: 3 },
      { slot: base + 15 * 60_000, crawler: 'GPTBot', path: '/a', requests: 1 },
      { slot: base + 15 * 60_000, crawler: 'Googlebot', path: '/', requests: 1 },
    ])
    expect(slots.every((row) => row.slot % (15 * 60_000) === 0)).toBe(true)

    await expect(storage.query('SELECT 1 FROM bot_requests')).rejects.toThrow()
  })
})
