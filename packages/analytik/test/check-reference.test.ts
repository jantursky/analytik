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
})
