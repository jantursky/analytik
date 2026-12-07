import { spawnSync } from 'node:child_process'
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

const repo = resolve(import.meta.dirname, '../../..')
let dir: string | undefined
afterEach(() => dir && rmSync(dir, { recursive: true, force: true }))

/** A copy of the docs, so a page can be given a bad link without touching the repo. */
function copy(): string {
  dir = mkdtempSync(join(tmpdir(), 'analytik-links-'))
  mkdirSync(join(dir, 'apps/docs'), { recursive: true })
  cpSync(join(repo, 'apps/docs/docs'), join(dir, 'apps/docs/docs'), { recursive: true })
  cpSync(join(repo, 'apps/docs/public'), join(dir, 'apps/docs/public'), { recursive: true })
  return dir
}

const check = (root: string) =>
  spawnSync('node', [join(repo, 'scripts/check-doc-links.js'), '--root', root], { encoding: 'utf8' })

const addLink = (root: string, link: string) =>
  appendFileSync(join(root, 'apps/docs/docs/faq.mdx'), `\n\nSee [somewhere](${link}).\n`)

describe('scripts/check-doc-links.js', () => {
  it('passes for the docs as they are', () => {
    expect(check(copy()).status).toBe(0)
  })

  it('names a link to a page that does not exist', () => {
    const root = copy()
    addLink(root, '/guides/missing')
    const result = check(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('faq.mdx: /guides/missing names no page')
  })

  it('names a link to a heading that the page does not have', () => {
    const root = copy()
    addLink(root, '/guides/tracker#no-such-heading')
    const result = check(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('/guides/tracker#no-such-heading names no heading "no-such-heading"')
  })

  it('accepts a link to a heading that the page has', () => {
    const root = copy()
    addLink(root, '/guides/tracker#core-web-vitals')
    expect(check(root).status).toBe(0)
  })
})
