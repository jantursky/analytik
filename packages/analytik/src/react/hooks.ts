import { type RefCallback, use, useCallback, useEffect, useRef, useSyncExternalStore } from 'react'

import { NAVIGATE, patchHistory } from '../tracker/history'
import type { Props } from '../shared/types'
import type { Analytik } from '../tracker/types'
import { AnalytikContext } from './context'

/** A router location: React Router's `useLocation()`, TanStack Router's `useLocation()`, or a path string. */
export type LocationLike = string | { pathname: string; search?: unknown; href?: string }

/** The client from the nearest `AnalytikProvider`, or a no-op client outside one. */
export function useAnalytik(): Analytik {
  return use(AnalytikContext)
}

function locationKey(location: LocationLike): string {
  if (typeof location === 'string') return location
  const { pathname, search, href } = location
  return href ?? pathname + (typeof search === 'string' ? search : JSON.stringify(search ?? ''))
}

/**
 * Records a pageview whenever `location` changes, or, without it, on mount and on every History API navigation.
 * Repeats of the last recorded URL are skipped, so it is safe next to the client's own `autoPageviews`.
 */
export function useTrackPageviews(location?: LocationLike): void {
  const analytik = useAnalytik()
  const key = location == null ? null : locationKey(location)

  useEffect(() => {
    analytik.pageview()
    if (key != null) return
    patchHistory()
    const track = (): void => analytik.pageview()
    addEventListener(NAVIGATE, track)
    addEventListener('popstate', track)
    return () => {
      removeEventListener(NAVIGATE, track)
      removeEventListener('popstate', track)
    }
  }, [analytik, key])
}

/** A function that records the goal `name`, the same function on every render. Does nothing before the client exists. */
export function useTrackEvent(name: string, props?: Props): (extra?: Props) => void {
  const analytik = useAnalytik()
  const latest = useRef({ name, props })
  useEffect(() => {
    latest.current = { name, props }
  })
  return useCallback((extra) => analytik.track(latest.current.name, { ...latest.current.props, ...extra }), [analytik])
}

export interface TrackVisibleOptions {
  props?: Props
  /** Share of the element that must show, 0 to 1. Default 0.5. */
  threshold?: number
}

/** Returns a ref callback; the goal `name` is recorded once, the first time the element is visible. */
export function useTrackVisible<T extends Element = Element>(
  name: string,
  { props, threshold = 0.5 }: TrackVisibleOptions = {},
): RefCallback<T> {
  const analytik = useAnalytik()
  const latest = useRef({ name, props })
  useEffect(() => {
    latest.current = { name, props }
  })
  const seen = useRef(false)
  return useCallback(
    (element) => {
      if (!element || seen.current || typeof IntersectionObserver === 'undefined') return
      const observer = new IntersectionObserver(
        (entries) => {
          if (seen.current || !entries.some((entry) => entry.isIntersecting)) return
          seen.current = true
          observer.disconnect()
          analytik.track(latest.current.name, latest.current.props)
        },
        { threshold },
      )
      observer.observe(element)
      return () => observer.disconnect()
    },
    [analytik, threshold],
  )
}

const CONSENT_KEY = 'analytik_consent'
const listeners = new Set<() => void>()
/** The answer given in this page; until then the stored one from an earlier visit counts. */
let answer: boolean | undefined

function stored(): boolean | null {
  try {
    const value = localStorage.getItem(CONSENT_KEY)
    return value === '1' ? true : value === '0' ? false : null
  } catch {
    // Storage is blocked: the answer stays unknown.
    return null
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function answerWith(granted: boolean): void {
  answer = granted
  for (const listener of listeners) listener()
}

export interface Consent {
  /** `true` after `grant()` (also from an earlier visit in persistent mode), `false` after `revoke()`, `null` until asked. */
  granted: boolean | null
  grant: () => void
  revoke: () => void
}

/** Consent for the enriched and persistent modes. The state is `null` on the server and while hydrating. */
export function useConsent(): Consent {
  const analytik = useAnalytik()
  const granted = useSyncExternalStore(
    subscribe,
    () => answer ?? stored(),
    () => null,
  )
  const grant = useCallback(() => {
    analytik.consent()
    answerWith(true)
  }, [analytik])
  const revoke = useCallback(() => {
    analytik.withdrawConsent()
    answerWith(false)
  }, [analytik])
  return { granted, grant, revoke }
}
