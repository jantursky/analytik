import type { AttributionIds, PrivacyMode, Props } from '../shared/types'

export interface AnalytikOptions {
  /** Site id. */
  site: string
  /** Base URL of the analytik API, e.g. `https://analytics.example.com/api`. Default `/api`. */
  api?: string
  /** Default `strict`. */
  mode?: PrivacyMode
  /** Track on localhost, `*.local` and `file:` pages. Default false. */
  allowLocalhost?: boolean
  /** Cookie domain in `persistent` mode; links to it and its subdomains are not outbound. */
  domain?: string
  /** Send the first pageview only after the first interaction or 3 s of visibility. Default true. */
  requireInteraction?: boolean
  /** Query parameters kept in page URLs besides campaign keys and payment return ids. */
  keepQuery?: string[]
  /** Log what is sent, and why not, to the console. Default false. */
  debug?: boolean
  /** Track the initial pageview and History API navigation. Default true. */
  autoPageviews?: boolean
  /** Record a page view when the URL fragment is a route (`#/pricing`), for hash routers. Default false. */
  hashRouting?: boolean
  /** Properties added to every page view, for example `{ plan: 'pro' }`. */
  props?: Props
  /** Track clicks on links to other sites. Default true. */
  autoOutbound?: boolean
  /** Track clicks on elements with `data-analytik-event`. Default true. */
  autoTrackAttrs?: boolean
  /**
   * Seconds between activity updates while the page is visible, at least 30. They keep a reader in the live view
   * (which shows the last five minutes) and save the time spent should the page close without a last update. Each one
   * is a request. Default 240; 0 sends the time only when the page is hidden or left.
   */
  pingInterval?: number
  /**
   * Share of page views, in percent, that measure Core Web Vitals (LCP, INP, CLS) and send them with the update on
   * leaving. Needs `vitalsSrc`, and the site's setting turned on. Default 0: nothing is measured or loaded.
   */
  vitals?: number
  /** Address of `analytik-vitals.js`, loaded only for a sampled page view. Default next to `analytik.js`. */
  vitalsSrc?: string
}

export interface RevenueOptions {
  /** ISO 4217 code. Defaults to the site currency on the server. */
  currency?: string
  /** De-duplicates the order on the server. */
  orderId?: string
  [prop: string]: string | number | boolean | null | undefined
}

export interface IdentifyInput {
  userId?: string
  email?: string
  name?: string
}

export interface Analytik {
  /** Records a goal (custom event). */
  track: (name: string, props?: Props) => void
  /** Records a client-side order. `amount` is in major units (49.9), as shown to the buyer. */
  revenue: (name: string, amount: number, options?: RevenueOptions) => void
  /** Links the visitor to a user. Ignored without consent unless the mode keeps ids. */
  identify: (user: IdentifyInput) => void
  /** Records a pageview of the current URL unless it was the last one recorded. `props` apply to this view only. */
  pageview: (props?: Props) => void
  /** Ids to put in checkout metadata. `null` when opted out or unavailable. */
  attribution: () => Promise<AttributionIds | null>
  consent: () => void
  withdrawConsent: () => void
  /** Stops all tracking in this browser until `optIn()`. */
  optOut: () => void
  optIn: () => void
}

export interface AnalytikClient extends Analytik {
  /** Removes listeners and timers. */
  destroy: () => void
}

export type AnalytikCommand = keyof Analytik

/** `window.analytik`: callable as `analytik('track', 'signup')` and with methods. */
export type AnalytikGlobal = ((command: AnalytikCommand, ...args: unknown[]) => unknown) & Analytik
