import { defineMeta } from 'blume'

export default defineMeta({
  title: 'Deploy',
  order: 5,
  pages: [
    'cloudflare-workers-d1',
    'vercel-supabase',
    'railway-postgres',
    'fly-io',
    'render',
    'netlify-supabase',
    'docker',
    'bun-node-sqlite',
    'backups-retention-and-upgrades',
    'performance-and-sizing',
  ],
})
