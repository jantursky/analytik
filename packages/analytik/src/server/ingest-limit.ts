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

  /** Drops the EVICT_ENTRIES windows with the fewest requests, oldest first among equals, in two passes and no sort. */
  const evictFewest = () => {
    // How many windows hold each count, then the count at which EVICT_ENTRIES windows have been reached.
    const holding = new Map<number, number>()
    for (const { count } of windows.values()) holding.set(count, (holding.get(count) ?? 0) + 1)
    let cutoff = 0
    let below = 0
    for (const [count, windowsAtCount] of [...holding].sort((a, b) => a[0] - b[0])) {
      cutoff = count
      if (below + windowsAtCount >= EVICT_ENTRIES) break
      below += windowsAtCount
    }
    // Everything under the cutoff goes; of those at it, the oldest until EVICT_ENTRIES are gone (a Map keeps its order).
    let atCutoff = EVICT_ENTRIES - below
    for (const [key, { count }] of windows) {
      if (count < cutoff || (count === cutoff && atCutoff-- > 0)) windows.delete(key)
    }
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
          if (windows.size >= LIMIT_ENTRIES) evictFewest()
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
