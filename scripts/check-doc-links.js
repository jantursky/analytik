// Fails on a dead internal link in the docs: a link such as `](/guides/tracker#core-web-vitals)` must name a page that
// exists and a heading that the page has. Reads the MDX sources, so it needs no build; CI runs it next to the docs build.
//   node scripts/check-doc-links.js [--root <dir>]
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'

const rootIndex = process.argv.indexOf('--root')
const root = rootIndex === -1 ? new URL('..', import.meta.url).pathname : process.argv[rootIndex + 1]
const docs = join(root, 'apps/docs/docs')

const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name.startsWith('_') ? [] : walk(path)
    return /\.mdx?$/.test(entry.name) ? [path] : []
  })

/** The anchor a heading gets: lower case, no punctuation, spaces as hyphens (the GitHub rule the docs site follows). */
const slug = (heading) =>
  heading
    .replace(/`/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s/g, '-')

const withoutCode = (text) => text.replace(/^```[\s\S]*?^```/gm, '')

const pages = new Map()
for (const file of walk(docs)) {
  const route =
    '/' +
    relative(docs, file)
      .replace(/\.mdx?$/, '')
      .replace(/(^|\/)index$/, '')
  const text = withoutCode(readFileSync(file, 'utf8'))
  const seen = new Map()
  const anchors = new Set()
  for (const match of text.matchAll(/^#{1,6}\s+(.+?)\s*#*$/gm)) {
    const base = slug(match[1])
    const count = seen.get(base) ?? 0
    seen.set(base, count + 1)
    anchors.add(count === 0 ? base : `${base}-${count}`)
  }
  pages.set(route === '/' ? '/' : route, { file, text, anchors })
}

const failures = []
for (const [route, { file, text }] of pages) {
  for (const match of text.matchAll(/\]\((\/[^)\s]*)\)/g)) {
    const [path, anchor] = match[1].split('#')
    const target = pages.get(path === '' ? '/' : path.replace(/\/$/, '') || '/')
    const where = relative(root, file)
    if (!target) {
      // A folder URL is fine when the folder has an index or is a section; a file in public/ is served as it is.
      const folder = existsSync(join(docs, path)) || existsSync(join(root, 'apps/docs/public', path))
      if (!folder) failures.push(`${where}: ${match[1]} names no page`)
    } else if (anchor !== undefined && anchor !== '' && !target.anchors.has(anchor)) {
      failures.push(`${where}: ${match[1]} names no heading "${anchor}" on ${path || route}`)
    }
  }
}

if (failures.length > 0) {
  console.error('Dead internal links in the docs:')
  for (const failure of [...new Set(failures)]) console.error(`  - ${failure}`)
  process.exit(1)
}
console.log(`Every internal link in ${pages.size} docs pages names a page and a heading that exist.`)
