import { splitStatements } from './sql/statements'
import type { Migration, MigrationResult, Storage } from './types'

type Database = Pick<Storage, 'query' | 'run' | 'batch'>

const recorded = async (storage: Database): Promise<Set<string>> => {
  const rows = await storage.query<{ version: string }>('SELECT version FROM schema_migrations')
  return new Set(rows.map((row) => row.version))
}

/** The versions applied so far; creates the table that records them on the first run. */
async function prepare(storage: Database): Promise<Set<string>> {
  try {
    return await recorded(storage)
  } catch {
    // Creating only when missing keeps Postgres from logging an "already exists" notice on every start.
    try {
      await storage.run(
        'CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at BIGINT NOT NULL)',
      )
    } catch (error) {
      // Postgres can fail `IF NOT EXISTS` when another server creates the table at the same moment.
      return recorded(storage).catch(() => {
        throw error
      })
    }
    return recorded(storage)
  }
}

/**
 * Applies the migrations not yet recorded in `schema_migrations`, each in its own transaction. Safe when several
 * servers start at once: a migration is recorded before it runs, so a second server fails on that key and rolls back.
 */
export async function applyMigrations(storage: Database, migrations: readonly Migration[]): Promise<MigrationResult> {
  const done = await prepare(storage)
  const applied: string[] = []
  for (const migration of migrations) {
    if (done.has(migration.version)) continue
    try {
      await storage.batch([
        {
          sql: 'INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)',
          params: [migration.version, Date.now()],
        },
        ...splitStatements(migration.sql).map((sql) => ({ sql })),
      ])
    } catch (error) {
      // Another server applied it meanwhile; anything else is the migration's own failure.
      const now = await recorded(storage).catch(() => undefined)
      if (!now?.has(migration.version)) throw error
      continue
    }
    applied.push(migration.version)
  }
  return { applied, version: migrations.at(-1)?.version ?? null }
}
