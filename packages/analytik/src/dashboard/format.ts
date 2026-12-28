import type { Interval } from '../shared/types'
import { currentLanguage, languageTag, t } from './i18n'

/** How numbers, money, dates and times are written; chosen in Settings → Formatting and kept in the preferences. */
export interface FormatSettings {
  /** Digit grouping and decimal mark: the language's own, or 1,234.5 · 1.234,5 · 1 234,5 · 1'234.5. */
  numbers: 'auto' | 'comma' | 'dot' | 'space' | 'apostrophe'
  /** $1,234.50 or USD 1,234.50. */
  currency: 'symbol' | 'code'
  /** Cents on every amount, or only when an amount has them. */
  cents: 'always' | 'auto'
  /** Oct 27, 2026 · 27 Oct 2026 · 27.10.2026 · 10/27/2026 · 2026-10-27. */
  date: 'us' | 'gb' | 'dmy' | 'mdy' | 'iso'
  time: '12h' | '24h'
}

export const DEFAULT_FORMAT: FormatSettings = {
  numbers: 'auto',
  currency: 'symbol',
  cents: 'always',
  date: 'us',
  time: '12h',
}

const CHOICES: { [K in keyof FormatSettings]: readonly FormatSettings[K][] } = {
  numbers: ['auto', 'comma', 'dot', 'space', 'apostrophe'],
  currency: ['symbol', 'code'],
  cents: ['always', 'auto'],
  date: ['us', 'gb', 'dmy', 'mdy', 'iso'],
  time: ['12h', '24h'],
}

/** Saved formatting settings, with anything unknown replaced by the default. */
export function parseFormatSettings(value: unknown): FormatSettings {
  const saved = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  const pick = <K extends keyof FormatSettings>(key: K): FormatSettings[K] =>
    (CHOICES[key] as readonly unknown[]).includes(saved[key]) ? (saved[key] as FormatSettings[K]) : DEFAULT_FORMAT[key]
  return {
    numbers: pick('numbers'),
    currency: pick('currency'),
    cents: pick('cents'),
    date: pick('date'),
    time: pick('time'),
  }
}

// Number styles borrow a locale's separators; `auto` uses the chosen language's own.
const NUMBER_LOCALES: Record<Exclude<FormatSettings['numbers'], 'auto'>, string> = {
  comma: 'en-US',
  dot: 'de-DE',
  space: 'fr-FR',
  apostrophe: 'de-CH',
}

interface NumberFormatter {
  format: (value: number) => string
}

interface Formatters {
  settings: FormatSettings
  language: string
  /** A number format in the chosen style. */
  numbers: (options: Intl.NumberFormatOptions) => NumberFormatter
  integer: NumberFormatter
  compact: NumberFormatter
  percent: NumberFormatter
  /** One decimal, for shares under 1%. */
  fraction: NumberFormatter
  money: Map<string, NumberFormatter>
}

function formattersFor(settings: FormatSettings): Formatters {
  const locale = settings.numbers === 'auto' ? languageTag() : NUMBER_LOCALES[settings.numbers]
  // Swiss grouping is a plain apostrophe in some ICU versions and a typographic one in others; always write the plain one.
  const numbers = (options: Intl.NumberFormatOptions): NumberFormatter => {
    const format = new Intl.NumberFormat(locale, options)
    return settings.numbers === 'apostrophe'
      ? { format: (value) => format.format(value).replace(/\u2019/g, "'") }
      : format
  }
  return {
    settings,
    language: currentLanguage(),
    numbers,
    integer: numbers({ maximumFractionDigits: 0 }),
    compact: numbers({ notation: 'compact', maximumFractionDigits: 1 }),
    percent: numbers({ style: 'percent', maximumFractionDigits: 0 }),
    fraction: numbers({ style: 'percent', maximumFractionDigits: 1 }),
    money: new Map(),
  }
}

let current = formattersFor(DEFAULT_FORMAT)

/**
 * Switches every formatter below to `settings`. The dashboard calls it with the saved preferences before it renders,
 * so all of its parts write numbers and dates the same way.
 */
export function setFormatSettings(settings: FormatSettings): void {
  const same = (Object.keys(settings) as (keyof FormatSettings)[]).every(
    (key) => settings[key] === current.settings[key],
  )
  if (!same) current = formattersFor(settings)
}

export const formatSettings = (): FormatSettings => current.settings

/** The formatters in force; they follow the language, so a language change builds them again. */
function formatters(): Formatters {
  if (current.language !== currentLanguage()) current = formattersFor(current.settings)
  return current
}

function moneyFormat(currency: string, compact = false): NumberFormatter {
  const key = `${currency}${compact ? ':compact' : ''}`
  let format = formatters().money.get(key)
  if (!format) {
    format = formatters().numbers({
      style: 'currency',
      currency,
      currencyDisplay: current.settings.currency,
      ...(compact
        ? { notation: 'compact', maximumFractionDigits: 1 }
        : current.settings.cents === 'auto' && { trailingZeroDisplay: 'stripIfInteger' }),
    })
    formatters().money.set(key, format)
  }
  return format
}

/** Minor units per major unit: 100 for USD, 1 for JPY. */
const minorUnits = (currency: string): number =>
  10 ** (new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2)

/** Exact below 10,000, compact above (12.3K). */
export function formatNumber(value: number): string {
  return Math.abs(value) < 10000 ? formatters().integer.format(value) : formatters().compact.format(value)
}

/** A number with at most one decimal, such as an average position. */
export const formatDecimal = (value: number): string => formatters().numbers({ maximumFractionDigits: 1 }).format(value)

/** A share of a whole (0 to 1) as a percentage: whole percent, but one decimal below 1%, and `<0.1%` for less. */
export function formatShare(share: number): string {
  if (share >= 0.01 || share <= 0) return formatters().percent.format(share)
  return share < 0.001 ? `<${formatters().fraction.format(0.001)}` : formatters().fraction.format(share)
}

/** Every digit, for tooltips next to a compact number: 101,098. */
export const formatInteger = (value: number): string => formatters().integer.format(value)

/** Formats an amount in minor units (cents) in `currency`. */
export function formatMoney(minor: number, currency: string): string {
  try {
    return moneyFormat(currency).format(minor / minorUnits(currency))
  } catch {
    return `${formatters().integer.format(minor / 100)} ${currency}`
  }
}

/**
 * Like `formatMoney`, but compact from 10,000 up ($101.1K), for tiles too narrow for the full amount; show the exact
 * amount next to it, e.g. in a tooltip.
 */
export function formatMoneyShort(minor: number, currency: string): string {
  try {
    const major = minor / minorUnits(currency)
    return Math.abs(major) < 10000 ? moneyFormat(currency).format(major) : moneyFormat(currency, true).format(major)
  } catch {
    return formatMoney(minor, currency)
  }
}

/** A ratio (0.123) as a percentage (12.3%). */
export function formatPercent(ratio: number): string {
  const digits = Math.abs(ratio) < 0.1 && ratio !== 0 ? 1 : 0
  return formatters()
    .numbers({
      style: 'percent',
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    })
    .format(ratio)
}

export function formatDuration(ms: number): string {
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) return t('{seconds}s', { seconds })
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return t('{minutes}m {seconds}s', { minutes, seconds: seconds % 60 })
  return t('{hours}h {minutes}m', { hours: Math.floor(minutes / 60), minutes: String(minutes % 60).padStart(2, '0') })
}

/** Relative change (0.12) as a signed percentage; `null` (no previous value) as "new". */
export function formatChange(change: number | null): string {
  if (change == null) return t('new')
  const percent = Math.round(change * 100)
  return `${percent > 0 ? '+' : ''}${percent}%`
}

interface DayParts {
  year: string
  month: string
  day: string
  /** Short month name in the chosen language. */
  name: string
}

function dayParts(ts: number, timeZone?: string): DayParts {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(ts)
      .map((part) => [part.type, part.value]),
  )
  return {
    year: parts.year ?? '',
    month: parts.month ?? '',
    day: parts.day ?? '',
    name: new Intl.DateTimeFormat(languageTag(), { timeZone, month: 'short' }).format(ts),
  }
}

/** The day of a moment in a time zone as `YYYY-MM-DD`, the form date inputs and `customRange` take. */
export function dateKey(ts: number, timeZone?: string): string {
  const { year, month, day } = dayParts(ts, timeZone)
  return `${year}-${month}-${day}`
}

/** A day in the chosen style, with or without its year: Oct 27, 2026 · 27.10. · 2026-10-27. */
export function formatDate(ts: number, timeZone?: string, withYear = true): string {
  const { year, month, day, name } = dayParts(ts, timeZone)
  const plain = String(Number(day))
  switch (current.settings.date) {
    case 'gb':
      return withYear ? `${plain} ${name} ${year}` : `${plain} ${name}`
    case 'dmy':
      return withYear ? `${day}.${month}.${year}` : `${day}.${month}.`
    case 'mdy':
      return withYear ? `${month}/${day}/${year}` : `${month}/${day}`
    case 'iso':
      return withYear ? `${year}-${month}-${day}` : `${month}-${day}`
    default:
      return withYear ? `${name} ${plain}, ${year}` : `${name} ${plain}`
  }
}

/** A month in the chosen style: Oct 2026 · 10.2026 · 10/2026 · 2026-10. */
function formatMonth(ts: number, timeZone?: string): string {
  const { year, month, name } = dayParts(ts, timeZone)
  switch (current.settings.date) {
    case 'dmy':
      return `${month}.${year}`
    case 'mdy':
      return `${month}/${year}`
    case 'iso':
      return `${year}-${month}`
    default:
      return `${name} ${year}`
  }
}

/** A time of day in the chosen clock: 3:05 PM or 15:05. */
export function formatTime(ts: number, timeZone?: string): string {
  return new Intl.DateTimeFormat(languageTag(), {
    timeZone,
    hour: current.settings.time === '12h' ? 'numeric' : '2-digit',
    minute: '2-digit',
    hourCycle: current.settings.time === '12h' ? 'h12' : 'h23',
  }).format(ts)
}

export function formatBucket(ts: number, interval: Interval, timeZone?: string): string {
  if (interval === 'hour') return formatTime(ts, timeZone)
  if (interval === 'month') return formatMonth(ts, timeZone)
  return formatDate(ts, timeZone, false)
}

export function formatDateTime(ts: number, timeZone?: string): string {
  const style = current.settings.date
  return `${formatDate(ts, timeZone)}${style === 'us' || style === 'gb' ? ',' : ''} ${formatTime(ts, timeZone)}`
}

/** Two days, both included, as a compact range ("Oct 1 – 3, 2026"); one day when they are the same. */
export function formatDayRange(first: number, last: number, timeZone?: string): string {
  const [from, to] = [Math.min(first, last), Math.max(first, last)]
  const style = current.settings.date
  if (style === 'us' || style === 'gb') {
    const locale = currentLanguage() !== 'en' ? languageTag() : style === 'us' ? 'en-US' : 'en-GB'
    const format = new Intl.DateTimeFormat(locale, { timeZone, month: 'short', day: 'numeric', year: 'numeric' })
    return format.formatRange(from, to)
  }
  const a = formatDate(from, timeZone)
  const b = formatDate(to, timeZone)
  return a === b ? a : `${a} – ${b}`
}

export function formatAgo(ts: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - ts) / 1000))
  if (seconds < 60) return t('{n}s ago', { n: seconds })
  if (seconds < 3600) return t('{n}m ago', { n: Math.floor(seconds / 60) })
  return t('{n}h ago', { n: Math.floor(seconds / 3600) })
}

let regions: { tag: string; names: Intl.DisplayNames } | undefined

/** The name of an ISO 3166 country code in the chosen language ("DE" → "Germany"); the code itself when unknown. */
export function countryName(code: string): string {
  if (!/^[A-Z]{2}$/.test(code)) return code
  try {
    const tag = languageTag()
    if (regions?.tag !== tag) regions = { tag, names: new Intl.DisplayNames(tag, { type: 'region' }) }
    return regions.names.of(code) ?? code
  } catch {
    return code
  }
}
