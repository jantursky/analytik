// Which requests the public demo takes and what it says to the others. It imports only constants, so the library's
// tests can check it against every write route of the server.
import { API_BASE } from '../src/config.js'

// The demo is public, so the only writes visitors may make are the tracker's own.
const WRITABLE = new Set([
  `${API_BASE}/event`,
  `${API_BASE}/attribution`,
  `${API_BASE}/auth/login`,
  `${API_BASE}/auth/logout`,
])
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

export const isAllowed = (method: string, pathname: string): boolean =>
  SAFE_METHODS.has(method) || (method === 'POST' && WRITABLE.has(pathname.replace(/\/+$/, '')))

const RULES: readonly { method: string; path: RegExp; message: string }[] = [
  { method: 'POST', path: /\/cron$/, message: 'The scheduled job deletes old data and sends due emails and alerts.' },
  {
    method: 'POST',
    path: /\/auth\/(login|logout)$/,
    message: 'Signing in and out here goes through the dashboard itself.',
  },
  {
    method: 'PUT',
    path: /\/email$/,
    message: 'Saving email settings chooses who gets the weekly summary and the alerts, and through which mail server.',
  },
  { method: 'POST', path: /\/email\/test$/, message: 'Sending a test email checks that the mail settings work.' },
  {
    method: 'POST',
    path: /\/mcp$/,
    message: 'The MCP endpoint lets an AI assistant ask for your stats with an API key.',
  },
  {
    method: 'PATCH',
    path: /\/api-keys\/[^/]+$/,
    message: 'Editing an API key changes its name, scope or the websites it may read.',
  },
  {
    method: 'POST',
    path: /\/debug\/generate$/,
    message: 'Generating test data adds made-up websites with traffic, for trying the dashboard.',
  },
  {
    method: 'DELETE',
    path: /\/debug\/sites$/,
    message: 'Removing test data deletes the generated websites and keeps your own.',
  },
  { method: 'PUT', path: /\/site-defaults$/, message: 'Site defaults are the settings every new website starts with.' },
  {
    method: 'POST',
    path: /\/site-defaults\/apply$/,
    message: 'Applying the defaults copies them to the websites you choose.',
  },
  {
    method: 'POST',
    path: /\/sites$/,
    message: 'Adding a website gives it a tracking snippet and its own settings, goals and reports.',
  },
  {
    method: 'DELETE',
    path: /\/sites\/[^/]+$/,
    message: 'Deleting a website removes it with all its visits, events and payments.',
  },
  {
    method: 'POST',
    path: /\/rotate-key$/,
    message: 'A new site key replaces the old one, so servers that send goals and payments need it.',
  },
  { method: 'POST', path: /\/domain-rating$/, message: 'Checking again asks Ahrefs for the site’s Domain Rating now.' },
  { method: 'POST', path: /\/sync$/, message: 'Reading the website takes over its name, color and icon.' },
  {
    method: 'POST',
    path: /\/sync\/apply$/,
    message: 'Applying takes over the name, color and icon found on the website.',
  },
  {
    method: 'DELETE',
    path: /\/share-links\/[^/]+$/,
    message: 'Revoking a share link closes the dashboard for everyone who has it.',
  },
  {
    method: 'PATCH',
    path: /\/webhooks\/[^/]+$/,
    message: 'Editing or pausing a webhook changes what it posts and where.',
  },
  {
    method: 'PATCH',
    path: /\/funnels\/[^/]+$/,
    message: 'Editing a funnel changes its steps and recounts its results.',
  },
  { method: 'POST', path: /\/rematch$/, message: 'Matching again links payments to the visits they came from.' },
  {
    method: 'POST',
    path: /\/import$/,
    message: 'Importing brings in history from Google Analytics, Plausible, Umami and other tools.',
  },
  {
    method: 'DELETE',
    path: /\/data$/,
    message: 'Deleting data removes the visits and events of the dates you choose.',
  },
  {
    method: 'POST',
    path: /\/v1\/payments$/,
    message: 'The payments API records a sale from your server and links it to a visit.',
  },
  { method: 'POST', path: /\/v1\/bots$/, message: 'The bots API records crawler requests your server saw.' },
  { method: 'POST', path: /\/v1\/events$/, message: 'The events API records events sent by your server.' },
  { method: 'POST', path: /\/v1\/goals$/, message: 'The goals API records a goal reached on your server.' },
  {
    method: 'POST',
    path: /\/webhooks\/(stripe|paddle|lemonsqueezy|polar|dodo|creem)\/[^/]+$/,
    message: 'A payment provider’s webhook records its sales and refunds.',
  },
  {
    method: 'POST',
    path: /\/search-console\/connect$/,
    message: 'Connecting Search Console shows the Google searches that find the site.',
  },
  {
    method: 'PUT',
    path: /\/search-console$/,
    message: 'Choosing a property picks which Google Search Console data is shown.',
  },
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
