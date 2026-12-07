import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Playwright specs wait for the element or condition they need (expect, toBeVisible, waitForResponse), never for a
// fixed number of milliseconds: a fixed wait passes on a fast machine and fails on a slow CI runner.
const E2E = resolve(process.cwd(), '../../apps/example/e2e')

/** Lines of the e2e specs in `dir` that call a fixed wait, as `file:line: text`. */
export function fixedWaits(dir: string): string[] {
  const found: string[] = []
  for (const file of readdirSync(dir).filter((name) => name.endsWith('.spec.ts'))) {
    readFileSync(`${dir}/${file}`, 'utf8')
      .split('\n')
      .forEach((line, index) => {
        if (/\bwaitForTimeout\s*\(/.test(line)) found.push(`${file}:${index + 1}: ${line.trim()}`)
      })
  }
  return found
}

// The unit and browser tests do the same: a negative assertion ("nothing was sent") sends a sentinel and waits for it
// rather than sleeping. The only sleeps left are the polling steps of the wait helpers, which stop when the condition
// holds, so they are listed here.
const TESTS = resolve(process.cwd(), 'test')
const POLLING_HELPERS = ['react-render.tsx', 'browser/tracker-extras.test.ts', 'browser/tracker-script.test.ts']

/** Lines of the tests under `dir` that sleep for a fixed time, as `file:line: text`; the listed files are skipped. */
export function fixedSleeps(dir: string, allowed: string[] = POLLING_HELPERS): string[] {
  const found: string[] = []
  const walk = (folder: string) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name)
      if (entry.isDirectory()) {
        if (entry.name !== 'fixtures') walk(path)
        continue
      }
      const name = path.slice(dir.length + 1)
      if (!/\.tsx?$/.test(entry.name) || name === 'e2e-waits.test.ts' || allowed.includes(name)) continue
      readFileSync(path, 'utf8')
        .split('\n')
        .forEach((line, index) => {
          if (/new Promise\([^)]*\)\s*=>\s*setTimeout\(|\bsleep\s*\(/.test(line)) {
            found.push(`${name}:${index + 1}: ${line.trim()}`)
          }
        })
    }
  }
  walk(dir)
  return found.sort()
}

describe('tests wait for conditions', () => {
  it('no unit or browser test sleeps for a fixed time', () => {
    expect(fixedSleeps(TESTS)).toEqual([])
  })

  it('the check finds a fixed sleep, and skips a listed polling helper', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sleeps-'))
    try {
      writeFileSync(join(dir, 'offender.test.ts'), 'await new Promise((resolve) => setTimeout(resolve, 20))\n')
      writeFileSync(join(dir, 'helper.tsx'), 'await new Promise((resolve) => setTimeout(resolve, 10))\n')
      writeFileSync(join(dir, 'other.test.ts'), 'await sleep(500)\n')
      expect(fixedSleeps(dir, ['helper.tsx'])).toEqual([
        'offender.test.ts:1: await new Promise((resolve) => setTimeout(resolve, 20))',
        'other.test.ts:1: await sleep(500)',
      ])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('e2e specs wait for conditions', () => {
  it('no spec calls waitForTimeout', () => {
    expect(fixedWaits(E2E)).toEqual([])
  })

  it('the check finds a fixed wait when one is present', () => {
    const dir = mkdtempSync(join(tmpdir(), 'e2e-waits-'))
    try {
      writeFileSync(
        join(dir, 'offender.spec.ts'),
        "test('x', async ({ page }) => {\n  await page.waitForTimeout(500)\n})\n",
      )
      expect(fixedWaits(dir)).toEqual(['offender.spec.ts:2: await page.waitForTimeout(500)'])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
