import { isTestDomain } from '../shared/test-sites'
import { DAY, HOUR, MINUTE } from '../shared/time'
import type { Site } from '../shared/types'
import { type AhrefsConfig } from './ahrefs-config'
import { AnalytikError, type Context } from './context'
import { getSite, publicSite, requireSite, type SiteRecord } from './sites'

const ENDPOINT = 'https://api.ahrefs.com/v3/public/domain-rating-free'
const TIMEOUT_MS = 8000
/** The daily refresh waits this long after a site was asked and did not answer, before it asks again. */
const RETRY_AFTER = HOUR
/** A check the admin asks for is refused when the site was asked less than this long ago. */
const CHECK_GAP = MINUTE

const inFlight = new Set<string>()

/** The site's Domain Rating from Ahrefs' free API (version 3, the scale the public checker shows), or null when no usable number comes back. */
async function ratingFor(config: AhrefsConfig, domain: string): Promise<number | null> {
  const url = new URL(ENDPOINT)
  url.searchParams.set('target', domain)
  url.searchParams.set('version', 'dr3')
  let response: Response
  try {
    response = await config.fetch(url.href, {
      headers: { authorization: `Bearer ${config.apiKey}`, accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch {
    return null
  }
  if (!response.ok) return null
  try {
    const body = (await response.json()) as { domain_rating?: { domain_rating?: unknown } }
    const value = body.domain_rating?.domain_rating
    return typeof value === 'number' && Number.isFinite(value) ? Math.round(value * 10) / 10 : null
  } catch {
    return null
  }
}

/** Asks Ahrefs for the site and keeps the answer with its time. A failed ask leaves the stored rating as it was. */
async function readRating(ctx: Context, config: AhrefsConfig, site: SiteRecord): Promise<void> {
  inFlight.add(site.id)
  ctx.ratingAttempts.set(site.id, ctx.now())
  try {
    const rating = await ratingFor(config, site.domain)
    if (rating !== null) {
      const now = ctx.now()
      // A change keeps the value it replaced and when it happened; the same value again keeps both.
      const changed = site.domainRating != null && site.domainRating !== rating
      if (changed) {
        await ctx.storage.run(
          'UPDATE sites SET domain_rating = ?, domain_rating_at = ?, domain_rating_previous = ?, domain_rating_changed_at = ? WHERE id = ?',
          [rating, now, site.domainRating, now, site.id],
        )
      } else {
        await ctx.storage.run('UPDATE sites SET domain_rating = ?, domain_rating_at = ? WHERE id = ?', [
          rating,
          now,
          site.id,
        ])
      }
    }
  } finally {
    inFlight.delete(site.id)
  }
}

const eligible = (site: SiteRecord): boolean => !isTestDomain(site.domain)

/**
 * Reads the rating of every site whose last reading is a day old, one site after another, so Ahrefs gets one request
 * at a time and a day at most per site. Sites that did not answer wait an hour. Does nothing without an API key.
 */
export async function refreshDueRatings(ctx: Context, sites: SiteRecord[]): Promise<number> {
  const config = ctx.ahrefs
  if (!config) return 0
  let asked = 0
  const due = (site: SiteRecord, now: number): boolean =>
    eligible(site) &&
    !inFlight.has(site.id) &&
    now - (site.domainRatingAt ?? 0) >= DAY &&
    now - (ctx.ratingAttempts.get(site.id) ?? Number.NEGATIVE_INFINITY) >= RETRY_AFTER
  for (const listed of sites) {
    if (!due(listed, ctx.now())) continue
    // Read the site again: the list may be older than a run that finished meanwhile.
    const site = await getSite(ctx, listed.id)
    if (!site || !due(site, ctx.now())) continue
    await readRating(ctx, config, site)
    asked++
  }
  return asked
}

/** Whether the server has an Ahrefs key, and the site as it stands. */
export function domainRatingStatus(ctx: Context, site: SiteRecord): { enabled: boolean; site: Site } {
  return { enabled: ctx.ahrefs !== undefined, site: publicSite(site) }
}

/** The admin's "check again": asks Ahrefs now, at most once a minute per site. */
export async function checkDomainRating(ctx: Context, site: SiteRecord): Promise<SiteRecord> {
  const config = ctx.ahrefs
  if (!config) throw new AnalytikError('the domain rating is off: no Ahrefs API key is set', 400)
  if (!eligible(site)) throw new AnalytikError('a generated test site has no domain to rate', 400)
  const last = ctx.ratingAttempts.get(site.id)
  if (last !== undefined && ctx.now() - last < CHECK_GAP) {
    throw new AnalytikError('the domain rating was checked a moment ago; try again in a minute', 429)
  }
  if (!inFlight.has(site.id)) await readRating(ctx, config, site)
  return requireSite(ctx, site.id)
}
