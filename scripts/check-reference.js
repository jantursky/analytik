// Fails when a subpath export or a top-level createAnalytik option has no entry in the docs reference.
// Exports: every key of packages/analytik/package.json "exports" (except "." and "./package.json") must appear as
// `analytik/<subpath>` in apps/docs/docs/reference/*.mdx, or, for adapters, as the shorthand `/<name>` used in reference/types.mdx.
// Options: every top-level property of CreateAnalytikOptions (packages/analytik/src/server/types.ts) must have a
// backticked row in reference/server-api.mdx.
// `--package <path>` checks another package.json instead, so the check can be tried against a temporary export.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const root = new URL('..', import.meta.url).pathname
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

if (failures.length > 0) {
  console.error('Reference drift:')
  for (const failure of failures) console.error(`  - ${failure}`)
  process.exit(1)
}
console.log('Reference covers every export and top-level option.')
