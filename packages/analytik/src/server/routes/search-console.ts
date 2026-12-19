import type { Context as HonoContext, Hono } from 'hono'

import { requireAdmin } from '../auth'
import { AnalytikError, type Context } from '../context'
import {
  chooseProperty,
  connectUrl,
  linkSite,
  readState,
  searchReport,
  searchStatus,
  unlinkSite,
} from '../search-console'
import { requireSite } from '../sites'
import type { StatsQuery } from '../stats/query'
import type { AdminEnv } from './admin'

/** Where to return after Google: only an address of this server, so the callback cannot be used to redirect away. */
function sameOrigin(back: unknown, requestUrl: string): string | null {
  if (typeof back !== 'string') return null
  try {
    return new URL(back).origin === new URL(requestUrl).origin ? back : null
  } catch {
    return null
  }
}

/** Registered only when a Google OAuth client is configured. */
export function searchConsoleRoutes(
  app: Hono<AdminEnv>,
  ctx: Context,
  body: (c: HonoContext) => Promise<Record<string, unknown>>,
  query: (c: HonoContext<AdminEnv>) => StatsQuery,
): void {
  const callback = (c: HonoContext) =>
    ctx.searchConsole?.redirectUri ?? `${new URL(c.req.url).origin}${ctx.basePath}/search-console/callback`

  app.get('/sites/:id/search-console', async (c) => c.json(await searchStatus(ctx, c.get('site').id)))
  app.post('/sites/:id/search-console/connect', async (c) => {
    const back = sameOrigin((await body(c)).back, c.req.url)
    return c.json({ url: await connectUrl(ctx, c.get('site').id, callback(c), back) })
  })
  app.put('/sites/:id/search-console', async (c) =>
    c.json(await chooseProperty(ctx, c.get('site').id, (await body(c)).property)),
  )
  app.delete('/sites/:id/search-console', async (c) => {
    await unlinkSite(ctx, c.get('site').id)
    return c.json({ ok: true })
  })
  app.get('/sites/:id/search-console/report', async (c) => c.json(await searchReport(ctx, c.get('site'), query(c))))

  // Google sends the browser here. It must also carry an admin session, so a consent link passed to someone else
  // cannot attach their account to a site.
  app.use('/search-console/callback', requireAdmin(ctx))
  app.get('/search-console/callback', async (c) => {
    const state = await readState(ctx, c.req.query('state') ?? '')
    const code = c.req.query('code')
    // Without a code the owner declined; nothing changes.
    if (code) {
      if (c.req.query('error')) throw new AnalytikError('Google refused the link')
      await linkSite(ctx, await requireSite(ctx, state.site), code, state.redirect)
    }
    return state.back
      ? c.redirect(state.back)
      : c.text(code ? 'Connected. You can close this tab.' : 'Nothing was connected. You can close this tab.')
  })
}
