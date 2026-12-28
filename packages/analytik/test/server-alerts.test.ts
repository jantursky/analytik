import { afterEach, describe, expect, it, vi } from 'vitest'

import { createAnalytik } from '../src/server'
import { alertFires, alertWindows } from '../src/server/alerts'
import type { EmailMessage } from '../src/server/email/types'
import type { AlertRule, Site } from '../src/shared/types'
import { DAY, HOUR } from '../src/shared/time'
import { storageKinds } from './helpers/databases'
import { PASSWORD, SECRET, START, type TestServer, testServer } from './helpers/server'

const RULE: AlertRule = { metric: 'visitors', window: 'hour', direction: 'up', percent: 100, minimum: 3 }
const HOOK = 'https://hooks.example.com/alerts'

describe('alert windows', () => {
  it('compare the last full hour with the same hour a week earlier', () => {
    expect(alertWindows(START + 90_000, 'hour', 'UTC')).toEqual({
      from: START - HOUR,
      to: START,
      baseFrom: START - HOUR - 7 * DAY,
      baseTo: START - 7 * DAY,
    })
  })

  it('compare yesterday with the same weekday, across a clock change', () => {
    // Europe/Bratislava moves to summer time on 29 March 2026.
    const { from, to, baseFrom, baseTo } = alertWindows(Date.UTC(2026, 3, 1, 12), 'day', 'Europe/Bratislava')
    expect([from, to]).toEqual([Date.UTC(2026, 2, 30, 22), Date.UTC(2026, 2, 31, 22)])
    expect([baseFrom, baseTo]).toEqual([Date.UTC(2026, 2, 23, 23), Date.UTC(2026, 2, 24, 23)])
  })

  it('fire at exactly the percentage, and never below the minimum', () => {
    expect(alertFires(RULE, 6, 3)).toBe(true)
    expect(alertFires(RULE, 5, 3)).toBe(false)
    expect(alertFires(RULE, 100, 2)).toBe(false)
    const drop: AlertRule = { ...RULE, direction: 'down', percent: 50 }
    expect(alertFires(drop, 2, 4)).toBe(true)
    expect(alertFires(drop, 3, 4)).toBe(false)
    expect(alertFires(drop, 0, 3)).toBe(true)
  })
})

describe.each(storageKinds())('alert rules on %s', (kind) => {
  let server: TestServer
  let site: Site
  let inbox: EmailMessage[] = []
  let hooked: Record<string, unknown>[] = []
  let fail: Error | undefined

  afterEach(async () => {
    vi.restoreAllMocks()
    await server.close()
  })

  const open = async (rules: AlertRule[], email = true) => {
    inbox = []
    hooked = []
    fail = undefined
    server = await testServer(kind, {
      ...(email && {
        email: {
          from: 'analytik@example.com',
          to: 'owner@example.com',
          send: (message: EmailMessage) => {
            if (fail) return Promise.reject(fail)
            inbox.push(message)
            return Promise.resolve()
          },
        },
      }),
      webhooks: {
        fetch: ((_url: string, init: { body: string }) => {
          hooked.push(JSON.parse(init.body) as Record<string, unknown>)
          return Promise.resolve(new Response(null, { status: 200 }))
        }) as unknown as typeof fetch,
      },
    })
    const created = await server.createSite({ timezone: 'UTC' })
    site = await server.adminJson<Site>(`/sites/${created.site.id}`, { method: 'PATCH', json: { alertRules: rules } })
  }

  const hook = () =>
    server.adminJson(`/sites/${site.id}/webhooks`, { method: 'POST', json: { url: HOOK, events: ['alert'] } })

  /** `count` visitors, each from its own address, at `at`. */
  const visitors = async (count: number, at: number, goal?: string) => {
    for (let i = 0; i < count; i++) {
      server.now = at + i * 1000
      await server.event(
        { w: site.id, t: goal ? 'goal' : 'pageview', u: 'https://example.com/', ...(goal && { n: goal }) },
        { 'cf-connecting-ip': `203.0.113.${i + 1}` },
      )
    }
  }

  /** A quiet hour a week ago and a busy one just now. */
  const spike = async (before = 4, now = 10) => {
    await visitors(before, START - 7 * DAY - HOUR / 2)
    await visitors(now, START - HOUR / 2)
    server.now = START + 60_000
  }

  it('sends a spike once, by email and webhook', async () => {
    await open([RULE])
    await hook()
    await spike()
    await expect(server.analytik.scheduled()).resolves.toMatchObject({ alerts: [site.id] })
    expect(inbox).toHaveLength(1)
    expect(inbox[0]!.subject).toBe('Example: visitors up 150% in the last hour (10, a week earlier 4)')
    expect(hooked).toHaveLength(1)
    expect(hooked[0]).toMatchObject({ type: 'alert', metric: 'visitors', current: 10, previous: 4, change: 150 })
    server.now += 60_000
    expect(await server.analytik.scheduled()).not.toHaveProperty('alerts')
    expect([inbox.length, hooked.length]).toEqual([1, 1])
  })

  it('sends a spike once when two servers on one database run at the same time', async () => {
    await open([RULE])
    await hook()
    await spike()
    // A second container: the same database and settings, nothing shared in memory.
    const other = createAnalytik({
      storage: server.storage,
      admin: { password: PASSWORD, secret: SECRET },
      now: () => server.now,
      email: {
        from: 'analytik@example.com',
        to: 'owner@example.com',
        send: (message: EmailMessage) => {
          inbox.push(message)
          return Promise.resolve()
        },
      },
      webhooks: {
        fetch: ((_url: string, init: { body: string }) => {
          hooked.push(JSON.parse(init.body) as Record<string, unknown>)
          return Promise.resolve(new Response(null, { status: 200 }))
        }) as unknown as typeof fetch,
      },
    })
    await Promise.all([server.analytik.scheduled(), other.scheduled()])
    expect([inbox.length, hooked.length]).toEqual([1, 1])
  })

  it('stays quiet when the earlier number is below the minimum', async () => {
    await open([{ ...RULE, minimum: 5 }])
    await spike()
    expect(await server.analytik.scheduled()).not.toHaveProperty('alerts')
    expect(inbox).toEqual([])
  })

  it('counts a goal over the day, and reports a drop', async () => {
    await open([{ metric: 'goal', goal: 'signup', window: 'day', direction: 'down', percent: 50, minimum: 3 }])
    await visitors(4, START - 8 * DAY, 'signup')
    await visitors(1, START - DAY, 'signup')
    await visitors(5, START - DAY + HOUR, 'other')
    server.now = START
    await server.analytik.scheduled()
    expect(inbox.map((m) => m.subject)).toEqual(['Example: goal signup down 75% yesterday (1, a week earlier 4)'])
  })

  it('counts the page views of a page goal', async () => {
    await open([{ metric: 'goal', goal: 'Purchase', window: 'day', direction: 'down', percent: 50, minimum: 3 }])
    await server.admin(`/sites/${site.id}`, {
      method: 'PATCH',
      json: { pageGoals: [{ name: 'Purchase', path: '/' }] },
    })
    await visitors(3, START - 8 * DAY)
    await visitors(1, START - 8 * DAY + HOUR, 'Purchase')
    await visitors(1, START - DAY)
    server.now = START
    await server.analytik.scheduled()
    expect(inbox.map((m) => m.subject)).toEqual(['Example: goal Purchase down 75% yesterday (1, a week earlier 4)'])
  })

  it('reaches webhooks without an email sender, and skips a paused site', async () => {
    await open([RULE], false)
    await hook()
    await spike()
    await server.adminJson(`/sites/${site.id}`, { method: 'PATCH', json: { paused: true } })
    await server.analytik.scheduled()
    expect(hooked).toEqual([])
    await server.adminJson(`/sites/${site.id}`, { method: 'PATCH', json: { paused: false } })
    await expect(server.analytik.scheduled()).resolves.toMatchObject({ alerts: [site.id] })
    expect(hooked).toHaveLength(1)
  })

  it('tries a failed email again without repeating the webhook', async () => {
    await open([RULE])
    await hook()
    await spike()
    fail = new Error('mail down')
    await expect(server.analytik.scheduled()).rejects.toThrow('mail down')
    fail = undefined
    await server.analytik.scheduled()
    expect([inbox.length, hooked.length]).toEqual([1, 1])
  })

  it('refuses rules it cannot evaluate', async () => {
    await open([])
    const bad: unknown[] = [
      'x',
      Array.from({ length: 11 }, (_, i) => ({ ...RULE, metric: 'goal', goal: `g${i}` })),
      [{ ...RULE, metric: 'revenue' }],
      [{ ...RULE, window: 'week' }],
      [{ ...RULE, direction: 'sideways' }],
      [{ ...RULE, percent: 0 }],
      [{ ...RULE, direction: 'down', percent: 101 }],
      [{ ...RULE, minimum: 1.5 }],
      [{ ...RULE, metric: 'goal', goal: ' ' }],
      [RULE, { ...RULE, percent: 200 }],
      [null],
    ]
    for (const alertRules of bad) {
      const response = await server.admin(`/sites/${site.id}`, { method: 'PATCH', json: { alertRules } })
      expect(response.status, JSON.stringify(alertRules)).toBe(400)
    }
  })
})
