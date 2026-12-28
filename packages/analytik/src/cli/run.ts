import { createWriteStream } from 'node:fs'
import { createInterface } from 'node:readline'
import { parseArgs } from 'node:util'

import pkg from '../../package.json'
import { CREATE_TARGETS, type CreateIo, type CreateTarget, createProject } from '../create'
import { installMenubar, type MenubarIo } from '../create/menubar'
import { upgradeProject } from '../create/upgrade'
import { runMcpStdio } from '../mcp-stdio'
import { openStorage, seedDemo } from '../migrate'
import { eraseVisitor } from '../server/stats/erase'
import { EXPORT_TABLES, exportCsvStream, exportNdjson } from '../server/stats/export'
import { purgeChunked } from '../server/stats/purge'
import { parseDate } from '../shared/time'
import { requireSite } from '../server/sites'
import type { ExportTable, VisitorSelector } from '../server/types'
import { importFiles } from '../migrate/import'
import { IMPORT_SOURCES, isImportSource } from '../shared/import/types'
import { migrations as postgresMigrations } from '../storage/migrations/postgres'
import { migrations } from '../storage/migrations/sqlite'
import type { Storage } from '../storage/types'

const USAGE = `Usage: analytik <command> [options]

Commands:
  create [dir] [--target cloudflare|vercel|docker] [--name <name>] [--password <pw>] [--no-deploy]
                                           Make a project that serves the dashboard; on Cloudflare, put it online
  upgrade [dir] [--no-deploy]              Update a project to the newest Analytik and deploy it
  init [--target worker|vercel|bun|node]   Print a server entry file to start from
  migrate --db <url>                       Create or update the database schema
  migrate --print-sql sqlite|postgres      Print the schema SQL (for wrangler d1 execute --file)
  seed --db <url> [--days 30] [--seed 1]   Fill a database with demo data
  import --from umami|simple-analytics|matomo|goatcounter|ga4|posthog --file <path>... --site <id> --db <url>
                                           Add the history of another analytics tool to a site
  erase --db <url> --site <id> --visitor <id> | --email <address>
                                           Delete everything held about one visitor (a data-subject request)
  purge --db <url> --site <id> --before <date>
                                           Delete a site's data older than a date (payments keep their amounts)
  export --db <url> --site <id> --out <file> [--format ndjson|csv] [--table visitors|sessions|events|payments]
                                           Write a site's data to a file, streamed in pages
  mcp --url <api address> [--key <key>]    Serve read-only MCP over standard input and output (key: --key or ANALYTIK_API_KEY)
  menubar [--dir <folder>] [--no-open]     Install the Mac menu bar app (macOS 14 or later) into Applications
  doctor [--db <url>] [--url <deployment>] Check the runtime, database and a deployment

Databases: postgres://user:pass@host/db, sqlite:<path>, a .db file path or :memory:

Options:
  -h, --help       Show this help
  -v, --version    Show the version`

const SAMPLES: Record<string, string> = {
  worker: `// src/index.ts: a Cloudflare Worker with a D1 binding named DB
import { createAnalytik, type Analytik } from 'analytik/server'
import { d1Storage } from 'analytik/storage/d1'

interface Env {
  DB: D1Database
  ADMIN_PASSWORD: string
  SESSION_SECRET: string
}

let analytik: Analytik | undefined

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    analytik ??= createAnalytik({
      storage: d1Storage(env.DB),
      admin: { password: env.ADMIN_PASSWORD, secret: env.SESSION_SECRET },
    })
    return analytik.app.fetch(request, env, ctx)
  },
}
`,
  vercel: `// app/api/[...path]/route.ts: a Next.js route on Vercel with Postgres (Supabase, Neon)
import postgres from 'postgres'
import { createAnalytik } from 'analytik/server'
import { postgresStorage } from 'analytik/storage/postgres'

const { app } = createAnalytik({
  storage: postgresStorage(postgres(process.env.DATABASE_URL ?? '')),
  admin: { password: process.env.ADMIN_PASSWORD!, secret: process.env.SESSION_SECRET! },
})

export const GET = app.fetch
export const POST = app.fetch
export const PATCH = app.fetch
export const DELETE = app.fetch
export const OPTIONS = app.fetch
`,
  bun: `// server.ts: run with \`bun server.ts\`
import { createAnalytik } from 'analytik/server'
import { sqliteStorage } from 'analytik/storage/sqlite'

const { app } = createAnalytik({
  storage: sqliteStorage('analytik.db'),
  admin: { password: Bun.env.ADMIN_PASSWORD!, secret: Bun.env.SESSION_SECRET! },
})

export default { port: 3000, fetch: app.fetch }
`,
  node: `// server.ts: needs \`npm install @hono/node-server\`
import { serve } from '@hono/node-server'
import { createAnalytik } from 'analytik/server'
import { sqliteStorage } from 'analytik/storage/sqlite'

const { app } = createAnalytik({
  storage: sqliteStorage('analytik.db'),
  admin: { password: process.env.ADMIN_PASSWORD!, secret: process.env.SESSION_SECRET! },
})

serve({ fetch: app.fetch, port: 3000 })
`,
}

/** Everything the commands touch outside their own arguments, so a test can run one in-process with fakes. */
export interface CliIo {
  /** Prints a line to standard output. */
  out(line: string): void
  /** Prints a line to standard error. */
  err(line: string): void
  /** Writes text to standard output as it is, without a line break. */
  write(text: string): void
  env: Record<string, string | undefined>
  stdin: NodeJS.ReadableStream
  /** Runs commands and reads files for `create` and `upgrade`. */
  create: CreateIo
  /** Talks to GitHub and the file system for `menubar`. */
  menubar: MenubarIo
}

const ADMIN_NOTE = `Set ADMIN_PASSWORD and SESSION_SECRET (32+ random characters, e.g. openssl rand -hex 32);
createAnalytik() refuses to start without them.`

const D1_MIGRATE = (name: string) => `D1 can't be reached from the command line. Load the schema with wrangler:
  analytik migrate --print-sql sqlite > analytik-schema.sql
  wrangler d1 execute ${name} --remote --file analytik-schema.sql
Or skip this: createAnalytik() applies pending migrations on the first request (autoMigrate).`

class UsageError extends Error {}

function person(visitor: string | undefined, email: string | undefined): VisitorSelector {
  if (!visitor === !email) throw new UsageError('Pass exactly one of --visitor <id> or --email <address>')
  return visitor ? { visitor } : { email: email ?? '' }
}

function required(value: string | undefined, flag: string): string {
  if (!value) throw new UsageError(`Missing ${flag}`)
  return value
}

function count(value: string | undefined, flag: string, fallback: number): number {
  if (value === undefined) return fallback
  const number = Number(value)
  if (!Number.isInteger(number) || number < 0) throw new UsageError(`${flag} must be a whole number`)
  return number
}

/** The migration list of a storage dialect, or null for one the CLI does not know. */
function migrationsFor(dialect: string | undefined): typeof migrations | null {
  return dialect === 'sqlite' ? migrations : dialect === 'postgres' ? postgresMigrations : null
}

/** Every migration of a dialect plus the bookkeeping rows, so `createAnalytik()` won't run them again. */
function schemaSql(dialect: string | undefined, now: number): string {
  const list = migrationsFor(dialect)
  if (!list) throw new UsageError('--print-sql must be sqlite or postgres')
  const applied = list.map(
    ({ version }) =>
      `INSERT INTO schema_migrations (version, applied_at) VALUES ('${version}', ${now}) ON CONFLICT DO NOTHING;`,
  )
  return [
    ...list.map(({ version, sql }) => `-- ${version}\n${sql.trim()}\n`),
    'CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at BIGINT NOT NULL);',
    ...applied,
    '',
  ].join('\n')
}

async function withStorage<T>(url: string, run: (storage: Storage) => Promise<T>): Promise<T> {
  const storage = await openStorage(url)
  try {
    return await run(storage)
  } finally {
    await storage.close?.()
  }
}

/** Writes a stream to a file and counts the rows: per table for a full export, in one group for a CSV table. */
async function writeExport(
  stream: ReadableStream<Uint8Array>,
  file: string,
  csvTable: string | null,
): Promise<Record<string, number>> {
  const sink = createWriteStream(file)
  const done = new Promise<void>((resolve, reject) => sink.on('finish', resolve).on('error', reject))
  const counts: Record<string, number> = {}
  const decoder = new TextDecoder()
  let tail = ''
  // A CSV cell may hold line breaks inside quotes; only a break outside quotes ends a row.
  let quoted = false
  let rows = -1
  const reader = stream.getReader()
  for (;;) {
    const { done: finished, value } = await reader.read()
    if (finished) break
    if (!sink.write(value)) await new Promise((resolve) => sink.once('drain', resolve))
    const text = decoder.decode(value, { stream: true })
    if (csvTable !== null) {
      for (const char of text) {
        if (char === '"') quoted = !quoted
        else if (char === '\n' && !quoted) rows++
      }
      continue
    }
    const lines = (tail + text).split('\n')
    tail = lines.pop() ?? ''
    for (const line of lines) {
      const table = (JSON.parse(line) as { table?: string }).table
      if (table) counts[table] = (counts[table] ?? 0) + 1
    }
  }
  if (csvTable !== null) counts[csvTable] = Math.max(rows, 0)
  sink.end()
  await done
  return counts
}

async function doctor(io: CliIo, db: string | undefined, url: string | undefined): Promise<boolean> {
  let ok = true
  const report = (passed: boolean, message: string) => {
    ok &&= passed
    io.out(`${passed ? '✓' : '✗'} ${message}`)
  }
  const bun = process.versions.bun
  const [major = 0, minor = 0] = process.versions.node.split('.').map(Number)
  if (bun) report(true, `Bun ${bun}`)
  else report(major > 22 || (major === 22 && minor >= 19), `Node ${process.versions.node} (22.19 or newer needed)`)

  if (db) {
    try {
      await withStorage(db, async (storage) => {
        await storage.query('SELECT 1 AS ok')
        report(true, `database reachable (${storage.dialect})`)
        const latest = (migrationsFor(storage.dialect) ?? migrations).at(-1)?.version
        const rows = await storage.query<{ version: string }>('SELECT version FROM schema_migrations').catch(() => [])
        const current = rows
          .map((row) => row.version)
          .sort()
          .at(-1)
        report(
          current === latest,
          current === latest ? `schema up to date (${current})` : 'schema not up to date: run analytik migrate',
        )
      })
    } catch (error) {
      report(false, `database: ${(error as Error).message}`)
    }
  }

  if (url) {
    const health = /\/health\/?$/.test(url) ? url : `${url.replace(/\/+$/, '')}/api/health`
    try {
      const response = await fetch(health)
      const body = (await response.json().catch(() => null)) as { ok?: boolean } | null
      report(response.ok && body?.ok === true, `${health} answered ${response.status}`)
    } catch (error) {
      report(false, `${health}: ${(error as Error).message}`)
    }
  }
  return ok
}

async function main(argv: string[], io: CliIo): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
      target: { type: 'string' },
      db: { type: 'string' },
      d1: { type: 'boolean' },
      'print-sql': { type: 'string' },
      days: { type: 'string' },
      from: { type: 'string' },
      file: { type: 'string', multiple: true },
      site: { type: 'string' },
      seed: { type: 'string' },
      url: { type: 'string' },
      name: { type: 'string' },
      password: { type: 'string' },
      'no-deploy': { type: 'boolean' },
      'no-open': { type: 'boolean' },
      dir: { type: 'string' },
      visitor: { type: 'string' },
      email: { type: 'string' },
      before: { type: 'string' },
      out: { type: 'string' },
      format: { type: 'string' },
      table: { type: 'string' },
      key: { type: 'string' },
    },
  })
  const [command] = positionals
  if (values.version) {
    io.out(pkg.version)
    return 0
  }
  if (values.help || !command) {
    io.out(USAGE)
    return 0
  }

  switch (command) {
    case 'create': {
      const dir = positionals[1] ?? 'analytik'
      const target = (values.target ?? 'cloudflare') as CreateTarget
      if (!CREATE_TARGETS.includes(target)) throw new UsageError(`--target must be one of ${CREATE_TARGETS.join(', ')}`)
      const deploy = target === 'cloudflare' && values['no-deploy'] !== true
      const result = createProject(
        { dir, target, name: values.name, version: pkg.version, deploy, password: values.password },
        io.create,
      )
      const next = deploy
        ? result.url
          ? `Open ${result.url}`
          : 'Open the Worker address printed above'
        : target === 'docker'
          ? `cd ${dir} && docker compose up -d --build   # then open http://127.0.0.1:3000 (see README.md)`
          : target === 'vercel'
            ? `cd ${dir} && npm install, then put your pooled Postgres URL in .env and run \`npx vercel\` (see README.md)`
            : `cd ${dir} && npm install && npx wrangler d1 create ${result.name}   # then see README.md`
      io.out(
        `\n${next}\nSign in with the password: ${result.password}\nIt is also in ${dir}/${target === 'cloudflare' ? '.dev.vars' : '.env'}, which stays out of git.`,
      )
      return 0
    }
    case 'upgrade': {
      const { from, to } = upgradeProject(
        { dir: positionals[1] ?? '.', deploy: values['no-deploy'] !== true },
        io.create,
      )
      io.out(from === to ? 'Nothing to update.' : `Done: ${to}. The schema updates on the first request.`)
      return 0
    }
    case 'init': {
      const sample = SAMPLES[values.target ?? 'worker']
      if (!sample) throw new UsageError(`--target must be one of ${Object.keys(SAMPLES).join(', ')}`)
      io.write(sample)
      // stderr, so the sample can be piped into a file.
      io.err(ADMIN_NOTE)
      return 0
    }
    case 'migrate': {
      if (values['print-sql'] !== undefined) {
        io.write(schemaSql(values['print-sql'], Date.now()))
        return 0
      }
      if (values.d1) {
        // `--d1` is a flag, so the database name lands in the positionals.
        io.err(D1_MIGRATE(positionals[1] ?? '<database>'))
        return 1
      }
      const result = await withStorage(required(values.db, '--db'), (storage) => storage.migrate())
      io.out(
        result.applied.length > 0
          ? `Applied ${result.applied.join(', ')}`
          : `Already up to date (${result.version ?? '-'})`,
      )
      return 0
    }
    case 'seed': {
      const days = count(values.days, '--days', 30)
      const seed = count(values.seed, '--seed', 1)
      const result = await withStorage(required(values.db, '--db'), (storage) => seedDemo(storage, { days, seed }))
      io.out(`Seeded site ${result.siteId} (API key ${result.apiKey})`)
      for (const [table, rows] of Object.entries(result.counts)) io.out(`  ${table}: ${rows}`)
      return 0
    }
    case 'import': {
      const source = required(values.from, '--from')
      if (!isImportSource(source)) throw new UsageError(`--from must be one of ${IMPORT_SOURCES.join(', ')}`)
      const files = values.file ?? []
      if (files.length === 0) throw new UsageError('Missing --file')
      const siteId = required(values.site, '--site')
      const report = await withStorage(required(values.db, '--db'), (storage) =>
        importFiles(storage, {
          source,
          files,
          site: siteId,
          onProgress: (done, total) => {
            if (total > 500) io.err(`  ${done} of ${total} visits`)
          },
        }),
      )
      const { result, skipped } = report
      io.out(`Imported ${result.visits} visits and ${result.events} events from ${source} into ${siteId}`)
      if (result.existing.visits || result.existing.events) {
        io.out(`  already there: ${result.existing.visits} visits, ${result.existing.events} events`)
      }
      if (result.tooOld.visits || result.tooOld.events) {
        io.out(`  older than the retention limit: ${result.tooOld.visits} visits, ${result.tooOld.events} events`)
      }
      if (skipped.length > 0) {
        io.out(`  skipped rows: ${skipped.length}`)
        for (const row of skipped.slice(0, 10)) io.out(`    ${row.file} row ${row.row}: ${row.reason}`)
        if (skipped.length > 10) io.out(`    and ${skipped.length - 10} more`)
      }
      return 0
    }
    case 'erase': {
      const siteId = required(values.site, '--site')
      const selector = person(values.visitor, values.email)
      const result = await withStorage(required(values.db, '--db'), (storage) =>
        eraseVisitor({ storage, now: Date.now }, siteId, selector),
      )
      io.out(`Erased from ${siteId}:`)
      for (const [table, rows] of Object.entries(result)) io.out(`  ${table}: ${rows}`)
      return 0
    }
    case 'purge': {
      const siteId = required(values.site, '--site')
      const raw = required(values.before, '--before')
      const before = (timeZone: string): number => {
        const ms = parseDate(raw, timeZone)
        if (ms === null) throw new UsageError('--before must be a date such as 2026-01-31')
        return ms
      }
      // Checked before the database is opened; the day itself is read in the site's zone below.
      before('UTC')
      const result = await withStorage(required(values.db, '--db'), async (storage) => {
        const site = await requireSite({ storage }, siteId)
        return purgeChunked({ storage }, siteId, before(site.timezone))
      })
      io.out(`Deleted from ${siteId}:`)
      for (const [table, rows] of Object.entries(result)) if (typeof rows === 'number') io.out(`  ${table}: ${rows}`)
      return 0
    }
    case 'export': {
      const siteId = required(values.site, '--site')
      const out = required(values.out, '--out')
      const format = values.format ?? 'ndjson'
      const table = (values.table ?? 'events') as ExportTable
      if (format !== 'ndjson' && format !== 'csv') throw new UsageError('--format must be ndjson or csv')
      if (!EXPORT_TABLES.includes(table)) throw new UsageError(`--table must be one of ${EXPORT_TABLES.join(', ')}`)
      const counts = await withStorage(required(values.db, '--db'), async (storage) => {
        const ctx = { storage, now: Date.now }
        const site = await requireSite(ctx, siteId)
        const stream = format === 'csv' ? exportCsvStream(ctx, site, table) : exportNdjson(ctx, site)
        return writeExport(stream, out, format === 'csv' ? table : null)
      })
      io.out(`Wrote ${out}:`)
      for (const [name, rows] of Object.entries(counts)) io.out(`  ${name}: ${rows}`)
      return 0
    }
    case 'mcp': {
      const key = values.key ?? io.env.ANALYTIK_API_KEY
      if (!values.url) throw new UsageError('Missing --url')
      if (!key) throw new UsageError('Missing --key (or set ANALYTIK_API_KEY)')
      const lines = createInterface({ input: io.stdin, crlfDelay: Infinity })
      await runMcpStdio({ url: values.url, key, input: lines, write: (line) => io.write(`${line}\n`) })
      return 0
    }
    case 'menubar': {
      await installMenubar(io.menubar, { dir: values.dir, open: values['no-open'] !== true })
      return 0
    }
    case 'doctor':
      return (await doctor(io, values.db, values.url)) ? 0 : 1
    default:
      throw new UsageError(`Unknown command "${command}"`)
  }
}

/** Runs one command line and returns the exit code: 0 for success, 1 for a failure, 2 for a wrong command line. */
export async function runCli(argv: string[], io: CliIo): Promise<number> {
  try {
    return await main(argv, io)
  } catch (error) {
    const usage = error instanceof UsageError || (error as { code?: string }).code?.startsWith('ERR_PARSE_ARGS')
    io.err(`analytik: ${(error as Error).message}${usage ? '\nRun analytik --help for usage.' : ''}`)
    return usage ? 2 : 1
  }
}
