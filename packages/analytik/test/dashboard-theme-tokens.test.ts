import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(resolve(import.meta.dirname, path), 'utf8')

/** The variables the root theme block of the stylesheet declares. */
const declared = (): string[] => {
  const css = read('../src/dashboard/styles.css')
  const block = css.split('.analytik,\n.analytik-layer {')[1]?.split('\n}')[0] ?? ''
  return [...block.matchAll(/^\s*(--analytik-[a-z0-9-]+):/gm)].map((match) => match[1] ?? '')
}

describe('ThemeToken', () => {
  it('lists exactly the theme variables of styles.css', () => {
    const typed = [...read('../src/dashboard/theme-tokens.ts').matchAll(/\| '(--analytik-[a-z0-9-]+)'/g)].map(
      (match) => match[1],
    )
    const css = declared()
    expect(css.length).toBeGreaterThan(30)
    expect(
      css.filter((name) => !typed.includes(name)),
      'in styles.css but not in ThemeToken',
    ).toEqual([])
    expect(
      typed.filter((name) => !css.includes(name ?? '')),
      'in ThemeToken but not in styles.css',
    ).toEqual([])
  })

  it('is documented, each variable with a row of its own', () => {
    const page = read('../../../apps/docs/docs/guides/theming.mdx')
    expect(declared().filter((name) => !page.includes(`| \`${name}\``))).toEqual([])
  })
})
