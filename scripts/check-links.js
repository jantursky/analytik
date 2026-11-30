// Requests every deploy-button link in the README and the docs and fails on one that no longer answers.
//   node scripts/check-links.js
// It needs the network, so it runs weekly (.github/workflows/links.yml) and by hand, not in `bun run check`.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const root = new URL('..', import.meta.url).pathname
const files = ['README.md', 'packages/analytik/README.md']
const docs = join(root, 'apps/docs/docs/deploy')
for (const name of readdirSync(docs)) if (name.endsWith('.mdx')) files.push(`apps/docs/docs/deploy/${name}`)

const HOSTS =
  /^https:\/\/(deploy\.workers\.cloudflare\.com|vercel\.com\/new|render\.com\/deploy|railway\.(com|app)\/new)/
const urls = new Set()
for (const file of files) {
  const text = readFileSync(join(root, file), 'utf8')
  for (const match of text.matchAll(/\]\((https:\/\/[^)\s]+)\)/g)) if (HOSTS.test(match[1])) urls.add(match[1])
}
if (urls.size === 0) {
  console.error('No deploy-button links found: the pattern in scripts/check-links.js is out of date.')
  process.exit(1)
}

let failed = 0
for (const url of urls) {
  try {
    const response = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(20_000) })
    // Cloudflare answers scripts with 403 although the page is there; only a missing page or a server error fails.
    const ok = response.status < 400 || response.status === 403
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${response.status} ${url.slice(0, 100)}`)
    if (!ok) failed += 1
  } catch (error) {
    console.log(`FAIL ${error.message} ${url.slice(0, 100)}`)
    failed += 1
  }
}
process.exit(failed > 0 ? 1 : 0)
