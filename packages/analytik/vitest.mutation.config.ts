import { fileURLToPath } from 'node:url'

import { defineConfig } from 'vitest/config'

// The tests that Stryker runs for each mutant (stryker.config.json): the server and shared suites that exercise the
// mutated modules, in plain Node, with no coverage, no Postgres and no browser. Never part of `bun run check`.
export default defineConfig({
  resolve: {
    alias: {
      'virtual:analytik-standalone': fileURLToPath(new URL('test/helpers/standalone-assets.ts', import.meta.url)),
    },
  },
  test: {
    name: 'mutation',
    environment: 'node',
    include: ['test/{shared,server}-*.test.ts'],
    testTimeout: 30_000,
  },
})
