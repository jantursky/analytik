import { execFile } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { type Server, createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { runCli } from '../src/cli/run'
import { sqliteStorage } from '../src/storage/sqlite'
import { openSqlite } from '../src/storage/sqlite-driver'

const packageDir = fileURLToPath(new URL('..', import.meta.url))
const { version } = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8')) as { version: string }

interface Run {
  code: number
  stdout: string
  stderr: string
}

/** Runs the CLI from source in its own process, like `npx analytik` would: the smoke test of the real entry file. */
function cliProcess(...args: string[]): Promise<Run> {
  return new Promise((resolve) => {
    execFile('bun', ['src/cli.ts', ...args], { cwd: packageDir }, (error, stdout, stderr) => {
      resolve({ code: error ? Number(error.code ?? 1) : 0, stdout, stderr })
    })
  })
}

/** Runs the commands in this process with nothing real behind `create` and `menubar`, so the coverage sees them. */
async function cli(...args: string[]): Promise<Run> {
  let stdout = ''
  let stderr = ''
  const unused = () => {
    throw new Error('not used by these tests')
  }
  const code = await runCli(args, {
    out: (line) => void (stdout += `${line}\n`),
    err: (line) => void (stderr += `${line}\n`),
    write: (text) => void (stdout += text),
    env: {},
    stdin: Readable.from([]),
    create: { run: unused, log: unused, random: unused },
    menubar: {
      platform: 'linux',
      releases: unused,
      download: unused,
      unzip: unused,
      install: unused,
      open: unused,
      log: unused,
    },
  })
  return { code, stdout, stderr }
}

const temp = (name: string) => join(mkdtempSync(join(tmpdir(), 'analytik-cli-')), name)

let health: Server
let healthUrl = ''

beforeAll(async () => {
  health = createServer((request, response) => {
    const ok = request.url === '/api/health'
    response.writeHead(ok ? 200 : 503, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ ok }))
  })
  await new Promise<void>((resolve) => health.listen(0, '127.0.0.1', resolve))
  const address = health.address()
  healthUrl = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`
})

afterAll(() => {
  health.close()
})

describe('analytik CLI', { timeout: 30_000 }, () => {
  it('prints usage and the version', async () => {
    const help = await cliProcess('--help')
    expect(help.code).toBe(0)
    expect(help.stdout).toContain('seed --db <url> [--days 30] [--seed 1]')
    expect(help.stdout).toContain('import --from umami|simple-analytics')
    expect(help.stdout).toContain('[--password <pw>]')
    expect(help.stdout).toContain('purge --db <url> --site <id> --before <date>')
    expect(help.stdout).toContain('export --db <url> --site <id> --out <file>')
    expect(help.stdout).toContain('menubar [--dir <folder>]')
    expect(help.stdout).toContain('erase --db <url> --site <id> --visitor <id> | --email <address>')
    expect((await cliProcess()).stdout).toContain('Usage: analytik')
    expect((await cliProcess('--version')).stdout.trim()).toBe(version)
    expect((await cli('--version')).stdout.trim()).toBe(version)
    expect((await cli()).stdout).toContain('Usage: analytik')
  })

  it('rejects unknown commands and options with exit code 2', async () => {
    const unknown = await cli('launch')
    expect(unknown.code).toBe(2)
    expect(unknown.stderr).toContain('Unknown command "launch"')
    expect((await cli('migrate', '--nope')).code).toBe(2)
    expect((await cli('migrate')).stderr).toContain('Missing --db')
    expect((await cli('seed', '--db', ':memory:', '--days', 'many')).stderr).toContain('--days must be a whole number')
  })

  it('prints an entry file for each target', async () => {
    expect((await cli('init')).stdout).toContain('d1Storage(env.DB)')
    expect((await cli('init', '--target', 'vercel')).stdout).toContain(
      'postgresStorage(postgres(process.env.DATABASE_URL',
    )
    const bun = await cli('init', '--target', 'bun')
    expect(bun.stdout).toContain('password: Bun.env.ADMIN_PASSWORD!,')
    expect(bun.stdout).not.toContain("?? ''")
    expect(bun.stderr).toContain('Set ADMIN_PASSWORD and SESSION_SECRET')
    expect((await cli('init', '--target', 'node')).stdout).toContain("from '@hono/node-server'")
    expect((await cli('init', '--target', 'deno')).code).toBe(2)
  })

  it('migrates, seeds and checks a SQLite database', async () => {
    const db = temp('analytik.db')
    expect((await cli('doctor', '--db', db)).stdout).toContain('✗ schema not up to date')
    const migrate = await cli('migrate', '--db', db)
    expect(migrate).toMatchObject({
      code: 0,
      stdout:
        'Applied 0001_init, 0002_imported, 0003_ignore_admins, 0004_bot_requests, 0005_notifications, 0006_share_links, 0007_annotations, 0008_goal_targets, 0009_vitals, 0010_site_sync, 0011_hot_indexes, 0012_event_name_index, 0013_outbound_webhooks, 0014_api_keys, 0015_api_key_allowlist, 0016_bot_counts, 0017_path_rules_dimensions, 0018_event_keys, 0019_version_dimensions, 0020_channel_rules, 0021_alert_rules, 0022_search_console, 0023_domain_rating, 0024_subscription_starts, 0025_page_goals, 0026_locked_links\n',
    })
    expect((await cli('migrate', '--db', `sqlite:${db}`)).stdout).toBe('Already up to date (0026_locked_links)\n')
    const seed = await cli('seed', '--db', db, '--days', '2', '--seed', '5')
    expect(seed.code).toBe(0)
    expect(seed.stdout).toMatch(/Seeded site demo \(API key ak_demo0005\w+\)/)
    const doctor = await cliProcess('doctor', '--db', db, '--url', healthUrl)
    expect(doctor.code).toBe(0)
    expect(doctor.stdout).toContain('✓ Bun')
    expect(doctor.stdout).toContain('✓ database reachable (sqlite)')
    expect(doctor.stdout).toContain('✓ schema up to date (0026_locked_links)')
    expect(doctor.stdout).toContain(`✓ ${healthUrl}/api/health answered 200`)

    const storage = sqliteStorage(db)
    const [row] = await storage.query<{ n: number }>('SELECT COUNT(*) AS n FROM sessions')
    expect(row?.n).toBeGreaterThan(0)
    await storage.close?.()
  })

  it('erases one visitor from a database, and asks for exactly one selector', async () => {
    const db = temp('analytik.db')
    await cli('migrate', '--db', db)
    await cli('seed', '--db', db, '--days', '2', '--seed', '5')
    const storage = sqliteStorage(db)
    const [seeded] = await storage.query<{ id: string }>('SELECT id FROM visitors LIMIT 1')
    const visitor = seeded?.id ?? ''
    expect(visitor).not.toBe('')

    const erased = await cli('erase', '--db', db, '--site', 'demo', '--visitor', visitor)
    expect(erased.code).toBe(0)
    expect(erased.stdout).toContain('Erased from demo:')
    expect(erased.stdout).toMatch(/visitors: 1/)
    expect(await storage.query('SELECT 1 FROM visitors WHERE id = ?', [visitor])).toEqual([])
    expect(await storage.query('SELECT 1 FROM sessions WHERE visitor_id = ?', [visitor])).toEqual([])
    await storage.close?.()

    for (const args of [[], ['--visitor', 'a', '--email', 'b@c.d']]) {
      const refused = await cli('erase', '--db', db, '--site', 'demo', ...args)
      expect(refused.code).toBe(2)
      expect(refused.stderr).toContain('Pass exactly one of --visitor <id> or --email <address>')
    }
    expect((await cli('erase', '--db', db, '--visitor', 'a')).stderr).toContain('Missing --site')
  })

  describe('export and purge', () => {
    const seeded = async () => {
      const db = temp('backup.db')
      await cli('migrate', '--db', db)
      await cli('seed', '--db', db, '--days', '5', '--seed', '2')
      return db
    }
    const events = async (db: string) => {
      const storage = sqliteStorage(db)
      const [row] = await storage.query<{ n: number }>('SELECT COUNT(*) AS n FROM events')
      await storage.close?.()
      return Number(row?.n)
    }

    it('writes the whole site as lines and prints the row counts', async () => {
      const db = await seeded()
      const out = temp('backup.ndjson')
      const run = await cli('export', '--db', db, '--site', 'demo', '--out', out)
      expect(run.code).toBe(0)
      const lines = readFileSync(out, 'utf8').trimEnd().split('\n')
      expect(JSON.parse(lines[0] ?? '')).toMatchObject({ version: 2, site: { id: 'demo' } })
      const stored = await events(db)
      expect(lines.filter((line) => (JSON.parse(line) as { table: string }).table === 'events')).toHaveLength(stored)
      expect(run.stdout).toContain(`events: ${stored}`)
      expect(run.stdout).toContain('sessions:')
    })

    it('writes one table as CSV', async () => {
      const db = await seeded()
      const out = temp('events.csv')
      const run = await cli(
        'export',
        '--db',
        db,
        '--site',
        'demo',
        '--out',
        out,
        '--format',
        'csv',
        '--table',
        'events',
      )
      expect(run.code).toBe(0)
      expect(readFileSync(out, 'utf8').split('\n')[0]).toContain('id,site_id')
      expect(run.stdout).toContain(`events: ${await events(db)}`)
    })

    it('deletes what is older than a date', async () => {
      const db = await seeded()
      const before = await events(db)
      const run = await cli('purge', '--db', db, '--site', 'demo', '--before', '2100-01-01')
      expect(run.code).toBe(0)
      expect(run.stdout).toContain(`events: ${before}`)
      expect(await events(db)).toBe(0)
    })

    it('reads the date in the site’s time zone', async () => {
      const db = await seeded()
      const storage = sqliteStorage(db)
      await storage.run("UPDATE sites SET timezone = 'Asia/Tokyo' WHERE id = 'demo'")
      // 31 January starts at 15:00 UTC on the 30th in Tokyo.
      for (const [id, ts] of [
        ['older', Date.UTC(2020, 0, 30, 14, 59)],
        ['on-the-day', Date.UTC(2020, 0, 30, 15, 1)],
      ] as const) {
        await storage.run(
          "INSERT INTO events (id, site_id, session_id, visitor_id, ts, type) VALUES (?, 'demo', 's', 'v', ?, 'pageview')",
          [id, ts],
        )
      }
      expect((await cli('purge', '--db', db, '--site', 'demo', '--before', '2020-01-31')).stdout).toContain(
        'events: 1\n',
      )
      expect(await storage.query("SELECT id FROM events WHERE id IN ('older', 'on-the-day')")).toEqual([
        { id: 'on-the-day' },
      ])
      await storage.close?.()
    })

    it('refuses bad input', async () => {
      const db = await seeded()
      expect((await cli('purge', '--db', db, '--site', 'demo', '--before', 'soon')).code).toBe(2)
      expect((await cli('purge', '--db', db, '--site', 'demo')).stderr).toContain('Missing --before')
      expect((await cli('export', '--db', db, '--site', 'demo')).stderr).toContain('Missing --out')
      expect((await cli('export', '--db', db, '--site', 'demo', '--out', 'x', '--format', 'xml')).code).toBe(2)
      expect((await cli('export', '--db', db, '--site', 'nope', '--out', temp('x'))).code).toBe(1)
    })
  })

  describe('import', () => {
    const fixtures = join(packageDir, 'test/fixtures/import')
    const umami = ['umami-events.csv', 'umami-sessions.csv', 'umami-event-data.csv'].flatMap((name) => [
      '--file',
      join(fixtures, name),
    ])

    const seeded = async () => {
      const db = temp('import.db')
      expect((await cli('seed', '--db', db, '--days', '1', '--seed', '3')).code).toBe(0)
      return db
    }
    const imported = async (db: string) => {
      const storage = sqliteStorage(db)
      const [row] = await storage.query<{ n: number }>('SELECT COUNT(*) AS n FROM sessions WHERE imported IS NOT NULL')
      await storage.close?.()
      return row?.n
    }

    it('imports Umami files, tells the files apart by their columns and recognises a repeat', async () => {
      const db = await seeded()
      const first = await cli('import', '--from', 'umami', ...umami, '--site', 'demo', '--db', db)
      expect(first.code).toBe(0)
      expect(first.stdout).toContain('Imported 3 visits and 5 events from umami into demo')
      expect(first.stdout).toContain('skipped rows: 4')
      expect(first.stdout).toContain('events row 6: created_at is missing or not a date')
      expect(await imported(db)).toBe(3)

      const again = await cli('import', '--from', 'umami', ...umami, '--site', 'demo', '--db', db)
      expect(again.stdout).toContain('Imported 0 visits and 0 events')
      expect(again.stdout).toContain('already there: 3 visits, 5 events')
      expect(await imported(db)).toBe(3)
    })

    it('imports a Simple Analytics file', async () => {
      const db = await seeded()
      const run = await cli(
        'import',
        ...['--from', 'simple-analytics', '--file', join(fixtures, 'simple-analytics.csv')],
        ...['--site', 'demo', '--db', db],
      )
      expect(run.stdout).toContain('Imported 3 visits and 5 events from simple-analytics into demo')
      expect(run.stdout).toContain('export row 6: made by a robot')
    })

    it('stores nothing and names the problem for a wrong file, a missing column or an unknown site', async () => {
      const db = await seeded()
      const events = join(fixtures, 'umami-events.csv')
      const wrong = await cli(
        'import',
        '--from',
        'umami',
        '--file',
        join(fixtures, 'simple-analytics.csv'),
        '--site',
        'demo',
        '--db',
        db,
      )
      expect(wrong).toMatchObject({ code: 1 })
      expect(wrong.stderr).toContain('is not an Umami export')

      const noEvents = await cli(
        'import',
        '--from',
        'umami',
        '--file',
        join(fixtures, 'umami-sessions.csv'),
        '--site',
        'demo',
        '--db',
        db,
      )
      expect(noEvents.stderr).toContain('no Umami events found')

      const lacking = temp('events.csv')
      writeFileSync(lacking, 'event_type,url_path\n1,/\n')
      const missing = await cli('import', '--from', 'umami', '--file', lacking, '--site', 'demo', '--db', db)
      expect(missing.stderr).toContain('lacks the column created_at, session_id')

      const site = await cli('import', '--from', 'umami', '--file', events, '--site', 'nope', '--db', db)
      expect(site.code).toBe(1)
      expect(site.stderr).toContain('site not found')
      expect(await imported(db)).toBe(0)
    })

    it('rejects bad arguments with exit code 2', async () => {
      expect((await cli('import', '--from', 'plausible', '--file', 'x', '--site', 's', '--db', ':memory:')).code).toBe(
        2,
      )
      expect((await cli('import', '--from', 'umami', '--site', 's', '--db', ':memory:')).stderr).toContain(
        'Missing --file',
      )
      expect((await cli('import', '--file', 'x', '--site', 's', '--db', ':memory:')).stderr).toContain('Missing --from')
      expect((await cli('import', '--from', 'umami', '--file', 'x', '--db', ':memory:')).stderr).toContain(
        'Missing --site',
      )
    })
  })

  it('prints the schema SQL for wrangler and points D1 migrations to it', async () => {
    const printed = await cli('migrate', '--print-sql', 'sqlite')
    expect(printed.code).toBe(0)
    const db = await openSqlite(':memory:')
    db.exec(printed.stdout)
    expect(db.all('SELECT version FROM schema_migrations', [])).toEqual([
      { version: '0001_init' },
      { version: '0002_imported' },
      { version: '0003_ignore_admins' },
      { version: '0004_bot_requests' },
      { version: '0005_notifications' },
      { version: '0006_share_links' },
      { version: '0007_annotations' },
      { version: '0008_goal_targets' },
      { version: '0009_vitals' },
      { version: '0010_site_sync' },
      { version: '0011_hot_indexes' },
      { version: '0012_event_name_index' },
      { version: '0013_outbound_webhooks' },
      { version: '0014_api_keys' },
      { version: '0015_api_key_allowlist' },
      { version: '0016_bot_counts' },
      { version: '0017_path_rules_dimensions' },
      { version: '0018_event_keys' },
      { version: '0019_version_dimensions' },
      { version: '0020_channel_rules' },
      { version: '0021_alert_rules' },
      { version: '0022_search_console' },
      { version: '0023_domain_rating' },
      { version: '0024_subscription_starts' },
      { version: '0025_page_goals' },
      { version: '0026_locked_links' },
    ])
    expect(db.all("SELECT name FROM sqlite_master WHERE name = 'payments'", [])).toHaveLength(1)
    db.close()
    const postgres = (await cli('migrate', '--print-sql', 'postgres')).stdout
    expect(postgres).toContain('-- 0001_init')
    expect(postgres).toContain('-- 0002_imported')
    expect(postgres).toContain('-- 0003_ignore_admins')
    expect(postgres).toContain('-- 0004_bot_requests')
    expect(postgres).toContain('-- 0005_notifications')
    expect(postgres).toContain('-- 0006_share_links')
    expect(postgres).toContain('-- 0007_annotations')
    expect(postgres).toContain('-- 0008_goal_targets')
    expect(postgres).toContain('-- 0009_vitals')
    expect(postgres).toContain('ALTER TABLE sessions ADD COLUMN imported TEXT')
    expect((await cli('migrate', '--print-sql', 'mysql')).code).toBe(2)
    const d1 = await cli('migrate', '--d1', 'analytik-db')
    expect(d1.code).toBe(1)
    expect(d1.stderr).toContain('wrangler d1 execute analytik-db --remote --file analytik-schema.sql')
  })

  it('reports failures from doctor with exit code 1', async () => {
    const failed = await cli('doctor', '--db', 'mysql://nope', '--url', `${healthUrl}/other/health`)
    expect(failed.code).toBe(1)
    expect(failed.stdout).toContain('✗ database: Unsupported database "mysql://nope"')
    expect(failed.stdout).toContain('/other/health answered 503')
    const unreachable = await cli('doctor', '--url', 'http://127.0.0.1:1')
    expect(unreachable.code).toBe(1)
    expect(unreachable.stdout).toContain('✗ http://127.0.0.1:1/api/health')
  })
})
