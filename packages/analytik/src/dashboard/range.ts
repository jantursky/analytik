import { parseDate, zonedTime } from '../shared/time'
import type { Interval } from '../shared/types'
import { msg } from './i18n'

export type RangePreset = 'today' | '24h' | '7d' | '30d' | '90d' | '12m' | 'custom'

export interface DateRange {
  preset: RangePreset
  /** Unix milliseconds, inclusive. */
  from: number
  /** Unix milliseconds, exclusive. */
  to: number
  interval: Interval
}

const PRESET_LABELS: Record<RangePreset, string> = {
  today: msg('Today'),
  '24h': msg('Past 24 hours'),
  '7d': msg('Past 7 days'),
  '30d': msg('Past 30 days'),
  '90d': msg('Past 90 days'),
  '12m': msg('Past 12 months'),
  custom: msg('Custom'),
}

export const RANGE_PRESETS: { value: RangePreset; label: string }[] = (
  Object.entries(PRESET_LABELS) as [RangePreset, string][]
).map(([value, label]) => ({ value, label }))

const HOUR = 3600000
const DAY = 24 * HOUR

const pad = (n: number): string => String(n).padStart(2, '0')

/** Year, month (1 to 12) and day of `ms` in `timeZone`, or in the browser's zone without one. */
function calendarDay(ms: number, timeZone?: string): [number, number, number] {
  if (timeZone === undefined) {
    const date = new Date(ms)
    return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
  }
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(ms)
  const part = (type: string): number => Number(parts.find((p) => p.type === type)?.value)
  return [part('year'), part('month'), part('day')]
}

/** Midnight that starts a calendar day; a month or day outside its usual range rolls over. */
function midnight(year: number, month: number, day: number, timeZone?: string): number {
  return timeZone === undefined ? new Date(year, month - 1, day).getTime() : zonedTime(timeZone, year, month, day)
}

function startOfDay(ms: number, daysBack = 0, timeZone?: string): number {
  const [year, month, day] = calendarDay(ms, timeZone)
  return midnight(year, month, day - daysBack, timeZone)
}

/** Whether a range starts and ends at midnight, so that two dates say all about it. */
export function coversWholeDays({ from, to }: { from: number; to: number }, timeZone?: string): boolean {
  return from === startOfDay(from, 0, timeZone) && to === startOfDay(to, 0, timeZone)
}

/** Picks an interval that gives a readable number of buckets. */
export function intervalFor(from: number, to: number): Interval {
  const days = (to - from) / DAY
  return days <= 2 ? 'hour' : days <= 120 ? 'day' : days <= 400 ? 'week' : 'month'
}

/** The range a preset covers, ending now; its days are those of `timeZone`, by default the browser's. */
export function presetRange(preset: Exclude<RangePreset, 'custom'>, now: number, timeZone?: string): DateRange {
  const start = (daysBack: number): number => startOfDay(now, daysBack, timeZone)
  const from = {
    today: () => start(0),
    '24h': () => now - DAY,
    '7d': () => start(6),
    '30d': () => start(29),
    '90d': () => start(89),
    '12m': () => {
      const [year, month] = calendarDay(now, timeZone)
      return midnight(year - 1, month, 1, timeZone)
    },
  }[preset]()
  return { preset, from, to: now, interval: preset === '12m' ? 'month' : intervalFor(from, now) }
}

/** A custom range from two `YYYY-MM-DD` dates, both days included. `null` when invalid or reversed. */
export function customRange(start: string, end: string, timeZone?: string): DateRange | null {
  const read = (value: string): number =>
    timeZone === undefined ? new Date(`${value}T00:00:00`).getTime() : (parseDate(value, timeZone) ?? Number.NaN)
  const from = read(start)
  const last = read(end)
  if (!Number.isFinite(from) || !Number.isFinite(last) || last < from) return null
  const [year, month, day] = calendarDay(last, timeZone)
  const to = midnight(year, month, day + 1, timeZone)
  return { preset: 'custom', from, to, interval: intervalFor(from, to) }
}

/** `YYYY-MM-DD` of a moment, for date inputs; in `timeZone`, by default the browser's. */
export function toDateInput(ms: number, timeZone?: string): string {
  const [year, month, day] = calendarDay(ms, timeZone)
  return `${year}-${pad(month)}-${pad(day)}`
}

/** The intervals that give a readable number of buckets for a range. */
export function intervalsFor(from: number, to: number): Interval[] {
  const days = (to - from) / DAY
  const all: [Interval, boolean][] = [
    ['hour', days <= 14],
    ['day', days <= 400],
    ['week', days >= 14],
    ['month', days >= 60],
  ]
  return all.filter(([, ok]) => ok).map(([interval]) => interval)
}

/** How many calendar days a range that starts at midnight touches. */
function daysCovered({ from, to }: DateRange, timeZone?: string): number {
  const index = (ms: number): number => {
    const [year, month, day] = calendarDay(ms, timeZone)
    return Date.UTC(year, month - 1, day) / DAY
  }
  return index(to - 1) - index(from) + 1
}

/**
 * The period before (`-1`) or after (`1`) a range, as a custom range of the same length. Ranges that start at
 * midnight move by whole days of `timeZone` (by default the browser's), so "Today" steps to yesterday. `null` when
 * the next period would start in the future.
 */
export function shiftRange(range: DateRange, step: -1 | 1, now: number, timeZone?: string): DateRange | null {
  const length = range.to - range.from
  const days = range.from === startOfDay(range.from, 0, timeZone) ? daysCovered(range, timeZone) : 0
  // `range.from` moved by so many whole periods: calendar days, or the same number of hours.
  const moved = (periods: number): number =>
    days ? startOfDay(range.from, -periods * days, timeZone) : range.from + periods * length
  const from = moved(step)
  if (from >= now) return null
  const to = Math.min(step < 0 ? range.from : moved(2), now)
  return { preset: 'custom', from, to, interval: range.interval }
}

/**
 * The same range for a site in another zone: a preset is cut again and custom dates keep their days. A range that
 * does not cover whole days, such as a zoom into hours, keeps its moments.
 */
export function recutRange(range: DateRange, from: string | undefined, to: string): DateRange {
  // A preset ends now: the moment it was cut.
  if (range.preset !== 'custom') return { ...presetRange(range.preset, range.to, to), interval: range.interval }
  if (!coversWholeDays(range, from)) return range
  const next = customRange(toDateInput(range.from, from), toDateInput(range.to - 1, from), to)
  return next ? { ...next, interval: range.interval } : range
}
