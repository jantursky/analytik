// Fails when the package entries drift apart: every subpath export of packages/analytik/package.json must point at
// a dist file built from an entry in vite.config.ts, and the pack test (scripts/pack-test.js) must import it.
//   node scripts/check-exports.js [--root <dir>]   (the root holds packages/analytik; default: this repository)
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const rootIndex = process.argv.indexOf('--root')
const root = rootIndex === -1 ? new URL('..', import.meta.url).pathname : process.argv[rootIndex + 1]
const dir = join(root, 'packages/analytik')

const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
const vite = readFileSync(join(dir, 'vite.config.ts'), 'utf8')
const pack = readFileSync(join(dir, 'scripts/pack-test.js'), 'utf8')

// The `entries` object in vite.config.ts: `name: 'src/file.ts'` or `'sub/name': 'src/file.ts'`.
const block = /const entries = \{([\s\S]*?)\n\}/.exec(vite)?.[1] ?? ''
const entries = new Set([...block.matchAll(/^\s*'?([\w/-]+)'?:\s*'src\/[^']+'/gm)].map((match) => match[1]))

// Built separately (the tracker scripts and the stylesheet), or not a module: not checked against the entry list.
const ASSETS = new Set([
  './analytik.js',
  './analytik-vitals.js',
  './analytik-extras.js',
  './dashboard/styles.css',
  './package.json',
])

const failures = []
for (const [key, target] of Object.entries(pkg.exports)) {
  if (ASSETS.has(key)) continue
  const name = key === '.' ? 'index' : key.slice(2)
  if (!entries.has(name)) failures.push(`${key}: no entry "${name}" in vite.config.ts`)
  const built = typeof target === 'string' ? target : target.default
  if (built !== `./dist/${name}.js`) failures.push(`${key}: points at ${built}, expected ./dist/${name}.js`)
  const specifier = key === '.' ? 'analytik' : `analytik/${key.slice(2)}`
  if (!pack.includes(`'${specifier}'`) && !pack.includes(`"${specifier}"`)) {
    failures.push(`${key}: scripts/pack-test.js never imports ${specifier}`)
  }
}

if (failures.length > 0) {
  console.error('The package exports and the build or pack test disagree:')
  for (const failure of failures) console.error(`  - ${failure}`)
  process.exit(1)
}
console.log(
  `Every one of the ${Object.keys(pkg.exports).length - ASSETS.size} subpath exports has an entry and a pack test import.`,
)
