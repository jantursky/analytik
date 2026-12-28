import postgres from 'postgres'
import { resendSender } from 'analytik/email'
import { createAnalytik } from 'analytik/server'
import { withDashboard } from 'analytik/standalone'
import { postgresStorage } from 'analytik/storage/postgres'

// Supabase's transaction pooler and Neon's pooled connection have no prepared statements, so they stay off.
const sql = postgres(process.env.DATABASE_URL!, { prepare: false, max: 1 })

const { app } = createAnalytik({
  storage: postgresStorage(sql),
  admin: { password: process.env.ADMIN_PASSWORD!, secret: process.env.SESSION_SECRET! },
  // Vercel Cron sends this as `Authorization: Bearer <CRON_SECRET>`. With it set, the daily call in vercel.json deletes data
  // past each site's retention period, and events no longer start a purge themselves.
  cronSecret: process.env.CRON_SECRET,
  // Optional: an Ahrefs API key shows each site's Domain Rating.
  ahrefs: process.env.AHREFS_API_KEY ? { apiKey: process.env.AHREFS_API_KEY } : undefined,
  // Optional: set both to show Google search keywords under Acquisition (Settings → Search Console).
  searchConsole:
    process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
      ? { clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET }
      : undefined,
  // Optional: set RESEND_API_KEY and EMAIL_FROM for payment alerts, a summary and a tracker-down warning (Settings → Email).
  email:
    process.env.RESEND_API_KEY && process.env.EMAIL_FROM
      ? {
          send: resendSender({ apiKey: process.env.RESEND_API_KEY }),
          from: process.env.EMAIL_FROM,
          to: process.env.EMAIL_TO,
        }
      : undefined,
})

export default withDashboard(app)
