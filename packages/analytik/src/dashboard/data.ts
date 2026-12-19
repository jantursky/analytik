import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'

import type { Realtime } from '../shared/types'

export interface Resource<T> {
  /** The latest result, kept while a new key loads. */
  data: T | undefined
  error: Error | undefined
  /** True until the result for the current key arrives. */
  loading: boolean
  reload: () => void
  /** When `data` arrived, Unix milliseconds. */
  updatedAt: number | undefined
}

const toError = (error: unknown): Error => (error instanceof Error ? error : new Error(String(error)))

/**
 * A stable function that always calls the latest `fn`, for effects that shouldn't rerun when it changes. React's own
 * `useEffectEvent` only exists from 19.2, and the dashboard supports every React 19.
 */
function useLatest<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const ref = useRef(fn)
  useLayoutEffect(() => {
    ref.current = fn
  })
  return useCallback((...args: A) => ref.current(...args), [])
}

/** Loads data whenever `key` changes; late responses for an old key are ignored. */
export function useResource<T>(key: string, load: () => Promise<T>): Resource<T> {
  const [state, setState] = useState<{ key: string; data?: T; error?: Error; at?: number }>()
  const [version, setVersion] = useState(0)
  const run = useLatest(load)

  useEffect(() => {
    let current = true
    run().then(
      (data) => current && setState({ key, data, at: Date.now() }),
      (error: unknown) => current && setState((s) => ({ key, data: s?.data, at: s?.at, error: toError(error) })),
    )
    return () => {
      current = false
    }
  }, [key, version, run])

  const reload = useCallback(() => setVersion((v) => v + 1), [])
  const fresh = state?.key === key
  const error = fresh ? state.error : undefined
  return { data: state?.data, error, loading: !fresh, reload, updatedAt: state?.at }
}

/** False while the browser says it has no connection. */
export const isOnline = (): boolean => typeof navigator === 'undefined' || navigator.onLine

/** Whether a refresh can happen now: the tab is in view and the browser is online. */
export const canRefresh = (): boolean => document.visibilityState === 'visible' && isOnline()

export function useOnline(): boolean {
  return useSyncExternalStore(
    (changed) => {
      addEventListener('online', changed)
      addEventListener('offline', changed)
      return () => {
        removeEventListener('online', changed)
        removeEventListener('offline', changed)
      }
    },
    isOnline,
    () => true,
  )
}

/**
 * Calls `poll` every `every` ms while the page is visible and online. While `signature` (what the last answer showed) stays the
 * same, the wait doubles up to `max`, so a quiet site is asked less often; a change, or the tab coming back into
 * view or the connection returning, goes back to `every`. A hidden or offline tab isn't polled at all.
 */
export function usePolling(poll: () => void, signature: string, every: number, max: number): void {
  const run = useLatest(poll)

  // Runs again whenever the answer changes, starting over at the short wait.
  useEffect(() => {
    let delay = every
    let timer: ReturnType<typeof setTimeout> | undefined
    const schedule = (): void => {
      timer = setTimeout(() => {
        if (!canRefresh()) return
        run()
        delay = Math.min(delay * 2, max)
        schedule()
      }, delay)
    }
    const visibility = (): void => {
      clearTimeout(timer)
      if (!canRefresh()) return
      delay = every
      run()
      schedule()
    }
    schedule()
    document.addEventListener('visibilitychange', visibility)
    addEventListener('online', visibility)
    addEventListener('offline', visibility)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', visibility)
      removeEventListener('online', visibility)
      removeEventListener('offline', visibility)
    }
  }, [every, max, signature, run])
}

/** What a live answer shows, for `usePolling`: the same count, newest event and places mean nothing new happened. */
export const liveSignature = (data: Realtime | undefined): string =>
  data
    ? `${data.online}|${data.recent[0]?.ts ?? 0}|${data.locations.map((l) => `${l.sessionId}:${l.page ?? ''}`).join(',')}`
    : ''
