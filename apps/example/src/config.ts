/** Site id of the seeded demo site; the shop reports to it and the dashboard reads it. */
export const SITE_ID = 'demo'
export const API_BASE = '/api'

/**
 * A read-only share link of the demo site, so the shared dashboard can be tried: open the dashboard with
 * `?site=demo&share=<this token>`. The demo is public and read-only anyway, so the token is no secret.
 */
export const DEMO_SHARE_TOKEN = 'demo-share-link-0123456789abcdefghijklmnopqrstu'

/** The second demo site, so "All sites" has something to compare and add up. */
export const SHOP_SITE_ID = 'shop'

/** A share link locked to visitors from the United States, to try what a locked link shows. */
export const DEMO_LOCKED_TOKEN = 'demo-locked-link-0123456789abcdefghijklmnopqr'

/** The saved segments the demo starts with. */
export const DEMO_SEGMENTS = [
  { id: 'seg-us', name: 'Visitors from the US', filters: { country: 'US' } },
  { id: 'seg-search', name: 'Found us by search', filters: { channel: 'Organic Search' } },
]
