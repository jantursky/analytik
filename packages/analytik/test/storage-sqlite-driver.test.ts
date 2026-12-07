import { describe, expect, it } from 'vitest'

import { openSqlite } from '../src/storage/sqlite-driver'

const missing = Object.assign(new Error('No such built-in module: node:sqlite'), { code: 'ERR_UNKNOWN_BUILTIN_MODULE' })

describe('openSqlite', () => {
  it('opens a database where the module exists', async () => {
    const db = await openSqlite(':memory:')
    expect(db.all('SELECT 1 AS one', [])).toEqual([{ one: 1 }])
    db.close()
  })

  it('explains what to use instead when no SQLite module exists, and keeps the original error', async () => {
    const error = await openSqlite(':memory:', () => Promise.reject(missing)).catch((reason: unknown) => reason)
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toContain('bun:sqlite or node:sqlite')
    expect((error as Error).message).toContain('D1')
    expect((error as Error).message).toContain('Postgres')
    expect((error as Error).cause).toBe(missing)
  })

  it('lets any other failure of the module through unchanged', async () => {
    const broken = new Error('database is locked')
    await expect(openSqlite(':memory:', () => Promise.reject(broken))).rejects.toBe(broken)
  })
})
