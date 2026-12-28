import { describe, expect, it } from 'vitest'

import { isAllowed, readOnlyMessage } from '../../../apps/example/server/read-only'
import { createAnalytik } from '../src/server'
import { openApiDocument } from '../src/server/openapi'
import { memoryStorage } from '../src/storage/memory'

// The read-only demo says what each write it refuses would have done, so a route added to the server needs a message.

/** What a refused write says when no rule names it. */
const GENERIC = readOnlyMessage('POST', '/nothing-by-this-name')

const address = (path: string): string =>
  path.replace(':provider', 'stripe').replace(/:(\w+)|\{(\w+)\}/g, (_match, a?: string, b?: string) => a ?? b ?? '')

const missing = (writes: { method: string; path: string }[]): string[] =>
  writes
    .filter(({ method, path }) => !isAllowed(method, path) && readOnlyMessage(method, path) === GENERIC)
    .map(({ method, path }) => `${method} ${path}`)

describe("the read-only demo's messages", () => {
  it('has one for every write route of the server', () => {
    const { app } = createAnalytik({
      storage: memoryStorage(),
      admin: { verify: () => Promise.resolve(true) },
      basePath: '/api',
      debug: true,
      searchConsole: { clientId: 'demo', clientSecret: 'demo', secret: 'a-secret-long-enough-for-the-demo' },
      updateCheck: false,
    })
    const writes = app.routes
      .filter((route) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(route.method))
      .map((route) => ({ method: route.method, path: address(route.path) }))
    expect(writes.length).toBeGreaterThan(40)
    expect(missing(writes)).toEqual([])
  })

  it('has one for every write in the OpenAPI document', () => {
    const { paths } = openApiDocument() as { paths: Record<string, Record<string, unknown>> }
    const writes = Object.entries(paths).flatMap(([path, operations]) =>
      Object.keys(operations)
        .filter((method) => method !== 'get')
        .map((method) => ({ method: method.toUpperCase(), path: `/api/v1${address(path)}` })),
    )
    expect(writes.length).toBeGreaterThan(5)
    expect(missing(writes)).toEqual([])
  })

  it('says what adding a website does', () => {
    expect(readOnlyMessage('POST', '/api/sites')).toMatch(/read-only\. Adding a website/)
  })
})
