import { afterEach, describe, expect, it } from 'vitest'

import type { BreakdownRow, PathRule, Site } from '../src/shared/types'
import { applyPathRules, parsePathRules } from '../src/server/path-rules'
import { storageKinds } from './helpers/databases'
import { type TestServer, testServer } from './helpers/server'

describe('path rule patterns', () => {
  it('matches * within a segment, ** across segments and :name as one segment', () => {
    const exclude = (pattern: string, path: string) => applyPathRules([{ type: 'exclude', pattern }], path)
    expect(exclude('/admin/**', '/admin/users/1')).toBeNull()
    expect(exclude('/admin/**', '/administrator')).toBe('/administrator')
    expect(exclude('/preview/*', '/preview/a')).toBeNull()
    expect(exclude('/preview/*', '/preview/a/b')).toBe('/preview/a/b')
    expect(exclude('/u/:token', '/u/abc')).toBeNull()
    expect(exclude('/u/:token', '/u/')).toBe('/u/')
    expect(exclude('/a.b', '/axb')).toBe('/axb')
  })

  it('matches the path without its query, and the first matching rule wins', () => {
    const rules: PathRule[] = [
      { type: 'rewrite', pattern: '/user/:id', to: '/user/[id]' },
      { type: 'exclude', pattern: '/user/**' },
    ]
    expect(applyPathRules(rules, '/user/123?tab=a')).toBe('/user/[id]')
    expect(applyPathRules(rules, '/user/1/settings')).toBeNull()
    expect(applyPathRules([], '/x')).toBe('/x')
  })

  it('rejects malformed rules', () => {
    expect(
      parsePathRules([
        { type: 'exclude', pattern: '/a' },
        { type: 'rewrite', pattern: '/b', to: '/c' },
      ]),
    ).toHaveLength(2)
    for (const bad of [
      'x',
      Array.from({ length: 51 }, () => ({ type: 'exclude', pattern: '/a' })),
      [{ type: 'drop', pattern: '/a' }],
      [{ type: 'exclude', pattern: 'a' }],
      [{ type: 'exclude', pattern: '/' + 'a'.repeat(200) }],
      [{ type: 'rewrite', pattern: '/a', to: 'b' }],
      [null],
    ]) {
      expect(() => parsePathRules(bad)).toThrow()
    }
  })
})

describe.each(storageKinds())('path rules on %s', (kind) => {
  let server: TestServer
  afterEach(() => server.close())
  const RANGE = 'from=2026-03-16&to=2026-03-16&tz=UTC'

  const send = (siteId: string, path: string, t = 'pageview') =>
    server.event({ w: siteId, t, u: `https://example.com${path}`, ...(t === 'goal' && { n: 'x' }) })

  it('drops excluded paths with a success response, rewrites others, and leaves old data alone', async () => {
    server = await testServer(kind)
    const siteId = (await server.createSite()).site.id
    await send(siteId, '/preview/a')
    await server.adminJson(`/sites/${siteId}`, {
      method: 'PATCH',
      json: {
        pathRules: [
          { type: 'exclude', pattern: '/admin/**' },
          { type: 'rewrite', pattern: '/user/:id', to: '/user/[id]' },
        ],
      },
    })
    const dropped = await send(siteId, '/admin/users')
    expect(dropped.status).toBe(202)
    await send(siteId, '/user/123')
    await send(siteId, '/user/456')
    await send(siteId, '/admin/x', 'goal')

    const rows = await server.adminJson<BreakdownRow[]>(`/sites/${siteId}/breakdown?${RANGE}&dimension=page`)
    expect(rows.map((r) => r.key).sort()).toEqual(['/preview/a', '/user/[id]'])
    const site = await server.adminJson<Site>(`/sites/${siteId}`)
    expect(site.pathRules).toHaveLength(2)
  })

  it('rejects invalid rules with a 400 and keeps the old ones', async () => {
    server = await testServer(kind)
    const siteId = (await server.createSite()).site.id
    await server.adminJson(`/sites/${siteId}`, {
      method: 'PATCH',
      json: { pathRules: [{ type: 'exclude', pattern: '/a' }] },
    })
    const response = await server.admin(`/sites/${siteId}`, {
      method: 'PATCH',
      json: { pathRules: Array.from({ length: 51 }, () => ({ type: 'exclude', pattern: '/a' })) },
    })
    expect(response.status).toBe(400)
    expect((await server.adminJson<Site>(`/sites/${siteId}`)).pathRules).toEqual([{ type: 'exclude', pattern: '/a' }])
  })
})
