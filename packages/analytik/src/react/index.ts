'use client'

export { AnalytikProvider, type AnalytikProviderProps } from './context'
export {
  type Consent,
  type LocationLike,
  type TrackVisibleOptions,
  useAnalytik,
  useConsent,
  useTrackEvent,
  useTrackPageviews,
  useTrackVisible,
} from './hooks'
export { TrackClick, type TrackClickProps } from './TrackClick'
export { createClient } from '../client/index'
export type { Analytik, AnalytikClient, AnalytikOptions, IdentifyInput, RevenueOptions } from '../tracker/types'
