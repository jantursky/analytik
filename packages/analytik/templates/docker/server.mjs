import { serve } from '@hono/node-server'
import postgres from 'postgres'
import { resendSender } from 'analytik/email'
import { createAnalytik } from 'analytik/server'
import { withDashboard } from 'analytik/standalone'
import { postgresStorage } from 'analytik/storage/postgres'
import { sqliteStorage } from 'analytik/storage/sqlite'

// With DATABASE_URL the data lives in Postgres; without it, in a SQLite file on the /data volume (one instance only).
const storage = process.env.DATABASE_URL
  ? postgresStorage(postgres(process.env.DATABASE_URL, { max: 10 }))
  : sqliteStorage(process.env.DATABASE_PATH ?? '/data/analytik.db')
await storage.migrate()

const { env } = process
const analytik = createAnalytik({
  storage,
  admin: { password: process.env.ADMIN_PASSWORD, secret: process.env.SESSION_SECRET },
  // Behind Caddy, nginx or a load balancer that sets X-Forwarded-For, set TRUST_PROXY=forwarded so visitors get their
  // own address. Only do that when the proxy is the one way to reach this container.
  trustProxy: process.env.TRUST_PROXY || undefined,
  // Optional: with it set, `/api/v1/cron` runs the scheduled work too, and events no longer start a purge themselves.
  cronSecret: env.CRON_SECRET || undefined,
  // Optional: set RESEND_API_KEY and EMAIL_FROM for payment alerts, a summary and a tracker-down warning (Settings → Email).
  email:
    env.RESEND_API_KEY && env.EMAIL_FROM
      ? { send: resendSender({ apiKey: env.RESEND_API_KEY }), from: env.EMAIL_FROM, to: env.EMAIL_TO || undefined }
      : undefined,
  // Optional: set both to show Google search keywords under Acquisition (Settings → Search Console).
  searchConsole:
    env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
      ? { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET }
      : undefined,
  // Optional: an Ahrefs API key shows each site's Domain Rating.
  ahrefs: env.AHREFS_API_KEY ? { apiKey: env.AHREFS_API_KEY } : undefined,
})

// Nothing in front of the container has to compress, so the server does.
const handler = withDashboard(analytik.app, { compress: true })
serve({ fetch: handler.fetch, port: Number(process.env.PORT ?? 3000) }, ({ port }) =>
  console.log(`Analytik listening on port ${port}`),
)

// Retention, alerts, summaries and Domain Ratings, now and every hour. Each email goes out once, also with several
// containers on one database. SCHEDULE=off leaves it to a scheduler of your own that calls `/api/v1/cron`.
if (env.SCHEDULE !== 'off') {
  const run = () =>
    analytik.scheduled().then(
      (result) => console.log('Analytik scheduled work done', JSON.stringify(result)),
      (error) => console.error('Analytik scheduled work failed', error),
    )
  void run()
  setInterval(run, 60 * 60 * 1000)
}
