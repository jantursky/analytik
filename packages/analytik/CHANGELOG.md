# Changelog

All notable changes to this project are documented in this file. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.57.0]

### Added

- Share links and the menu bar app show the Domain Rating.

## [1.56.1]

### Fixed

- The toolbar joins Live and Refresh into one control, shows the last update time in the Refresh tooltip (as text only when offline) and centres its controls vertically.
- Tooltips show above site cards, and the Domain Rating has one tooltip and is no longer repeated in the site switcher.

## [1.56.0]

### Added

- `seedDemo` records browser and OS versions.
- Getting started begins with `npx analytik@latest create`; the demo shows every newer feature.

### Fixed

- Headline numbers on a phone show their dividers instead of a grey block.

## [1.55.0]

### Added

- Share links can be locked to a filter.
- Sites can leave out the traffic of chosen countries.
- `onSiteChange` and `onViewChange`, and your own name and logo with `brand`.

### Changed

- The dashboard follows `siteId` and `view` when you change them after mount.

## [1.54.0]

### Added

- Funnels can require properties and strict order, compare periods and be edited in place.
- Page goals: a page view counts as a goal, past visits included.

## [1.53.0]

### Added

- A filter editor in the dashboard, and a switch for single-key shortcuts.

### Changed

- Dashboard dates are days in the site's time zone, so numbers can differ for viewers in another zone.
- Filter chips read as sentences; channels, devices and event types are translated.
- Dashboard, server, storage and demo data size limits are slightly higher.

### Fixed

- Fields and switches have at least 3:1 contrast, tables announce changes and focus stays near a removed filter.

## [1.52.0]

### Added

- The Docker template runs scheduled work, reads email, cron, Search Console and Ahrefs variables and sends the dashboard compressed (`withDashboard(app, { compress })`).

### Changed

- `analytik purge --before` reads a plain date in the site's time zone.
- Server, storage and demo data size limits are slightly higher.

### Fixed

- A long search or channel host no longer fails on D1.
- Old data is purged in bounded steps, so a large site no longer times out.
- Two servers can run migrations at the same time.
- `scheduled()` also refreshes Domain Ratings.

## [1.51.0]

### Added

- `visitorKey` groups backend events of one person into one visitor.

### Changed

- Visitor, new customer and country numbers can change from this version, because some were recorded wrong.
- Server and storage size limits are slightly higher (server 78.2 kB).

### Fixed

- Backend events that name no visitor no longer count as one visitor, and are no longer dropped after many of them.
- Goals sent to `POST /v1/goals` now run hooks and goal webhooks.
- The first payment after a free trial counts as a new customer, credited to the visit that started the trial.
- The first-party proxy records the visitor's country instead of its own.

## [1.50.1]

### Fixed

- Domain Rating reads the scale the public Ahrefs checker shows, so sites no longer show 0 where the checker has a number.

## [1.50.0]

### Added

- Totals of all sites on the sites page, switched on in Settings → Appearance.

### Changed

- Totals of all sites are hidden by default.
- The Domain Rating is a small circle on the corner of the site's icon instead of a badge.

## [1.49.1]

### Fixed

- The demo's end-to-end checks no longer depend on timing; no change for users.

## [1.49.0]

### Added

- Ahrefs Domain Rating per site, shown on the sites and in the site switcher, with an optional API key, a daily check and its recent changes.
- Sync from website takes a dark-theme icon too, shown on a dark dashboard.

## [1.48.0]

### Added

- Spike and drop alerts, a tracking pixel for pages without JavaScript, and totals of all sites (`GET /rollup`).
- Optional Google Search Console keyword report, off unless configured.
- Zoom a chart by dragging it, pause the real-time view, "Last updated" times and a print stylesheet.

### Changed

- Loading shows skeletons, text is at least 12px, real-time announces only a count of new events, and tables fit phones better.
- Size limits: dashboard 653.7 kB to 677.1 kB, standalone 1016.4 kB to 1039.9 kB, language catalogs 438.8 kB to 457.31 kB, views chunk 94.1 kB to 97.63 kB, command palette chunk 10.7 kB to 11.71 kB, dashboard styles 18.48 kB to 18.95 kB, server 72.15 kB to 76.15 kB, Postgres storage 3.4 kB to 3.51 kB, demo data 9.38 kB to 9.5 kB.

### Fixed

- A chart tooltip on All sites was covered by the next card, and Escape did not close the map's place card opened by mouse.

## [1.47.1]

### Fixed

- The Pages breakdown failed on D1 when more than about 95 pages were shown, and erasing a person with more than 99 visitors failed on D1; size limits: server 72.09 kB to 72.15 kB, dashboard 653.6 kB to 653.7 kB, standalone 1016.3 kB to 1016.4 kB.

## [1.47.0]

### Added

- Pages show their average time on the page and scroll depth (`avgTimeOnPage`, `avgScrollDepth` in the breakdown), and a Busiest hours block draws visitors by weekday and hour (`GET /sites/:id/heatmap`).
- Browser version and OS version as breakdown and filter dimensions, major versions only; run `analytik upgrade` (older sessions show no version).
- Channel rules per site map a referrer host or `utm_source` to a channel when stats are read, so they cover past visits and removing one restores them; run `analytik upgrade`.

### Changed

- Size limits: dashboard 644.1 kB to 653.6 kB, standalone 1005.9 kB to 1016.3 kB, server 70.45 kB to 72.09 kB, language catalogs 430.6 kB to 438.8 kB, dashboard styles 18.3 kB to 18.48 kB, views chunk 94 kB to 94.1 kB, demo data and storage opener 9.35 kB to 9.38 kB (new strings in seventeen languages, the heatmap, versions and channel rules).

## [1.46.0]

### Changed

- The command line runs in-process in its tests and counts in coverage, every file also needs half of its branches covered, and tests wait for results instead of fixed delays.
- CI runs the command line and the packed package on Windows and macOS, and a weekly workflow reports a mutation score for ingest, query, privacy and hashing (84.2% on the first run).
- Size limits: standalone 1005.7 kB to 1005.9 kB, dashboard 643.8 kB to 644.1 kB, server 70.4 kB to 70.45 kB, demo data and storage opener 9.31 kB to 9.35 kB (the notes are bundled, and the CLI moved).

## [1.45.0]

### Added

- Docs: a privacy and law page, a glossary, a comparison with Plausible, Umami, Matomo and Google Analytics 4, and a page on breaking changes and upgrading.

### Changed

- The docs checks also cover error codes and tracker attributes, code samples in the docs pages are type-checked, and CI builds the docs and checks their links.
- Size limits: standalone 1005.5 kB to 1005.7 kB and dashboard 643.6 kB to 643.8 kB (both bundle these notes).

## [1.44.0]

### Added

- The standalone server and the Docker image serve `/js/analytik-extras.js`.
- `stats.breakdown()` takes `offset`, like the HTTP route.

### Changed

- A prerelease version (with a `-`) publishes to the `next` tag, never `latest`; a release needs a changelog section with entries; `check` fails when a package export has no build entry or pack test.
- The in-memory limiter evicts without sorting its table; SQLite storage names D1 and Postgres when the runtime has no SQLite module.
- Size limits: standalone 1004.7 kB to 1005.5 kB (the extras script and these notes), dashboard 643.4 kB to 643.6 kB, server 70.3 kB to 70.4 kB, demo data and storage opener 9 kB to 9.31 kB.

## [1.43.1]

### Fixed

- Flaky end-to-end tests for goals and filters.

## [1.43.0]

### Added

- `POST /v1/events`: a backend records page views and goals, one or up to 100, with dates and idempotency keys.
- `createProxyHandler()` in `analytik/server` for a first-party route that keeps the visitor's address; guides for server-side tracking and the proxy.
- Guides to move from GA4, Matomo, GoatCounter and PostHog; deploy pages for Fly.io, Render and Netlify with a `fly.toml` template; framework guides for Hono, Fastify, React Router and TanStack Start.
- React hooks `useTrackEvent`, `useTrackVisible` and `useConsent`.
- `statsCache.ttlMs` (default 10 s): the aggregate stats are kept briefly per site, scope and query; a performance guide.
- `seedEvents()` and `createFakeFetch()` in `analytik/testing`.
- `Dashboard` props `header`, `footer` and `extraViews`; the `ThemeToken` type and a guide listing every theme variable.
- Filters can list several values (`DE|AT`), exclude with `!` (`channel=!Direct`) and match anywhere with `*docs*`; a `hostname` (Domain) breakdown and filter.
- `rateLimit.store: 'database'` to share the event limit across serverless instances, `limits.eventsPerSession`, and `privacy.visitorWindow: 'day'` for a visitor id that changes daily.
- Funnel results carry `truncated`, which is always `false` now that the database counts every event.

### Changed

- Funnels are counted in the database, so a large range is no longer cut at 200,000 events.
- Charts draw at most 400 points; a longer series merges neighbouring buckets and says so.
- The OpenAPI document declares the JSON of every read route, and tests check real answers against it.
- Size limits: dashboard bundle 641.5 kB to 643.4 kB (measured 643.3 kB), language catalogs 430 kB to 430.6 kB, server 68.5 kB to 70.3 kB (70.25 kB: response schemas, stats cache, funnel SQL), whole package 1003 kB to 1004.7 kB (1004.62 kB). New entry: `StatTile` alone, 215 kB (measured 205.15 kB).
- `check-reference` also checks the CLI commands and the API routes against the docs.
- The in-process stats API and the MCP tools answer `invalid_filter` for an unknown filter key instead of ignoring it.

### Fixed

- A path rule with stacked wildcards such as `/**/**/**/**/**/**/**/**/x` could keep the server busy for minutes on a long path; rules are now matched in linear time.
- Selecting text in a table row no longer opens the row; a function among the `<AnalytikProvider>` options now warns in development.
- A client could add pings and goals to another visitor's session by sending its `sid`; the session is now continued only by its own visitor.
- A flood of spoofed addresses no longer resets the count of a client that is over the event limit.

## [1.37.0]

### Added

- `analytik/testing`: an in-memory server with a site, a clock and a tracker-style `postEvent`, for testing code that embeds Analytik.
- Docs: testing reference and a performance and sizing page. Scale tests with 100,000 events and query-plan checks.
- `railway.json` in the Docker template.

### Changed

- Matching a payment to a checkout click no longer pattern-matches every event name in SQL.

## [1.36.1]

### Added

- Docs: Security and privacy checklist, Using the dashboard and Recipes guides, social cards; checks for named settings and missing descriptions.
- Demo: a "Try this" prompt and seed data for each feature, and read-only messages that say what a blocked action would do.

## [1.36.0]

### Added

- Docker image `ghcr.io/jantursky/analytik` (amd64 and arm64), compose file with Postgres, `analytik create --target docker`, a Render blueprint.
- CodeQL, OpenSSF Scorecard, a dependency audit and a CycloneDX SBOM on each GitHub release.

## [1.35.0]

### Added

- Read-only MCP for AI assistants: `POST /v1/mcp` with an API key, or `npx analytik mcp`; tools for sites, summary, breakdowns, goals and time series.

## [1.34.0]

### Added

- Tracker: `data-hash-routing` for hash routers, properties on page views (`data-props`, `analytik.pageview(props)`), and opt-in scroll-depth and form goals in `analytik-extras.js`.
- Path rules per site (Settings, Privacy): exclude paths such as `/admin/**`, or rewrite `/user/:id` before storing.
- Language and screen size as breakdown and filter dimensions; run `analytik upgrade` (older sessions show as unknown).
- Breakdowns take `offset` and answer `X-Total-Count`; the dashboard tables have Show more.
- `trackPageview` and `trackGoal` on the server instance, and a stable `code` in every error response.

## [1.33.1]

### Changed

- Docs: migration guides for Plausible and Umami, one page per framework plus plain HTML, and the earlier features documented; a reference check fails `bun run check` when an export or server option is missing.

## [1.33.0]

### Changed

- Bots: crawler requests are stored as counts per 15-minute slot instead of one row per request. Run `analytik upgrade` to migrate `bot_requests` into `bot_counts`; back up the database first.

### Fixed

- The admin password check no longer reveals the password's length through response timing.
- Strict mode: IPv6 addresses count by their /64 prefix, so rotating privacy addresses no longer split one visitor.

## [1.32.0]

### Added

- Dashboard: a first-run card for sites without events, Retry on failed loads, definitions on the summary tiles, and forced-colors (Windows high contrast) styling.

## [1.31.0]

### Added

- Sites overview: the domain opens the site in a new tab, the online count opens its live map, and the card menu has Settings.

### Changed

- Site cards lift and show a stronger shadow on hover.

## [1.30.0]

### Added

- Opt-in `analytik-extras.js` records file downloads and not-found pages as goals, without enlarging `analytik.js`.

## [1.29.0]

### Added

- Choose which views the navigation shows and in what order (Settings, Appearance, Views), with a start page.
- Chart style setting (Settings, Appearance, Style): Default, Dither or ASCII fills for charts, bars, funnels and retention, also as the `chartStyle` prop.
- Erase or download one visitor's data, from a session in the dashboard, `npx analytik erase` and two admin routes. Payments stay for revenue without personal details.

### Changed

- Retention runs from `/v1/cron` and `scheduled()` in chunks within a time budget (new `cronSecret` option), and the full export streams as newline-delimited JSON (`?version=1` gives the old document); new `npx analytik purge` and `export`.

### Fixed

- Switching Settings sections scrolls back to the top of the section.
- On a phone the Settings sections are one dropdown showing the current section, instead of a strip that hid sections off to the side.

## [1.28.0]

### Changed

- Phones and tablets: the toolbar fades where it scrolls, summary cells fill the row, tables keep their first column in view, panels stack below 900 px, and a display cutout is respected. Documented in the embedding guide, with phone screenshots.

### Fixed

- The Journeys view no longer makes the page wider than the screen in Safari on iPhone.

## [1.27.1]

### Changed

- Updated development tooling (Vitest 5.1, Vite 8.3.6, ESLint 10.14, motion 14.10).

## [1.27.0]

### Added

- Accessibility: axe checks of every view in both themes, larger touch targets, a screen reader message after data changes, and a place list for the map.
- Click a point of a site's sparkline on All sites to open its Overview for that day.
- Demo: hints on what to try, a refusal that says how to try writes locally, Core Web Vitals, goal targets and notes in the seed.

## [1.26.0]

### Added

- An OpenAPI 3.1 document of the API key routes at `GET /v1/openapi.json`, and an optional IP address allow list per API key.

## [1.25.0]

### Added

- API keys for scripts and tools: several keys, read or write, per site, with roll, disable, delete, expiry, limits and an activity log, each step behind the admin password; also served under `/v1`, with e-mail notices.

## [1.24.0]

### Added

- Outgoing webhooks for goals and payments (signed JSON or a chat line), managed in Settings → Payments and API.
- Server `hooks` option (`beforeIngest`, `onEvent`, `onPayment`) and `webhooks.fetch` to guard outgoing requests.
- Share links work as a Stats API token: `Authorization: Bearer`, a header or in the address.
- Journeys zooms and moves: buttons, Ctrl or ⌘ with the wheel, drag, and the keys +, -, 0 and arrows.

### Fixed

- The Events list loads with an ad blocker on (`/event-log`, `/events` still works); a blocked request says so.

## [1.23.0]

### Added

- Properties of a goal: break its events down by key and value in the Events view, and filter every view with `prop:<key>`.
- `/event` limits one client to 300 events a minute per site (`rateLimit` option), answering 429 with `Retry-After`.

### Changed

- The retention purge runs after the response where the runtime allows it; migrations add three indexes (slower on very large tables).

## [1.22.0]

### Added

- Sync from website: Settings reads the site's own page and takes over its name, icon and colour (you choose which), and says if the tracker is on the page; new sites fill themselves in.
- The refresh button on All sites turns while it loads.

### Changed

- Site icons are stored by the server and shown from there; the standalone page no longer allows images from other hosts.

## [1.21.0]

### Changed

- Dashboard header: a fade and an arrow show on the side where more views are hidden.
- Setup help: the not-found reply names the base path, `/health` shows the failure to admins, `doctor` checks Postgres against its own migrations, and new framework and troubleshooting docs.

## [1.20.0]

### Added

- Journeys view (where sessions go after the first page) and Retention view (weekly cohorts of new visitors, Persistent mode), both admin only.

## [1.19.0]

### Changed

- Site sparklines start at zero and show a faint dashed baseline for it.

## [1.18.0]

### Added

- Share links are made for the Mac menu bar app or as a shared link with a dropdown of views, in Settings → Sharing and Defaults; Select all included.

### Changed

- Share links may read the site icon, so the Mac app shows it.
- The links made in Defaults stay while you switch settings pages.

## [1.17.0]

### Added

- `analytik menubar` installs the Mac menu bar app; Settings → Sharing shows the command and a Get the Mac app button.

## [1.16.0]

### Added

- Settings → Sharing shows a Mac app link next to a new share link, for the Mac menu bar app in `apps/menubar`.
- A "Got an idea?" link under the dashboard opens a new GitHub issue.
- Settings → Defaults sets timezone, currency, privacy, retention and tracking once for new sites, and applies a card to every site after confirming.
- Pausing tracking asks for confirmation.
- Settings → Defaults creates read-only share links for several sites at once, with one text that adds them all to the Mac app.

### Changed

- Settings → Payments and API lists only the payment providers you added; add and remove them in place.

### Fixed

- The site name in a shared dashboard's toolbar is as tall as the other controls.

## [1.15.0]

### Added

- Goal targets in Settings → Goals (a number per week, month or quarter) with progress and an estimate in the overview's Goals block, and `GET /api/sites/:id/targets`. Run `analytik upgrade` to add the new column.
- Core Web Vitals (LCP, INP, CLS), opt in per site and sampled: `data-vitals` loads a 0.5 kB script for sampled page views only, reports ride on the leave beacon, and the Pages view rates the 75th percentile per page. Run `analytik upgrade` to add the new table.

### Changed

- Meters in the channel, source, country, browser, OS and device breakdowns show each row's share of the total; the site switcher is sorted by name; new projects get an `analytik:upgrade` script (`bun upgrade` is a Bun command).

## [1.14.0]

### Added

- About 50 more browsers recognised (Internet Explorer, UC, QQ, Huawei, Mi, Whale, Waterfox, Falkon, in-app browsers and more), most with a mark in the dashboard.
- One payment provider account can feed several sites: a webhook ignores payments for another site (`analytik_site_id` from `attribution()`, a visitor seen only elsewhere, or a renewal another site sold).

## [1.13.0]

### Added

- Share links in Settings → Sharing (named, limited to chosen views, with expiry and revoke, cached by your CDN), read-only shared dashboards, and notes on the charts, also from `POST /api/v1/annotations`. Run `analytik upgrade` to add the new tables.
- Export CSV on every table and breakdown, and Export PNG on every chart.

## [1.12.0]

### Added

- Bots view: which crawlers (AI answers, indexing, training) request which pages, reported by your server with `POST /api/v1/bots`. Run `analytik upgrade` to add the new table.
- Email notifications: payment alerts, a daily or weekly summary and a tracker-down warning, set up in Settings → Email with a sender from `analytik/email` and a schedule (`scheduled()` or `POST /api/v1/cron`). Run `analytik upgrade` to add the new tables.
- Payment webhook adapters for Paddle, Polar, Razorpay, Creem and Gumroad, with their logos.
- "Import from another tool" in the site switcher.

### Security

- Login attempts are counted before the password check, `identify()` no longer rewrites a stored email, name or user id, and API responses are sent with `no-store` and `nosniff`.

## [1.11.1]

### Fixed

- The 1.11.0 release build failed on a currency-order test and never reached npm; 1.11.1 has the same features.

## [1.11.0]

### Added

- Ignore your own visits: IP ranges (CIDR), "Add my current IP", an "ignore this browser" link and an option to ignore signed-in admins. Run `analytik upgrade` to add the new column.
- All sites: a trend line and the change on each card, with a 24 hours / 7 / 30 days picker and Refresh.
- Sessions: show, hide and reorder the table's columns.
- The dashboard remembers your period, comparison and breakdown tabs between visits.
- Brand logos in the Site integration prompt and Import data pickers, a "Copied" toast, and pickers in alphabetical order.

### Fixed

- The Sessions table no longer makes the whole page scroll sideways.
- Correct GoatCounter, Matomo and Dodo Payments logos.

## [1.10.0]

### Added

- Data import from **Matomo**, **GoatCounter**, **Google Analytics 4** (BigQuery export) and **PostHog**, next to Umami and Simple Analytics; platform logos in the import dialog and sample files in Debug.
- `analytik upgrade` prints the Worker size next to Cloudflare's limit; new projects get an `upgrade` script.

## [1.9.2]

### Fixed

- The 1.9.1 release build failed on a slow end-to-end test and never reached npm; 1.9.2 has the same features.

## [1.9.1]

### Fixed

- The 1.9.0 release build failed on two flaky tests and never reached npm; 1.9.1 has the same features.

## [1.9.0]

### Added

- Data import from **Umami** and **Simple Analytics**: Settings → Data → Import data, or `analytik import`. Repeat-safe, removable, kept apart from tracked visits.
- **All sites**: "Add website" is now a menu with **New website** and **Import from another tool** (platform choice, drag and drop, preview, confirmation).
- Copy button for page URLs in Pages, Events, Visitor timeline and the live feed.
- Debug: downloadable sample import files.

### Changed

- Migration `0002_imported` adds an `imported` column to sessions and events (also in exports).
- Average visit duration ignores imported visits with unknown duration.
- Toolbar and dialogs get a divider and shadow only while content scrolls beneath them; dialog headings and buttons stay in view.
- Pause tracking in the site menu is amber, Resume is green; buttons have a hover state.

### Fixed

- Long URLs no longer overflow the live feed.

## [1.8.1]

### Fixed

- 1.8.0 failed its release checks and never reached npm; 1.8.1 has the same features.

## [1.8.0]

### Added

- Command palette (⌘K) and keyboard shortcuts.
- Saved filter segments.
- Compare periods in the toolbar, charts and breakdowns.
- Changelog section in Settings.
- Dashboard translated into 18 languages, with a `locale` prop and a `messages` override.
- With `urlState`, the address also keeps the Settings section, range, interval and filters.

### Changed

- Country flags are round SVG flags (Circle Flags) instead of emoji.
- New default number format, "The language's own".

### Fixed

- No more scrolling past the end of the standalone dashboard.

## [1.7.0]

### Changed

- A shorter Add a website dialog: domain and name first, other options in a collapsible row; a new site starts with the newest site's settings.

## [1.6.0]

### Changed

- The tracker is served at `/js/analytik.js`; the old `/analytik.js` still works in `withDashboard`.

## [1.5.0]

### Added

- Privacy modes explain what they store and whether they need a cookie banner.
- Tracking code: mode descriptions and a prompt for coding assistants.

### Fixed

- Site icon edge in the dark theme.

## [1.4.1]

### Changed

- The Live map follows the dashboard theme.

### Fixed

- Padding of empty and loading states.

## [1.4.0]

### Added

- `urlState` keeps the open site and view in the address.

### Changed

- Smaller footer; no page jump when switching views.

## [1.3.0]

### Added

- Add several overview blocks at once; theme switch in the header.

### Changed

- Debug section only with `debug: true`; spacing and badge fixes.

## [1.2.0]

### Added

- Update notice, `analytik upgrade`, Dependabot config in the templates and server-fetched site icons.
- Theme switch on the login screen.

### Changed

- New login screen and error notes; pause and delete styled as warning and danger.

## [1.1.0]

### Added

- `analytik/standalone` (`withDashboard`), the `analytik create` command and Cloudflare and Vercel templates.
- Dashboard theme setting.

## [1.0.0]

### Added

- Hono server with strict, enriched and persistent privacy modes.
- D1, Postgres, SQLite and in-memory storage.
- Tracker script, ESM client, React bindings and an embeddable dashboard.
- Payments API with Stripe, Dodo and Lemon Squeezy.
- All sites view, pause and delete sites, request savings and debug tools.
