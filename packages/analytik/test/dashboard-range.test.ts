import { describe, expect, it } from 'vitest'

import { readAddress, writeAddress } from '../src/dashboard/address'
import { customRange, presetRange, recutRange, shiftRange, toDateInput } from '../src/dashboard/range'

const iso = (ms: number): string => new Date(ms).toISOString()
const days = (range: { from: number; to: number }, zone?: string): [string, string] => [
  iso(range.from),
  toDateInput(range.to - 1, zone),
]
const TOKYO = 'Asia/Tokyo'
const NEW_YORK = 'America/New_York'

describe('ranges in a time zone', () => {
  // 20:00 UTC on 15 March: already the 16th in Tokyo, still the afternoon of the 15th in New York.
  const now = Date.parse('2026-03-15T20:00:00Z')

  it("starts a preset at the zone's midnight", () => {
    expect(iso(presetRange('today', now, TOKYO).from)).toBe('2026-03-15T15:00:00.000Z')
    expect(iso(presetRange('today', now, NEW_YORK).from)).toBe('2026-03-15T04:00:00.000Z')
    expect(toDateInput(presetRange('7d', now, TOKYO).from, TOKYO)).toBe('2026-03-10')
    expect(iso(presetRange('24h', now, TOKYO).from)).toBe('2026-03-14T20:00:00.000Z')
  })

  it('goes back twelve months to the first of the month', () => {
    expect(iso(presetRange('12m', now, TOKYO).from)).toBe('2025-02-28T15:00:00.000Z')
    expect(iso(presetRange('12m', now, NEW_YORK).from)).toBe('2025-03-01T05:00:00.000Z')
  })

  it('covers whole days when the clocks change', () => {
    // New York skips an hour on 8 March 2026 and repeats one on 1 November.
    const spring = customRange('2026-03-08', '2026-03-08', NEW_YORK)!
    expect([iso(spring.from), iso(spring.to)]).toEqual(['2026-03-08T05:00:00.000Z', '2026-03-09T04:00:00.000Z'])
    const autumn = customRange('2026-11-01', '2026-11-01', NEW_YORK)!
    expect((autumn.to - autumn.from) / 3_600_000).toBe(25)
    const next = Date.parse('2026-12-01T00:00:00Z')
    expect(days(shiftRange(autumn, -1, next, NEW_YORK)!, NEW_YORK)).toEqual(['2026-10-31T04:00:00.000Z', '2026-10-31'])
    expect(days(shiftRange(autumn, 1, next, NEW_YORK)!, NEW_YORK)).toEqual(['2026-11-02T05:00:00.000Z', '2026-11-02'])
  })

  it('steps a day that is still running back to the whole day before', () => {
    const today = presetRange('today', now, TOKYO)
    const yesterday = shiftRange(today, -1, now, TOKYO)!
    expect([iso(yesterday.from), iso(yesterday.to)]).toEqual(['2026-03-14T15:00:00.000Z', '2026-03-15T15:00:00.000Z'])
    expect(shiftRange(today, 1, now, TOKYO)).toBeNull()
  })

  it('refuses dates that are invalid or reversed', () => {
    expect(customRange('2026-03-02', '2026-03-01', TOKYO)).toBeNull()
    expect(customRange('soon', '2026-03-01', TOKYO)).toBeNull()
  })

  it("keeps the browser's zone when none is given", () => {
    const local = (day: number, month = 2, year = 2026): string => iso(new Date(year, month, day).getTime())
    expect(iso(presetRange('12m', now).from)).toBe(local(1, new Date(now).getMonth(), 2025))
    expect(iso(customRange('2026-03-01', '2026-03-03')!.from)).toBe(local(1))
    expect(iso(customRange('2026-03-01', '2026-03-03')!.to)).toBe(local(4))
    expect(toDateInput(new Date(2026, 2, 1).getTime())).toBe('2026-03-01')
  })

  it('cuts a range again for a site in another zone', () => {
    const preset = { ...presetRange('7d', now, TOKYO), interval: 'week' as const }
    expect(recutRange(preset, TOKYO, NEW_YORK)).toEqual({ ...presetRange('7d', now, NEW_YORK), interval: 'week' })
    const custom = customRange('2026-03-01', '2026-03-03', TOKYO)!
    expect(recutRange(custom, TOKYO, NEW_YORK)).toEqual(customRange('2026-03-01', '2026-03-03', NEW_YORK))
    const hours = { preset: 'custom' as const, from: now - 7_200_000, to: now, interval: 'hour' as const }
    expect(recutRange(hours, TOKYO, NEW_YORK)).toBe(hours)
  })

  it("writes and reads an address in the site's days", () => {
    const range = customRange('2026-03-01', '2026-03-03', TOKYO)!
    const url = writeAddress(new URL('http://localhost/'), { range, filters: {} }, TOKYO)
    expect(url.search).toBe('?from=2026-03-01&to=2026-03-03')
    expect(readAddress(url.search, { views: [], tabs: [] }, now, TOKYO).range).toEqual(range)
  })
})
