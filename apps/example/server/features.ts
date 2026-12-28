import { seedDemo } from 'analytik/migrate'
import type { Storage } from 'analytik/server'

import { DEMO_LOCKED_TOKEN, DEMO_SEGMENTS, DEMO_SHARE_TOKEN, SHOP_SITE_ID, SITE_ID } from '../src/config.js'

const DAY = 86_400_000

const sha256Hex = async (text: string): Promise<string> =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')

/**
 * Data for the features the demo's "Try this" prompts name that the traffic seed does not make: the site recognises
 * visitors across days (Retention needs the `persistent` mode), a saved segment, an API key, an outgoing webhook and
 * an import from another tool (the oldest seeded visits are marked as imported), an alert rule, scroll depth, a channel
 * rule, a page goal, a second site, a Domain Rating of each site and two share links, one of them locked to a filter.
 * The write controls for these answer with a message that says what they would do (see `read-only.ts`).
 */
export async function seedFeatures(storage: Storage, now: number): Promise<void> {
  await storage.run("UPDATE sites SET privacy_mode = 'persistent' WHERE id = ?", [SITE_ID])
  const oldest = now - 25 * 86_400_000
  await storage.run("UPDATE sessions SET imported = 'umami' WHERE site_id = ? AND started_at < ?", [SITE_ID, oldest])
  await storage.run("UPDATE events SET imported = 'umami' WHERE site_id = ? AND ts < ?", [SITE_ID, oldest])
  await storage.run('UPDATE sites SET alert_rules = ? WHERE id = ?', [
    JSON.stringify([{ metric: 'visitors', window: 'day', direction: 'down', percent: 50, minimum: 20 }]),
    SITE_ID,
  ])
  await storage.run(
    `INSERT INTO preferences (key, value, updated_at) VALUES ('dashboard', ?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [JSON.stringify({ segments: DEMO_SEGMENTS, sitesTotals: true }), now],
  )
  await storage.run(
    `INSERT INTO api_keys (id, label, token_hash, prefix, scope, site_ids, created_at, last_used_at)
     VALUES (?, ?, ?, ?, 'read', '[]', ?, ?) ON CONFLICT DO NOTHING`,
    ['key_demo', 'Weekly report script', 'demo-not-a-real-hash', 'ak_demo1234', now - 12 * 86_400_000, now - 3_600_000],
  )
  await storage.run(
    `INSERT INTO outbound_webhooks (id, site_id, url, secret, events, format, created_at)
     VALUES (?, ?, ?, ?, '["goal","payment","alert"]', 'chat', ?) ON CONFLICT DO NOTHING`,
    ['wh_demo', SITE_ID, 'https://hooks.slack.com/services/T000/B000/demo', 'whsec_demo', now - 9 * 86_400_000],
  )
  // What the extras script would send with `data-scroll`: the deepest point reached on most page views.
  await storage.run(
    `INSERT INTO events (id, site_id, session_id, visitor_id, ts, type, name, path, props)
     SELECT 'sc' || id, site_id, session_id, visitor_id, ts, 'goal', 'scroll', path,
       CASE (ts / 7) % 4 WHEN 0 THEN '{"depth":25}' WHEN 1 THEN '{"depth":50}' WHEN 2 THEN '{"depth":75}'
         ELSE '{"depth":100}' END
     FROM events WHERE site_id = ? AND type = 'pageview' AND (ts / 1000) % 3 <> 0 ON CONFLICT DO NOTHING`,
    [SITE_ID],
  )
  await storage.run('UPDATE sites SET channel_rules = ?, page_goals = ? WHERE id = ?', [
    JSON.stringify([{ type: 'host', value: 'github.com', channel: 'Organic Social' }]),
    JSON.stringify([{ name: 'Saw pricing', path: '/pricing' }]),
    SITE_ID,
  ])
  await seedDemo(storage, {
    seed: 2,
    siteId: SHOP_SITE_ID,
    domain: 'shop.analytik.dev',
    name: 'Demo shop',
    visitorsPerDay: 20,
    now,
  })
  // Stored as a reading of this moment, so the server asks the stand-in again only a day later.
  for (const [site, rating, before] of [
    [SITE_ID, 34, 31],
    [SHOP_SITE_ID, 21, 22],
  ] as const) {
    await storage.run(
      `UPDATE sites SET domain_rating = ?, domain_rating_at = ?, domain_rating_previous = ?, domain_rating_changed_at = ?
       WHERE id = ?`,
      [rating, now, before, now - 6 * DAY, site],
    )
  }
  // Fixed share links, so the read-only dashboard can be opened (the demo's own API refuses to make one).
  for (const [id, token, label, filter] of [
    ['sl_demo', DEMO_SHARE_TOKEN, 'Demo link', null],
    ['sl_locked', DEMO_LOCKED_TOKEN, 'US partner', JSON.stringify({ country: 'US' })],
  ] as const) {
    await storage.run(
      `INSERT INTO share_links (id, site_id, token_hash, label, views, filter, created_at)
       VALUES (?, ?, ?, ?, '[]', ?, ?) ON CONFLICT DO NOTHING`,
      [id, SITE_ID, await sha256Hex(token), label, filter, now],
    )
  }
}
