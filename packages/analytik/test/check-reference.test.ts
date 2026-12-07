import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

const repo = resolve(import.meta.dirname, '../../..')
let dir: string | undefined
afterEach(() => dir && rmSync(dir, { recursive: true, force: true }))

/** A copy of the docs next to a link to the real package, so a page can be damaged without touching the repo. */
function copy(): string {
  dir = mkdtempSync(join(tmpdir(), 'analytik-reference-'))
  mkdirSync(join(dir, 'apps/docs'), { recursive: true })
  cpSync(join(repo, 'apps/docs/docs'), join(dir, 'apps/docs/docs'), { recursive: true })
  symlinkSync(join(repo, 'packages'), join(dir, 'packages'))
  return dir
}

const check = (root: string) =>
  spawnSync('node', [join(repo, 'scripts/check-reference.js'), '--root', root], { encoding: 'utf8' })

const edit = (root: string, file: string, change: (text: string) => string) => {
  const path = join(root, 'apps/docs/docs', file)
  writeFileSync(path, change(readFileSync(path, 'utf8')))
}

describe('scripts/check-reference.js', () => {
  it('passes for the docs as they are', () => {
    expect(check(copy()).status).toBe(0)
  })

  it('names a CLI command that has no heading in the CLI reference', () => {
    const root = copy()
    edit(root, 'reference/cli.mdx', (text) => text.replace('### doctor\n', '### checkup\n'))
    const result = check(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('CLI command "doctor"')
  })

  it('names an API route that the HTTP reference does not mention', () => {
    const root = copy()
    edit(root, 'reference/http-api.mdx', (text) => text.replaceAll('GET /sites/:id/imports', 'GET /sites/:id/history'))
    const result = check(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('route "GET /sites/:id/imports"')
  })
  it('names an error code that the HTTP reference leaves out', () => {
    const root = copy()
    edit(root, 'reference/http-api.mdx', (text) => text.replace('`bad_gateway` or ', ''))
    const result = check(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('error code "bad_gateway" is not on the HTTP API page')
  })

  it('names an error code in the reference that the server never sends', () => {
    const root = copy()
    edit(root, 'reference/http-api.mdx', (text) => text.replace('`conflict`, ', '`conflict`, `teapot`, '))
    expect(check(root).stderr).toContain('the error code "teapot", which the server never sends')
  })

  it('names a tracker attribute that the reference does not list', () => {
    const root = copy()
    edit(root, 'reference/tracker-attributes.mdx', (text) => text.replaceAll('`data-scroll`', '`data-scrolling`'))
    const result = check(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('the tracker reads data-scroll,')
    expect(result.stderr).toContain('lists data-scrolling, which no tracker script reads')
  })
})
