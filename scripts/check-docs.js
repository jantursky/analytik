// Fails when the page on breaking changes is out of date, and when a docs page has no description in its frontmatter: the description is the page's meta description and the
// subtitle of its social card, and the cards and search results read badly without it.
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'

const root = new URL('..', import.meta.url).pathname
const docs = join(root, 'apps/docs/docs')
const failures = []

const walk = (dir) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('_')) continue
    const path = join(dir, entry.name)
    if (entry.isDirectory()) walk(path)
    else if (/\.mdx?$/.test(entry.name)) {
      const frontmatter = /^---\n([\s\S]*?)\n---/.exec(readFileSync(path, 'utf8'))?.[1] ?? ''
      if (!/^description:\s*\S/m.test(frontmatter)) failures.push(relative(root, path))
    }
  }
}
walk(docs)

// The page on breaking changes must be looked at for every new minor release: it has to name the current one.
const version = JSON.parse(readFileSync(join(root, 'packages/analytik/package.json'), 'utf8')).version
const minor = version.split('.').slice(0, 2).join('.')
const upgrading = readFileSync(join(docs, 'guides/breaking-changes-and-upgrading.mdx'), 'utf8')
if (!upgrading.includes(`1.0 up to ${minor}`)) {
  failures.push(
    `apps/docs/docs/guides/breaking-changes-and-upgrading.mdx (does not say "1.0 up to ${minor}": review the changelog for ${minor}, then update it)`,
  )
}

if (failures.length > 0) {
  console.error('Docs pages without a description, or the upgrading page out of date:')
  for (const file of failures) console.error(`  - ${file}`)
  process.exit(1)
}
console.log('Every docs page has a description.')
