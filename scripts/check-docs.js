// Fails when a docs page has no description in its frontmatter: the description is the page's meta description and the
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

if (failures.length > 0) {
  console.error('Docs pages without a description in their frontmatter:')
  for (const file of failures) console.error(`  - ${file}`)
  process.exit(1)
}
console.log('Every docs page has a description.')
