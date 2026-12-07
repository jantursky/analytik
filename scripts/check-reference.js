// Fails when a subpath export or a top-level createAnalytik option has no entry in the docs reference.
// Exports: every key of packages/analytik/package.json "exports" (except "." and "./package.json") must appear as
// `analytik/<subpath>` in apps/docs/docs/reference/*.mdx, or, for adapters, as the shorthand `/<name>` used in reference/types.mdx.
// Options: every top-level property of CreateAnalytikOptions (packages/analytik/src/server/types.ts) must have a
// backticked row in reference/server-api.mdx.
// `--package <path>` checks another package.json instead, so the check can be tried against a temporary export.
// `--root <dir>` checks another tree with the same layout (apps/docs/docs and packages/analytik).
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

// `--root <dir>` checks another tree with the same layout, so the check can be tried against a broken copy.
const rootIndex = process.argv.indexOf('--root')
const root = rootIndex === -1 ? new URL('..', import.meta.url).pathname : process.argv[rootIndex + 1]
const argIndex = process.argv.indexOf('--package')
const packagePath = argIndex === -1 ? join(root, 'packages/analytik/package.json') : process.argv[argIndex + 1]

const referenceDir = join(root, 'apps/docs/docs/reference')
const reference = readdirSync(referenceDir)
  .filter((name) => name.endsWith('.mdx'))
  .map((name) => readFileSync(join(referenceDir, name), 'utf8'))
  .join('\n')
const serverApi = readFileSync(join(referenceDir, 'server-api.mdx'), 'utf8')

const failures = []

const pkg = JSON.parse(readFileSync(packagePath, 'utf8'))
for (const key of Object.keys(pkg.exports)) {
  if (key === '.' || key === './package.json') continue
  const subpath = key.slice(2)
  if (reference.includes(`analytik/${subpath}`)) continue
  const name = subpath.split('/').pop()
  if (subpath.startsWith('adapters/') && reference.includes(`/${name}`)) continue
  failures.push(`export "analytik/${subpath}" is not in the reference (add it to apps/docs/docs/reference)`)
}

const serverTypes = readFileSync(join(root, 'packages/analytik/src/server/types.ts'), 'utf8')
const optionsStart = serverTypes.indexOf('export interface CreateAnalytikOptions {')
if (optionsStart === -1) {
  failures.push('CreateAnalytikOptions not found in packages/analytik/src/server/types.ts')
} else {
  const body = serverTypes.slice(optionsStart).split('\n').slice(1)
  for (const line of body) {
    if (line === '}') break
    const match = /^ {2}(\w+)\??:/.exec(line)
    if (!match) continue
    const option = match[1]
    if (!serverApi.includes(`| \`${option}\``)) {
      failures.push(`option "${option}" has no row in apps/docs/docs/reference/server-api.mdx`)
    }
  }
}

// Error codes: the ERROR_CODES list in src/server/context.ts and the codes named on the HTTP API page must match.
const contextSource = readFileSync(join(root, 'packages/analytik/src/server/context.ts'), 'utf8')
const codeList = /export const ERROR_CODES = \[([\s\S]*?)\] as const/.exec(contextSource)?.[1]
const httpApiPage = readFileSync(join(referenceDir, 'http-api.mdx'), 'utf8')
const documentedCodes = /`code` is stable: ([^\n]+)/.exec(httpApiPage)?.[1]
if (codeList === undefined || documentedCodes === undefined) {
  failures.push('the error codes were not found in src/server/context.ts or in reference/http-api.mdx')
} else {
  const inCode = new Set([...codeList.matchAll(/'(\w+)'/g)].map((match) => match[1]))
  const inDocs = new Set([...documentedCodes.matchAll(/`(\w+)`/g)].map((match) => match[1]))
  for (const code of inCode) if (!inDocs.has(code)) failures.push(`error code "${code}" is not on the HTTP API page`)
  for (const code of inDocs)
    if (!inCode.has(code))
      failures.push(`the HTTP API page names the error code "${code}", which the server never sends`)
}

// Tracker attributes: every data-* attribute the tracker scripts read must be in reference/tracker-attributes.mdx, and
// every one listed there must be read by a script. data-analytik-<key> (a property on an element) is a pattern, not a name.
const trackerDir = join(root, 'packages/analytik/src/tracker')
const trackerSource = readdirSync(trackerDir)
  .filter((name) => name.endsWith('.ts'))
  .map((name) => readFileSync(join(trackerDir, name), 'utf8'))
  .join('\n')
const read = new Set(
  [...trackerSource.matchAll(/\b(?:attr|flag|number)\(\s*'([a-z0-9-]+)'/g)].map((match) => `data-${match[1]}`),
)
for (const match of trackerSource.matchAll(/'(data-[a-z0-9-]+)'|\[(data-[a-z0-9-]+)\]|\((?:'|")(data-[a-z0-9-]+)/g)) {
  const name = match[1] ?? match[2] ?? match[3]
  if (name !== 'data-analytik-' && !name.endsWith('-')) read.add(name)
}
const attributesPage = readFileSync(join(referenceDir, 'tracker-attributes.mdx'), 'utf8')
const listed = new Set(
  [...attributesPage.matchAll(/`(data-[a-z0-9-]+)/g)].map((match) => match[1]).filter((name) => !name.endsWith('-')),
)
// Documented as an example of the property pattern, not an attribute of its own.
listed.delete('data-analytik-plan')
for (const name of read)
  if (!listed.has(name))
    failures.push(`the tracker reads ${name}, which reference/tracker-attributes.mdx does not list`)
for (const name of listed)
  if (!read.has(name)) failures.push(`reference/tracker-attributes.mdx lists ${name}, which no tracker script reads`)

// Every member of the testing helpers (src/testing/index.ts) must be named in reference/testing.mdx.
const testingSource = readFileSync(join(root, 'packages/analytik/src/testing/index.ts'), 'utf8')
const testingPage = readFileSync(join(referenceDir, 'testing.mdx'), 'utf8')
const members = (name) => {
  const start = testingSource.indexOf(`export interface ${name} `)
  if (start === -1) return []
  const body = testingSource.slice(start).split('\n').slice(1)
  const found = []
  for (const line of body) {
    if (line === '}') break
    const match = /^ {2}(?:readonly )?(\w+)\??[:(]/.exec(line)
    if (match) found.push(match[1])
  }
  return found
}
if (!testingSource.includes('export async function createTestAnalytik'))
  failures.push('createTestAnalytik is missing from src/testing')
for (const name of ['TestAnalytik', 'TestAnalytikOptions', 'SeedOptions', 'Seeded']) {
  const list = members(name)
  if (list.length === 0) failures.push(`${name} not found in packages/analytik/src/testing/index.ts`)
  for (const member of list) {
    // A row names the member in backticks, with or without its call parentheses: `postEvent(event?)`, `domain`.
    if (!testingPage.includes('`' + member)) {
      failures.push(`testing helper "${member}" has no row in apps/docs/docs/reference/testing.mdx`)
    }
  }
}
for (const fn of ['seedEvents', 'createFakeFetch']) {
  if (!testingSource.includes(`export async function ${fn}`) && !testingSource.includes(`export function ${fn}`))
    failures.push(`${fn} is missing from src/testing`)
}
for (const fn of ['createTestAnalytik', 'seedEvents', 'createFakeFetch']) {
  if (!testingPage.includes(`${fn}(`)) failures.push(`reference/testing.mdx does not document ${fn}`)
}

// Every command in the CLI usage text needs its own heading in reference/cli.mdx.
const cliSource = readFileSync(join(root, 'packages/analytik/src/cli/run.ts'), 'utf8')
const usageStart = cliSource.indexOf('const USAGE = `')
const usage = usageStart === -1 ? '' : cliSource.slice(usageStart, cliSource.indexOf('Databases:', usageStart))
const commands = [...new Set([...usage.matchAll(/^ {2}([a-z]+)\b/gm)].map((match) => match[1]))]
if (commands.length === 0) failures.push('no commands found in the CLI usage text of packages/analytik/src/cli/run.ts')
const cliPage = readFileSync(join(referenceDir, 'cli.mdx'), 'utf8')
for (const command of commands) {
  if (!cliPage.includes(`### ${command}\n`)) {
    failures.push(`CLI command "${command}" has no "### ${command}" heading in apps/docs/docs/reference/cli.mdx`)
  }
}

// Every route in the OpenAPI document's table must be named in the reference, plain or under /v1.
const openApiSource = readFileSync(join(root, 'packages/analytik/src/server/openapi.ts'), 'utf8')
const routes = [...openApiSource.matchAll(/^ {2}'((?:GET|POST|PATCH|PUT|DELETE) [^']+)': /gm)].map((match) => match[1])
if (routes.length === 0) failures.push('no routes found in packages/analytik/src/server/openapi.ts')
for (const route of routes) {
  const [method, path] = route.split(' ')
  if (!reference.includes(`${method} ${path}`) && !reference.includes(`${method} /v1${path}`)) {
    failures.push(`route "${route}" is not in the reference (add it to apps/docs/docs/reference/http-api.mdx)`)
  }
}

// The security page lists the settings it names in its "Settings on this page" table; each must still occur in the source.
const securityPage = readFileSync(join(root, 'apps/docs/docs/guides/security-and-privacy.mdx'), 'utf8')
const settingsTable = securityPage.split('## Settings on this page')[1]?.split('\n## ')[0] ?? ''
const named = [...settingsTable.matchAll(/^\| `(\w+)`/gm)].map((match) => match[1])
if (named.length === 0) failures.push('guides/security-and-privacy.mdx has no "Settings on this page" table')
const sourceFiles = []
const walk = (dir) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) walk(path)
    else if (/\.tsx?$/.test(entry.name)) sourceFiles.push(path)
  }
}
walk(join(root, 'packages/analytik/src'))
const source = sourceFiles.map((file) => readFileSync(file, 'utf8')).join('\n')
for (const name of named) {
  if (!new RegExp(`\\b${name}\\b`).test(source)) {
    failures.push(`"${name}" is named in guides/security-and-privacy.mdx but no longer exists in the source`)
  }
}

if (failures.length > 0) {
  console.error('Reference drift:')
  for (const failure of failures) console.error(`  - ${failure}`)
  process.exit(1)
}
console.log(`Reference covers every export and top-level option; ${named.length} settings on the security page exist.`)
