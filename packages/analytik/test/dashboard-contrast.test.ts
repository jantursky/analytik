import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const css = readFileSync(resolve(import.meta.dirname, '../src/dashboard/styles.css'), 'utf8')

/** Every value `--analytik-<name>` is given, in file order: the light theme first, then each dark block. */
const values = (name: string): string[] =>
  [...css.matchAll(new RegExp(`--analytik-${name}: (#[0-9a-f]{6});`, 'g'))].map((match) => match[1] ?? '')

/** Relative luminance, as WCAG defines it. */
function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => {
    const channel = parseInt(hex.slice(at, at + 2), 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

const contrast = (a: string, b: string): number => {
  const [light = 0, dark = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}

const THEMES = values('surface').map((_, theme) => theme)

describe('contrast of control boundaries', () => {
  it('reads a light and two dark blocks', () => {
    expect(THEMES).toHaveLength(3)
  })

  it.each(THEMES)('keeps field, select and switch boundaries at 3:1 in theme block %i', (theme) => {
    const border = values('border-strong')[theme]!
    for (const background of ['bg', 'surface', 'bg-subtle'])
      expect(contrast(border, values(background)[theme]!), background).toBeGreaterThanOrEqual(3)
  })

  it.each(THEMES)('keeps the switch thumb at 3:1 against its track in theme block %i', (theme) => {
    // Off: a white thumb on the border colour. On: a thumb in the surface colour on the success colour.
    expect(contrast('#ffffff', values('border-strong')[theme]!)).toBeGreaterThanOrEqual(3)
    expect(contrast(values('surface')[theme]!, values('success')[theme]!)).toBeGreaterThanOrEqual(3)
    expect(contrast(values('success')[theme]!, values('surface')[theme]!)).toBeGreaterThanOrEqual(3)
  })
})
