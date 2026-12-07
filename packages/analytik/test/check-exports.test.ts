import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

const repo = resolve(import.meta.dirname, '../../..')
let dir: string | undefined
afterEach(() => dir && rmSync(dir, { recursive: true, force: true }))

/** A copy of the three files the guard reads, so one of them can be damaged without touching the repo. */
function copy(): string {
  dir = mkdtempSync(join(tmpdir(), 'analytik-exports-'))
  mkdirSync(join(dir, 'packages/analytik/scripts'), { recursive: true })
  for (const file of ['package.json', 'vite.config.ts', 'scripts/pack-test.js']) {
    cpSync(join(repo, 'packages/analytik', file), join(dir, 'packages/analytik', file))
  }
  return dir
}

const check = (root: string) =>
  spawnSync('node', [join(repo, 'scripts/check-exports.js'), '--root', root], { encoding: 'utf8' })

const edit = (root: string, file: string, change: (text: string) => string) => {
  const path = join(root, 'packages/analytik', file)
  writeFileSync(path, change(readFileSync(path, 'utf8')))
}

describe('scripts/check-exports.js', () => {
  it('passes for the package as it is', () => {
    expect(check(copy()).status).toBe(0)
  })

  it('names an export without an entry in vite.config.ts', () => {
    const root = copy()
    edit(root, 'package.json', (text) =>
      text.replace(
        '"./client": {',
        '"./example": {\n      "types": "./dist/example.d.ts",\n      "default": "./dist/example.js"\n    },\n    "./client": {',
      ),
    )
    const result = check(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('./example: no entry "example" in vite.config.ts')
    expect(result.stderr).toContain('./example: scripts/pack-test.js never imports analytik/example')
  })

  it('names an export that points at the wrong file', () => {
    const root = copy()
    edit(root, 'package.json', (text) =>
      text.replace('"default": "./dist/client.js"', '"default": "./dist/clients.js"'),
    )
    expect(check(root).stderr).toContain('./client: points at ./dist/clients.js')
  })

  it('names an export the pack test never imports', () => {
    const root = copy()
    edit(root, 'scripts/pack-test.js', (text) => text.replace("'analytik/client',", ''))
    expect(check(root).stderr).toContain('./client: scripts/pack-test.js never imports analytik/client')
  })
})
