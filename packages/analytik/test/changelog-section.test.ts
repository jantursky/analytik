import { describe, expect, it } from 'vitest'

// @ts-expect-error a plain script without types
import * as script from '../../../scripts/changelog-section.js'

const { changelogSection, hasEntries } = script as unknown as {
  changelogSection: (changelog: string, version: string) => string | null
  hasEntries: (section: string | null) => boolean
}

const log = `# Changelog

## [Unreleased]

## [1.44.0]

### Added

- A thing.

## [1.43.1]

### Fixed

- Another thing.
`

describe('scripts/changelog-section.js', () => {
  it('returns the section of a version up to the next heading', () => {
    const section = changelogSection(log, '1.44.0')!
    expect(section).toContain('- A thing.')
    expect(section).not.toContain('Another thing')
  })

  it('returns null for a version without a section', () => {
    expect(changelogSection(log, '9.9.9')).toBeNull()
  })

  it('reads the last section to the end of the file', () => {
    expect(changelogSection(log, '1.43.1')).toContain('- Another thing.')
  })

  it('tells a section with entries from an empty one', () => {
    expect(hasEntries(changelogSection(log, '1.44.0'))).toBe(true)
    expect(hasEntries(changelogSection('## [1.44.0]\n\n### Added\n\n## [1.43.1]\n- x\n', '1.44.0'))).toBe(false)
    expect(hasEntries(changelogSection('## [1.44.0]\n', '1.44.0'))).toBe(false)
  })
})
