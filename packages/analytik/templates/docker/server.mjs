import { serve } from '@hono/node-server'
import postgres from 'postgres'
import { createAnalytik } from 'analytik/server'
import { withDashboard } from 'analytik/standalone'
import { postgresStorage } from 'analytik/storage/postgres'
import { sqliteStorage } from 'analytik/storage/sqlite'

// With DATABASE_URL the data lives in Postgres; without it, in a SQLite file on the /data volume (one instance only).
const storage = process.env.DATABASE_URL
  ? postgresStorage(postgres(process.env.DATABASE_URL, { max: 10 }))
  : sqliteStorage(process.env.DATABASE_PATH ?? '/data/analytik.db')
await storage.migrate()

const { app } = createAnalytik({
  storage,
  admin: { password: process.env.ADMIN_PASSWORD, secret: process.env.SESSION_SECRET },
  // Behind Caddy, nginx or a load balancer that sets X-Forwarded-For, set TRUST_PROXY=forwarded so visitors get their
  // own address. Only do that when the proxy is the one way to reach this container.
  trustProxy: process.env.TRUST_PROXY || undefined,
})

const handler = withDashboard(app)
serve({ fetch: handler.fetch, port: Number(process.env.PORT ?? 3000) }, ({ port }) =>
  console.log(`Analytik listening on port ${port}`),
)
