import { applyMigrations } from './migrator'
import { migrations } from './migrations/sqlite'
import { normalizeParams } from './sql/statements'
import type { Dialect, Storage } from './types'

/** The part of a synchronous SQLite driver the storage needs. */
export interface SqliteConnection {
  all(sql: string, params: unknown[]): unknown[]
  run(sql: string, params: unknown[]): number
  exec(sql: string): void
  close(): void
}

interface Prepared {
  all(...params: unknown[]): unknown[]
  run(...params: unknown[]): { changes: number | bigint }
}

interface Driver {
  prepare(sql: string): Prepared
  exec(sql: string): void
  close(): void
}

function wrap(db: Driver): SqliteConnection {
  const cache = new Map<string, Prepared>()
  const prepare = (sql: string) => {
    let statement = cache.get(sql)
    if (!statement) {
      statement = db.prepare(sql)
      cache.set(sql, statement)
    }
    return statement
  }
  return {
    all: (sql, params) => prepare(sql).all(...params),
    run: (sql, params) => Number(prepare(sql).run(...params).changes),
    exec: (sql) => db.exec(sql),
    close: () => db.close(),
  }
}

// Variables keep bundlers from resolving these at build time; only the one for the current runtime loads.
const BUN_SQLITE = 'bun:sqlite'
const NODE_SQLITE = 'node:sqlite'

/** Whether an import failed because the module does not exist here, as opposed to a failure of the module itself. */
function isMissingModule(error: unknown): boolean {
  const { code, message } = error as { code?: string; message: string }
  return (
    code === 'ERR_UNKNOWN_BUILTIN_MODULE' ||
    code === 'ERR_MODULE_NOT_FOUND' ||
    code === 'MODULE_NOT_FOUND' ||
    /cannot find module|no such built-in module|failed to resolve|unknown builtin/i.test(message)
  )
}

/** Opens a database with `bun:sqlite` on Bun and `node:sqlite` on Node. */
export async function openSqlite(
  filename: string,
  // Replaced in tests, which cannot make the real import fail.
  importModule: (name: string) => Promise<unknown> = (name) => import(/* @vite-ignore */ name),
): Promise<SqliteConnection> {
  let db: Driver
  const runtime = 'Bun' in globalThis ? 'Bun' : 'this runtime'
  try {
    if ('Bun' in globalThis) {
      const { Database } = (await importModule(BUN_SQLITE)) as {
        Database: new (filename: string, options: { create: boolean }) => Driver
      }
      db = new Database(filename, { create: true })
    } else {
      const { DatabaseSync } = (await importModule(NODE_SQLITE)) as {
        DatabaseSync: new (filename: string) => Driver
      }
      db = new DatabaseSync(filename)
    }
  } catch (error) {
    if (!isMissingModule(error)) throw error
    throw new Error(
      `SQLite storage needs bun:sqlite or node:sqlite, and ${runtime} has neither. ` +
        'On Cloudflare Workers, Vercel Edge and Deno use D1 (analytik/storage/d1) or Postgres (analytik/storage/postgres); ' +
        'for tests use analytik/storage/memory on Node 22.5 or later or on Bun.',
      { cause: error },
    )
  }
  db.exec('PRAGMA busy_timeout = 5000')
  if (filename !== ':memory:') db.exec('PRAGMA journal_mode = WAL')
  return wrap(db)
}

/** A Storage over a synchronous SQLite connection that opens on first use. */
export function connectionStorage(open: () => Promise<SqliteConnection>, dialect: Dialect): Storage {
  let connection: Promise<SqliteConnection> | undefined
  const db = () => (connection ??= open())

  const storage: Storage = {
    dialect,
    migrate: () => applyMigrations(storage, migrations),
    async query<T>(sql: string, params?: unknown[]) {
      return (await db()).all(sql, normalizeParams(params)) as T[]
    },
    async run(sql, params) {
      return { changes: (await db()).run(sql, normalizeParams(params)) }
    },
    async batch(statements) {
      const conn = await db()
      // The driver is synchronous, so nothing else can run between BEGIN and COMMIT.
      conn.exec('BEGIN')
      try {
        for (const statement of statements) conn.run(statement.sql, normalizeParams(statement.params))
        conn.exec('COMMIT')
      } catch (error) {
        conn.exec('ROLLBACK')
        throw error
      }
    },
    async close() {
      if (connection) (await connection).close()
      connection = undefined
    },
  }
  return storage
}
