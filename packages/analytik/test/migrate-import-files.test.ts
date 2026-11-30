import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { importFiles } from '../src/migrate/import'
import { type TestServer, testServer } from './helpers/server'

// The CLI's `import` command runs in a child process, where coverage can't see it, so this calls importFiles directly.
const FIXTURES = join(import.meta.dirname, 'fixtures/import')

describe('importFiles', () => {
  let server: TestServer

  afterEach(async () => {
    await server.storage.close?.()
  })

  it('stores a CSV export, reports progress and stores nothing on a repeat', async () => {
    server = await testServer()
    const { site } = await server.createSite()
    const progress: [number, number][] = []
    const file = join(FIXTURES, 'simple-analytics.csv')

    const first = await importFiles(server.storage, {
      source: 'simple-analytics',
      files: [file],
      site: site.id,
      onProgress: (done, total) => progress.push([done, total]),
    })
    expect(first.found).toBeGreaterThan(0)
    expect(first.result.visits).toBeGreaterThan(0)
    expect(progress.at(-1)).toEqual([first.found, first.found])

    const repeat = await importFiles(server.storage, { source: 'simple-analytics', files: [file], site: site.id })
    expect(repeat.found).toBe(first.found)
    expect(repeat.result.visits).toBe(0)
    expect(repeat.result.existing.visits).toBeGreaterThan(0)
  })

  it('reads a JSON export by its extension', async () => {
    server = await testServer()
    const { site } = await server.createSite()
    const report = await importFiles(server.storage, {
      source: 'matomo',
      files: [join(FIXTURES, 'matomo-visits.json')],
      site: site.id,
    })
    expect(report.found).toBeGreaterThan(0)
    expect(report.result.visits).toBeGreaterThan(0)
  })

  it('refuses a site that does not exist, before reading any file', async () => {
    server = await testServer()
    await expect(
      importFiles(server.storage, {
        source: 'simple-analytics',
        files: [join(FIXTURES, 'simple-analytics.csv')],
        site: 'site_missing',
      }),
    ).rejects.toThrow()
  })
})
