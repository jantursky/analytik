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
