import { MINUTE } from './time'

/** Crawler requests are counted per 15-minute slot, the smallest span that lines up with every time-zone offset in use. */
export const SLOT = 15 * MINUTE

/** UTC start of the slot holding `ts`. */
export const slotOf = (ts: number): number => Math.floor(ts / SLOT) * SLOT

/** Adds `requests` to a slot's count, creating the row on first use. Bind: site, slot, crawler, category, path, requests. */
export const UPSERT_COUNT =
  'INSERT INTO bot_counts VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (site_id, slot, crawler, path) DO UPDATE SET requests = bot_counts.requests + excluded.requests'
