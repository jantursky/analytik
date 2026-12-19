import type { Storage } from 'analytik/server'

import { DEMO_SEGMENTS, SITE_ID } from '../src/config.js'

/**
 * Data for the features the demo's "Try this" prompts name that the traffic seed does not make: the site recognises
 * visitors across days (Retention needs the `persistent` mode), a saved segment, an API key, an outgoing webhook and
 * an import from another tool (the oldest seeded visits are marked as imported) and an alert rule.
 * The write controls for these answer with a message that says what they would do (see `readOnlyMessage`).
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
    [JSON.stringify({ segments: DEMO_SEGMENTS }), now],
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
}

const RULES: readonly { method: string; path: RegExp; message: string }[] = [
  {
    method: 'DELETE',
    path: /\/search-console$/,
    message: 'Disconnecting deletes the stored Google token.',
  },
  {
    method: 'POST',
    path: /\/annotations$/,
    message: 'Adding a note pins a dated flag on the charts, for example "Launched on Product Hunt".',
  },
  {
    method: 'PATCH',
    path: /\/annotations\/[^/]+$/,
    message: 'Editing a note changes the text or date of its flag on the charts.',
  },
  { method: 'DELETE', path: /\/annotations\/[^/]+$/, message: 'Deleting a note removes its flag from the charts.' },
  {
    method: 'PUT',
    path: /\/preferences$/,
    message: 'Saving a segment or a setting keeps it with your dashboard settings, so it follows you to every browser.',
  },
  {
    method: 'POST',
    path: /\/funnels$/,
    message: 'Creating a funnel counts how many visitors get through each of its steps.',
  },
  { method: 'DELETE', path: /\/funnels\/[^/]+$/, message: 'Deleting a funnel removes its steps and results.' },
  {
    method: 'DELETE',
    path: /\/visitors$/,
    message:
      'Erasing a visitor deletes their events, sessions and visitor records, and clears their email and name from payments.',
  },
  {
    method: 'POST',
    path: /\/api-keys(\/[^/]+\/(roll|enable|disable))?$/,
    message: 'A new or rolled API key lets a script call the stats API; the secret is shown once.',
  },
  { method: 'DELETE', path: /\/api-keys\/[^/]+$/, message: 'Revoking an API key stops every script that uses it.' },
  {
    method: 'POST',
    path: /\/webhooks(\/[^/]+\/test)?$/,
    message:
      'An outgoing webhook posts a message to Slack, Discord or your own service when a goal or payment arrives.',
  },
  { method: 'DELETE', path: /\/webhooks\/[^/]+$/, message: 'Removing a webhook stops its messages.' },
  {
    method: 'POST',
    path: /\/share-links$/,
    message: 'A share link gives someone a read-only view of the views you choose.',
  },
  {
    method: 'DELETE',
    path: /\/imports\/[^/]+$/,
    message: 'Removing an import deletes the visits and events it added and keeps what the tracker recorded.',
  },
  {
    method: 'PATCH',
    path: /\/sites\/[^/]+$/,
    message: 'Saving site settings changes how this site is tracked and shown.',
  },
]

/** What a blocked write would do, for the message of the read-only demo; a general one when nothing matches. */
export function readOnlyMessage(method: string, pathname: string): string {
  const rule = RULES.find((entry) => entry.method === method && entry.path.test(pathname))
  const what = rule ? ` ${rule.message}` : ''
  return `This demo is read-only.${what} Run it locally with "bun run dev" to try this.`
}
