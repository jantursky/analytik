import { afterEach, describe, expect, it } from 'vitest'

import type { HeatmapResult } from '../src/shared/types'
import { weekdayAndHour } from '../src/shared/time'
import { storageKinds } from './helpers/databases'
import { type TestServer, testServer } from './helpers/server'

describe('weekdayAndHour', () => {
  it('reads the weekday and hour on the wall clock of the zone, Monday first', () => {
    // Tuesday 2026-03-17 13:30 UTC is 14:30 in Prague (CET), 22:30 in Tokyo and 19:00 in Kolkata (a half-hour zone).
    const at = Date.UTC(2026, 2, 17, 13, 30)
    expect(weekdayAndHour(at, 'UTC')).toEqual({ weekday: 1, hour: 13 })
    expect(weekdayAndHour(at, 'Europe/Prague')).toEqual({ weekday: 1, hour: 14 })
    expect(weekdayAndHour(at, 'Asia/Kolkata')).toEqual({ weekday: 1, hour: 19 })
    // Sunday 23:30 UTC is already Monday in Tokyo.
    expect(weekdayAndHour(Date.UTC(2026, 2, 15, 23, 30), 'Asia/Tokyo')).toEqual({ weekday: 0, hour: 8 })
  })
})

describe.each(storageKinds())('weekday and hour grid on %s', (kind) => {
  let server: TestServer
  afterEach(() => server.close())

  it('puts visitors in the weekday and hour of the site time zone and honours filters', async () => {
    server = await testServer(kind)
    const siteId = (await server.createSite({ privacyMode: 'persistent' })).site.id
    const visit = (id: string, path = '/') =>
      server.event({
        w: siteId,
        t: 'pageview',
        u: `https://example.com${path}`,
        m: 'persistent',
        vid: `visitor-${id}`,
        sid: `session-${id}`,
      })
    // The test server's clock starts on 2026-03-16 (a Monday); move it to Tuesday 13:30 UTC, which is 14:30 in Prague.
    server.now = Date.UTC(2026, 2, 17, 13, 30)
    await visit('1')
    await visit('2', '/pricing')
    server.now = Date.UTC(2026, 2, 17, 15, 5)
    await visit('3')

    const grid = await server.adminJson<HeatmapResult>(
      `/sites/${siteId}/heatmap?from=2026-03-16&to=2026-03-19&tz=Europe/Prague`,
    )
    expect(grid.cells).toHaveLength(7)
    expect(grid.cells.every((day) => day.length === 24)).toBe(true)
    expect(grid.cells[1]?.[14]).toBe(2)
    expect(grid.cells[1]?.[16]).toBe(1)
    expect(grid.cells.flat().reduce((sum, value) => sum + value, 0)).toBe(3)

    const only = await server.adminJson<HeatmapResult>(
      `/sites/${siteId}/heatmap?from=2026-03-16&to=2026-03-19&tz=UTC&entry=/pricing`,
    )
    expect(only.cells[1]?.[13]).toBe(1)
    expect(only.cells.flat().reduce((sum, value) => sum + value, 0)).toBe(1)
  })

  it('is an empty grid without visits', async () => {
    server = await testServer(kind)
    const siteId = (await server.createSite()).site.id
    const grid = await server.adminJson<HeatmapResult>(`/sites/${siteId}/heatmap?from=2026-03-16&to=2026-03-17&tz=UTC`)
    expect(grid.cells.flat().every((value) => value === 0)).toBe(true)
  })
})
