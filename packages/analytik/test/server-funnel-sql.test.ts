import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { funnelResult } from '../src/server/stats/funnels'
import { toStatsQuery } from '../src/server/stats/query'
import type { FunnelStep } from '../src/shared/types'
import { storageKinds } from './helpers/databases'
import { type TestServer, testServer } from './helpers/server'

interface Row {
  visitor_id: string
  type: string
  name: string | null
  path: string | null
}

/** The funnel the way it was counted before it moved into SQL: walk the events in time order, in memory. */
function reference(steps: FunnelStep[], rows: Row[]): number[] {
  const matchers = steps.map((step) => (row: Row) => {
    if (step.type === 'goal') return row.type === 'goal' && row.name === step.match
    if (step.match.endsWith('*')) return row.type === 'pageview' && (row.path ?? '').startsWith(step.match.slice(0, -1))
    return row.type === 'pageview' && row.path === step.match
  })
  const reached = new Map<string, number>()
  for (const row of rows) {
    const at = reached.get(row.visitor_id) ?? 0
    if (matchers[at]?.(row)) reached.set(row.visitor_id, at + 1)
  }
  return steps.map((_, index) => [...reached.values()].filter((done) => done > index).length)
}

// A small generator of its own, so the visits are the same on every run.
const generator = (seed: number) => () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed / 4294967296
}

describe.each(storageKinds())('funnel counted in SQL on %s', (kind) => {
  let server: TestServer
  let siteId: string
  const query = () =>
    toStatsQuery(
      { id: siteId, timezone: 'UTC', channelRules: [] } as never,
      { from: Date.UTC(2026, 2, 16), to: Date.UTC(2026, 2, 17) },
      server.context.storage.dialect,
    )
  const count = async (steps: FunnelStep[]) =>
    (await funnelResult(server.context, { id: siteId } as never, { id: 'f', name: 'f', steps }, query())).steps.map(
      (step) => step.visitors,
    )

  beforeAll(async () => {
    server = await testServer(kind)
    siteId = (await server.createSite({ privacyMode: 'persistent' })).site.id
    const next = generator(42)
    const steps = ['/', '/pricing', '/docs/a', '/docs/b', '/blog/x']
    for (let visitor = 0; visitor < 40; visitor++) {
      const length = 1 + Math.floor(next() * 7)
      for (let i = 0; i < length; i++) {
        const goal = next() < 0.25
        await server.event({
          w: siteId,
          t: goal ? 'goal' : 'pageview',
          ...(goal && { n: next() < 0.5 ? 'signup' : 'trial' }),
          u: `https://example.com${steps[Math.floor(next() * steps.length)]}`,
          m: 'persistent',
          vid: `visitor-${String(visitor).padStart(4, '0')}`,
          sid: `session-${String(visitor).padStart(4, '0')}`,
        })
      }
    }
  })
  afterAll(() => server.close())

  const FUNNELS: FunnelStep[][] = [
    [
      { type: 'page', match: '/' },
      { type: 'page', match: '/pricing' },
      { type: 'goal', match: 'signup' },
    ],
    [
      { type: 'page', match: '/docs/*' },
      { type: 'goal', match: 'trial' },
    ],
    [
      { type: 'goal', match: 'signup' },
      { type: 'page', match: '/' },
    ],
    // One event can satisfy only one step, even when it fits two.
    [
      { type: 'page', match: '/docs/*' },
      { type: 'page', match: '/docs/a' },
      { type: 'page', match: '/docs/*' },
    ],
    [
      { type: 'page', match: '/pricing' },
      { type: 'page', match: '/' },
      { type: 'page', match: '/pricing' },
      { type: 'page', match: '/' },
    ],
  ]

  it.each(FUNNELS.map((steps, index) => [index, steps] as const))(
    'matches the in-memory count, funnel %i',
    async (_, steps) => {
      const rows = await server.context.storage.query<Row>(
        'SELECT visitor_id, type, name, path FROM events WHERE site_id = ? ORDER BY ts, id',
        [siteId],
      )
      expect(rows.length).toBeGreaterThan(100)
      const expected = reference(steps, rows)
      expect(expected[0]).toBeGreaterThan(0)
      expect(await count(steps)).toEqual(expected)
    },
  )

  it('does not count a visitor who reaches step 2 before step 1 only', async () => {
    const steps: FunnelStep[] = [
      { type: 'goal', match: 'only-first' },
      { type: 'goal', match: 'only-second' },
    ]
    const send = (vid: string, name: string) =>
      server.event({ w: siteId, t: 'goal', n: name, u: 'https://example.com/', m: 'persistent', vid, sid: `s-${vid}` })
    await send('order-visitor-1', 'only-second')
    await send('order-visitor-1', 'only-first')
    await send('order-visitor-2', 'only-first')
    await send('order-visitor-2', 'only-second')
    expect(await count(steps)).toEqual([2, 1])
  })

  it('reports a result that is never cut', async () => {
    const result = await funnelResult(
      server.context,
      { id: siteId } as never,
      { id: 'f', name: 'f', steps: FUNNELS[0] ?? [] },
      query(),
    )
    expect(result.truncated).toBe(false)
  })
})
