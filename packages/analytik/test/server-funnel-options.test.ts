import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { Funnel, FunnelResult, FunnelStep } from '../src/shared/types'
import { storageKinds } from './helpers/databases'
import { type TestServer, testServer } from './helpers/server'

interface Row {
  visitor_id: string
  type: string
  name: string | null
  path: string | null
  props: string | null
}

const matches = (step: FunnelStep, row: Row): boolean => {
  const props = JSON.parse(row.props ?? '{}') as Record<string, unknown>
  if (!(step.props ?? []).every(({ key, value }) => String(props[key]) === value)) return false
  if (step.type === 'goal') return row.type === 'goal' && row.name === step.match
  return row.type === 'pageview' && row.path === step.match
}

/** The same counts worked out in memory, over events in time order. */
function reference(steps: FunnelStep[], strict: boolean, rows: Row[]): number[] {
  const visitors = new Map<string, Row[]>()
  for (const row of rows) visitors.set(row.visitor_id, [...(visitors.get(row.visitor_id) ?? []), row])
  const depth = [...visitors.values()].map((events) => {
    if (!strict) {
      let at = 0
      for (const row of events) if (at < steps.length && matches(steps[at]!, row)) at++
      return at
    }
    // Every start counts, so a visitor who starts again may get further the second time.
    let best = 0
    events.forEach((_, start) => {
      let at = 0
      while (at < steps.length) {
        const row = events[start + at]
        if (!row || !matches(steps[at]!, row)) break
        at++
      }
      best = Math.max(best, at)
    })
    return best
  })
  return steps.map((_, index) => depth.filter((done) => done > index).length)
}

const generator = (seed: number) => () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed / 4294967296
}

const DAY = 'from=2026-03-16&to=2026-03-16'
const page = (match: string): FunnelStep => ({ type: 'page', match })
const goal = (match: string, props?: FunnelStep['props']): FunnelStep => ({
  type: 'goal',
  match,
  ...(props && { props }),
})

describe.each(storageKinds())('funnel options on %s', (kind) => {
  let server: TestServer
  let siteId: string

  const send = (vid: string, path: string, name?: string, props?: Record<string, unknown>) =>
    server.event({
      w: siteId,
      t: name ? 'goal' : 'pageview',
      ...(name && { n: name }),
      ...(props && { p: props }),
      u: `https://example.com${path}`,
      m: 'persistent',
      vid: `visitor-${vid}`,
      sid: `session-${vid}`,
    })
  const create = (steps: FunnelStep[], strict = false) =>
    server.adminJson<Funnel>(`/sites/${siteId}/funnels`, { method: 'POST', json: { name: 'f', steps, strict } })
  const result = async (funnel: Funnel, query = DAY) =>
    server.adminJson<FunnelResult>(`/sites/${siteId}/funnels/${funnel.id}?${query}`)
  const counts = async (funnel: Funnel, query?: string) =>
    (await result(funnel, query)).steps.map((step) => step.visitors)

  beforeAll(async () => {
    server = await testServer(kind)
    siteId = (await server.createSite({ privacyMode: 'persistent' })).site.id
    const next = generator(7)
    const paths = ['/', '/pricing', '/docs']
    for (let visitor = 0; visitor < 40; visitor++) {
      const length = 1 + Math.floor(next() * 8)
      for (let i = 0; i < length; i++) {
        const name = next() < 0.3 ? 'purchase' : undefined
        const props = name ? { plan: next() < 0.5 ? 'pro' : 'free', seats: next() < 0.5 ? 1 : 5 } : undefined
        await send(String(visitor).padStart(4, '0'), paths[Math.floor(next() * paths.length)] ?? '/', name, props)
      }
    }
    // Starts twice: the first try takes a detour, the second goes straight through.
    for (const path of ['/start', '/detour', '/start', '/finish']) await send('twice', path)
  })
  afterAll(() => server.close())

  const FUNNELS: FunnelStep[][] = [
    [page('/'), page('/pricing'), goal('purchase')],
    [page('/pricing'), goal('purchase', [{ key: 'plan', value: 'pro' }])],
    [
      page('/'),
      goal('purchase', [
        { key: 'plan', value: 'pro' },
        { key: 'seats', value: '5' },
      ]),
    ],
    [page('/'), page('/'), page('/pricing')],
    [goal('purchase'), page('/docs'), page('/')],
    [page('/start'), page('/finish')],
  ]

  it.each(FUNNELS.flatMap((steps, index) => [false, true].map((strict) => [index, strict, steps] as const)))(
    'matches the in-memory count, funnel %i, strict %s',
    async (_, strict, steps) => {
      const rows = await server.context.storage.query<Row>(
        'SELECT visitor_id, type, name, path, props FROM events WHERE site_id = ? ORDER BY ts, id',
        [siteId],
      )
      const expected = reference(steps, strict, rows)
      expect(expected[0]).toBeGreaterThan(0)
      expect(await counts(await create(steps, strict))).toEqual(expected)
    },
  )

  it('passes a detour only in the normal mode, and counts a visitor who starts again once', async () => {
    const steps = [page('/detour'), page('/finish')]
    expect(await counts(await create(steps))).toEqual([1, 1])
    expect(await counts(await create(steps, true))).toEqual([1, 0])
    expect(await counts(await create([page('/start'), page('/finish')], true))).toEqual([1, 1])
  })

  it('runs ten steps with conditions and five filters', async () => {
    const props = [
      { key: 'plan', value: 'pro' },
      { key: 'seats', value: '5' },
      { key: 'team', value: 'a' },
    ]
    const steps = Array.from({ length: 10 }, () => goal('purchase', props))
    const filters =
      'filter.path=/pricing&filter.goal=purchase&filter.event=purchase&filter.browser=!x&filter.prop:plan=pro'
    for (const strict of [false, true]) {
      expect(await counts(await create(steps, strict), `${DAY}&${filters}`)).toEqual(Array(10).fill(0))
    }
  })

  it('counts the earlier period when asked to compare', async () => {
    const funnel = await create([page('/'), page('/pricing')])
    const now = await result(funnel, `${DAY}&compare=previous`)
    expect(now.steps.map((step) => step.previous)).toEqual([0, 0])
    const later = await result(funnel, 'from=2026-03-17&to=2026-03-17&compare=previous')
    expect(later.steps.map((step) => step.previous)).toEqual(now.steps.map((step) => step.visitors))
    expect((await result(funnel)).steps[0]).not.toHaveProperty('previous')
  })

  it('changes a funnel in place', async () => {
    const funnel = await create([page('/'), page('/pricing')])
    await counts(funnel)
    const path = `/sites/${siteId}/funnels/${funnel.id}`
    const changed = await server.adminJson<Funnel>(path, {
      method: 'PATCH',
      json: { name: 'Docs', steps: [page('/docs'), page('/pricing')], strict: true },
    })
    expect(changed).toEqual({ id: funnel.id, name: 'Docs', steps: [page('/docs'), page('/pricing')], strict: true })
    expect((await result(funnel)).funnel).toEqual(changed)
    const renamed = await server.adminJson<Funnel>(path, { method: 'PATCH', json: { name: 'Renamed', strict: false } })
    expect(renamed).toEqual({ id: funnel.id, name: 'Renamed', steps: changed.steps })
  })

  it('refuses bad conditions, modes and unknown funnels', async () => {
    const status = async (path: string, method: string, body: unknown) =>
      (await server.admin(path, { method, json: body })).status
    const steps = (props: unknown) => ({ name: 'f', steps: [{ ...page('/'), props }, page('/')] })
    const base = `/sites/${siteId}/funnels`
    expect(await status(base, 'POST', steps([{ key: "a'", value: 'x' }]))).toBe(400)
    expect(await status(base, 'POST', steps([{ key: 'a', value: '' }]))).toBe(400)
    expect(await status(base, 'POST', steps(Array(4).fill({ key: 'a', value: 'x' })))).toBe(400)
    expect(await status(base, 'POST', { name: 'f', steps: [page('/'), page('/')], strict: 'yes' })).toBe(400)
    expect(await status(`${base}/none`, 'PATCH', { name: 'x' })).toBe(404)
  })
})
