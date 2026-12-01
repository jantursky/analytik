import { MINUTE } from '../shared/time'

/** Entries kept at most; a flood of spoofed addresses must not grow memory without limit. */
export const LIMIT_ENTRIES = 10_000
/** Entries dropped at once when the limiter is full of live windows, so a flood does not cost a scan per request. */
const EVICT_ENTRIES = LIMIT_ENTRIES / 10

interface Window {
  start: number
  count: number
}

/** A fixed-window counter held in memory: no storage write per request. */
export interface IngestLimiter {
  /** Counts one request. Returns the seconds to wait when the limit is passed, otherwise null. */
  hit(key: string, limit: number, now: number): number | null
  /** Counts one request and returns how many there were in the window, this one included, and when it ends. */
  count(key: string, now: number): { count: number; resetsAt: number }
  readonly size: number
}

export function createIngestLimiter(): IngestLimiter {
  const windows = new Map<string, Window>()

  const sweep = (now: number) => {
    for (const [key, entry] of windows) if (now - entry.start >= MINUTE) windows.delete(key)
  }

  return {
    get size() {
      return windows.size
    },
    count(key, now) {
      let entry = windows.get(key)
      if (!entry || now - entry.start >= MINUTE) {
        if (!entry && windows.size >= LIMIT_ENTRIES) {
          sweep(now)
          // Still full of live windows: drop the ones with the fewest requests (oldest first among equals), so a
          // flood of one-off keys cannot push out a client that is over its limit and reset its count.
          if (windows.size >= LIMIT_ENTRIES) {
            const fewest = [...windows].sort((a, b) => a[1].count - b[1].count).slice(0, EVICT_ENTRIES)
            for (const [evicted] of fewest) windows.delete(evicted)
          }
        }
        windows.delete(key)
        entry = { start: now, count: 0 }
        windows.set(key, entry)
      }
      entry.count += 1
      return { count: entry.count, resetsAt: entry.start + MINUTE }
    },
    hit(key, limit, now) {
      const { count, resetsAt } = this.count(key, now)
      return count <= limit ? null : Math.max(1, Math.ceil((resetsAt - now) / 1000))
    },
  }
}
