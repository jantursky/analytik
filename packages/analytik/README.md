<p align="center">
  <img src="https://raw.githubusercontent.com/jantursky/analytik/main/.github/assets/banner.svg" alt="Analytik: simple, private, fast web analytics" width="420">
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/analytik"><img alt="npm" src="https://img.shields.io/npm/v/analytik"></a>
  <a href="https://github.com/jantursky/analytik/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/jantursky/analytik/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://codecov.io/gh/jantursky/analytik"><img alt="coverage" src="https://codecov.io/gh/jantursky/analytik/graph/badge.svg"></a>
  <img alt="types" src="https://img.shields.io/npm/types/analytik">
  <a href="LICENSE"><img alt="license" src="https://img.shields.io/npm/l/analytik"></a>
</p>

<p align="center">
  <a href="https://analytik-docs.vercel.app">Docs</a> ·
  <a href="https://analytik.vercel.app">Demo</a> ·
  <a href="https://www.npmjs.com/package/analytik">npm</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

# Analytik

Web analytics you host yourself. The default `strict` mode is designed to avoid needing a cookie banner (see the [privacy page](https://analytik-docs.vercel.app/concepts/privacy-modes) for the conditions). A Hono server for Cloudflare Workers, Vercel, Railway, Bun or Node, storage on D1, Postgres (Supabase) or SQLite, a 4 KB tracker, React bindings and a dashboard you can embed.

<a href="https://analytik.vercel.app/#dashboard">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/jantursky/analytik/main/.github/assets/dashboard-dark.png">
    <img alt="The Analytik dashboard: visitors, revenue and a breakdown by source, page and device" src="https://raw.githubusercontent.com/jantursky/analytik/main/.github/assets/dashboard-light.png">
  </picture>
</a>

<p>
<a href="https://analytik.vercel.app/#dashboard"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/jantursky/analytik/main/.github/assets/live-dark.png">
  <img alt="The live view: a map of who is on the site now and what they just did" src="https://raw.githubusercontent.com/jantursky/analytik/main/.github/assets/live-light.png" width="49%">
</picture></a>
<a href="https://analytik.vercel.app/#dashboard"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/jantursky/analytik/main/.github/assets/revenue-dark.png">
  <img alt="Revenue: totals, revenue over time, revenue by channel and the payments list" src="https://raw.githubusercontent.com/jantursky/analytik/main/.github/assets/revenue-light.png" width="49%">
</picture></a>
</p>

## What you get

- **Strict mode by default.** The tracker stores no identifier on the visitor's device and no IP address is kept. The visitor id is a pseudonymous hash of IP, user agent and site, salted with a random value that is removed from the live database once the next month starts. Do Not Track visitors are still counted, in strict mode. Strict mode is designed to avoid needing consent, which is not legal advice.
- **Two more modes when you need them.** `enriched` adds a per-tab id after the visitor consents. `persistent` uses first-party cookies like most analytics tools do, and should be treated as needing consent in the EU.
- **Revenue.** A payments API with refunds, optional Stripe, Dodo, Lemon Squeezy, Paddle, Polar, Razorpay, Creem and Gumroad webhook adapters, and attribution to the visit that brought the buyer.
- **Goals and funnels.** Record events from the page or your server, or count a page view as a goal. Funnels take property conditions and strict order, and compare periods; goals take weekly, monthly or quarterly targets. See [funnels and goals](https://analytik-docs.vercel.app/guides/funnels-and-goals).
- **A full dashboard.** Sources, pages, events, journeys, retention, busiest hours, time on page and scroll depth, browser and OS versions, Core Web Vitals, a live map and totals of all your sites. Filter editor, saved segments, comparisons, chart zoom and notes, channel and path rules, 18 languages, light and dark, CSV, PNG and JSON export. See [using the dashboard](https://analytik-docs.vercel.app/guides/using-the-dashboard).
- **Alerts and reports.** Spike and drop alerts, payment alerts, a daily or weekly summary and a warning when tracking stops ([email](https://analytik-docs.vercel.app/guides/email-notifications)), and webhooks for goals and payments.
- **Share and embed.** Read-only links with a name, expiry and address allowlist, optionally locked to a filter. Embed `<Dashboard />` in your app under your own name and drive it from your navigation. See [embedding](https://analytik-docs.vercel.app/guides/dashboard-embedding).
- **Search and reputation.** Optional [Google Search Console keywords](https://analytik-docs.vercel.app/guides/search-console), Ahrefs Domain Rating, and [bot and AI crawler traffic](https://analytik-docs.vercel.app/guides/bot-traffic).
- **For your backend and tools.** A [server-side events API](https://analytik-docs.vercel.app/guides/server-side-tracking), API keys with an OpenAPI document, a read-only [MCP server](https://analytik-docs.vercel.app/guides/mcp) for AI assistants, a [first-party proxy](https://analytik-docs.vercel.app/guides/first-party-proxy), a tracking pixel and testing helpers.
- **You decide what is counted.** Leave out your own addresses, signed-in admins, paths and whole countries.
- **Bring your history.** Import the visits and events of Umami, Simple Analytics, Matomo, GoatCounter, Google Analytics 4 or PostHog from Settings or with `analytik import`. A repeated import adds nothing, and an import can be removed without touching what Analytik tracked.
- **One server, three databases.** It runs on D1, Postgres and SQLite, and the tests run every case against each of them.

## Install

```sh
bun add analytik hono
```

## Mac menu bar app

<p>
  <img src="https://raw.githubusercontent.com/jantursky/analytik/main/.github/assets/mac-app-icon.png" alt="The Analytik Menu Bar app icon" width="96" align="left">
  Visitors online next to an icon in the menu bar, today's numbers and a chart one click away, for one or several sites. It reads with a revocable share link and needs macOS 14 or later.
</p>

```sh
npx analytik menubar
```

Or download the zip from the [releases](https://github.com/jantursky/analytik/releases?q=menubar). More in the [guide](https://analytik-docs.vercel.app/guides/mac-menu-bar#install).

## A server in a dozen lines

```ts sample
import { createAnalytik } from 'analytik/server'
import { d1Storage } from 'analytik/storage/d1'

interface Env {
  DB: Parameters<typeof d1Storage>[0]
  ADMIN_PASSWORD: string
  SESSION_SECRET: string
}

export default {
  fetch(request: Request, env: Env) {
    const { app } = createAnalytik({
      storage: d1Storage(env.DB),
      admin: { password: env.ADMIN_PASSWORD, secret: env.SESSION_SECRET },
    })
    return app.fetch(request, env)
  },
}
```

Then add the tracker to your site:

```html
<script defer src="https://analytics.example.com/js/analytik.js" data-site="my-site" data-mode="strict"></script>
```

Track an event or a sale from your own code:

```ts sample
import { createClient } from 'analytik/client'

const analytik = createClient({ site: 'my-site', api: 'https://analytics.example.com/api' })

analytik.track('signup', { plan: 'pro' })
analytik.revenue('purchase', 49.9, { currency: 'EUR', orderId: '1042' })
```

## How it works

1. The tracker (`src/tracker`) sends pageviews, engaged time, outbound clicks and your events to `POST /api/event`, using a `text/plain` beacon so no preflight is needed.
2. The server (`src/server`) checks the origin against the site's domain, drops bots, and computes the visitor id with the monthly salt.
3. Sessions, events and payments land in the storage adapter you chose (`src/storage`).
4. Payments arrive through `POST /api/v1/payments` or a provider webhook (`src/adapters`) and are matched to the visit that led to them.
5. The dashboard (`src/dashboard`) reads the admin API. Embed `<Dashboard />` in your own app or use the one in the demo.

## Deploy

| Where                                                                                   | Storage                   | Good for                                |
| --------------------------------------------------------------------------------------- | ------------------------- | --------------------------------------- |
| [**Cloudflare Workers**](https://analytik-docs.vercel.app/deploy/cloudflare-workers-d1) | D1                        | The free plan, no server to run (below) |
| [**Vercel**](https://analytik-docs.vercel.app/deploy/vercel-supabase)                   | Supabase or Neon Postgres | Already hosting your site on Vercel     |
| [**Railway**](https://analytik-docs.vercel.app/deploy/railway-postgres)                 | Railway Postgres          | A long-running service with a database  |
| [**Bun or Node**](https://analytik-docs.vercel.app/deploy/bun-node-sqlite)              | SQLite file               | A VPS or a Docker container             |

### Cloudflare in one command

```bash
npx analytik@latest create my-stats
```

It installs the packages, signs you in to Cloudflare, creates the D1 database, deploys a Worker that serves the dashboard, the tracker and the API, and sets the secrets. You get the address and a dashboard password at the end: open it, sign in, add your site and paste the snippet. A small site fits Cloudflare's free plan.

**Prefer to click?**

**Cloudflare** (Workers and D1)<br>
[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/jantursky/analytik/tree/main/packages/analytik/templates/cloudflare)

**Vercel** (a function with Postgres)<br>
[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fjantursky%2Fanalytik&root-directory=packages%2Fanalytik%2Ftemplates%2Fvercel&project-name=analytik&env=DATABASE_URL,ADMIN_PASSWORD,SESSION_SECRET&envDescription=A%20pooled%20Postgres%20URL%2C%20the%20dashboard%20password%20and%2032%2B%20random%20characters)

The Cloudflare button copies the template to your GitHub and deploys it, and asks for two values on its screen: `ADMIN_PASSWORD` (the password you will sign in with) and `SESSION_SECRET` (32 or more random characters, `openssl rand -hex 32`). The Vercel one does the same for a function with Postgres (Supabase or Neon) and asks for the connection string and the two secrets. `npx analytik@latest create my-stats --target vercel` writes the Vercel project to deploy yourself.

The Worker is a few lines. The dashboard is built into `analytik/standalone`, so there is no app to build:

```ts
import { createAnalytik } from 'analytik/server'
import { withDashboard } from 'analytik/standalone'
import { d1Storage } from 'analytik/storage/d1'

interface Env {
  DB: D1Database
  ADMIN_PASSWORD: string
  SESSION_SECRET: string
}

let handler: ReturnType<typeof withDashboard<[Env, ExecutionContext]>> | undefined

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    handler ??= withDashboard(
      createAnalytik({
        storage: d1Storage(env.DB),
        admin: { password: env.ADMIN_PASSWORD, secret: env.SESSION_SECRET },
      }).app,
    )
    return handler.fetch(request, env, ctx)
  },
}
```

The [Cloudflare guide](https://analytik-docs.vercel.app/deploy/cloudflare-workers-d1) has the manual steps, a custom domain, the free-plan limits and a first-party route for ad blockers. To put the dashboard inside your own React app instead, see [embedding the dashboard](https://analytik-docs.vercel.app/guides/dashboard-embedding).

## Why another analytics tool

Self-hosted analytics already has good, mature projects. [Plausible](https://plausible.io) keeps its data in ClickHouse, [Umami](https://umami.is) in PostgreSQL and [Matomo](https://matomo.org) in MySQL or MariaDB. If you prefer a bigger project, use one of them.

Analytik is for the case where analytics should be a part of what you already deploy: one npm package that runs on Cloudflare Workers, Vercel, Bun or Node, keeps its data in D1, Postgres or SQLite, and has a dashboard you can embed in your own React app. The [comparison page](https://analytik-docs.vercel.app/guides/compared-with-other-tools) puts the tools side by side, with a source and date for each fact.

## Support

Browsers: the tracker targets ES2020, so any evergreen browser. Runtimes: Cloudflare Workers, Bun 1.3+, Node 22.19+, Vercel Functions. The dashboard and React bindings need React 19.

## Contributing

See [CONTRIBUTING.md](https://github.com/jantursky/analytik/blob/main/CONTRIBUTING.md). Security notes are in [SECURITY.md](https://github.com/jantursky/analytik/blob/main/SECURITY.md).

## License

[MIT](LICENSE)

Country flags are from [Circle Flags](https://github.com/HatScripts/circle-flags) by HatScripts (MIT), see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
