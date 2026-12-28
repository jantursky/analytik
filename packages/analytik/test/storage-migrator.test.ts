import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import postgres from 'postgres'
import { describe, expect, it } from 'vitest'

import { applyMigrations } from '../src/storage/migrator'
import { memoryStorage } from '../src/storage/memory'
import { migrations as postgresMigrations } from '../src/storage/migrations/postgres'
import { migrations as sqliteMigrations } from '../src/storage/migrations/sqlite'
import { postgresStorage } from '../src/storage/postgres'
import { sqliteStorage } from '../src/storage/sqlite'
import type { Storage } from '../src/storage/types'
import { freshPostgresUrl, postgresOptions, postgresUrl } from './helpers/databases'

/** Two storages on one database, as two servers that start together have. */
type Pair = () => Promise<[Storage, Storage]>

const databases: [name: string, open: Pair, migrations: typeof sqliteMigrations][] = [
  [
    'a SQLite file',
    () => {
      const file = join(mkdtempSync(join(tmpdir(), 'analytik-migrator-')), 'test.db')
      return Promise.resolve([sqliteStorage(file), sqliteStorage(file)])
    },
    sqliteMigrations,
  ],
]
if (postgresUrl()) {
  databases.push([
    'Postgres',
    async () => {
      const options = { ...postgresOptions(await freshPostgresUrl()), max: 2, onnotice: () => {} }
      return [postgresStorage(postgres(options)), postgresStorage(postgres(options))]
    },
    postgresMigrations,
  ])
}

describe.each(databases)('servers starting together on %s', (_, open, migrations) => {
  it.each([
    ['an empty database', 0],
    ['a database that is several versions behind', 16],
  ])('both migrate %s', async (_, behind) => {
    const [first, second] = await open()
    if (behind) await applyMigrations(first, migrations.slice(0, behind))
    const results = await Promise.all([first.migrate(), second.migrate()])
    const all = migrations.map((migration) => migration.version)
    const rows = await first.query<{ version: string }>('SELECT version FROM schema_migrations ORDER BY version')
    expect(rows.map((row) => row.version)).toEqual(all)
    // Each migration took effect once, on one of the two.
    expect(results.flatMap((result) => result.applied).sort()).toEqual(all.slice(behind))
    await Promise.all([first.close?.(), second.close?.()])
  })
})

describe('a migration that fails', () => {
  it('throws its own error and is not recorded', async () => {
    const storage = memoryStorage()
    const broken = [...sqliteMigrations, { version: '9999_broken', sql: 'ALTER TABLE nowhere ADD COLUMN x TEXT' }]
    await expect(applyMigrations(storage, broken)).rejects.toThrow(/nowhere/)
    expect(await storage.query("SELECT version FROM schema_migrations WHERE version = '9999_broken'")).toEqual([])
    await storage.close?.()
  })
})
