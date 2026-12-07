import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// Same test as test/helpers/postgres-setup.ts: the Postgres tests run only with a server URL or with the binaries to
// start one. Without either, nothing exercises src/storage/postgres.ts, so it is left out of coverage rather than
// gated at 0% (CI's check job has no Postgres; the server-postgres job runs those tests).
function hasBinary(name: string): boolean {
  try {
    execFileSync(name, ['--version'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}
const postgresTestsRun = Boolean(process.env.ANALYTIK_TEST_POSTGRES_URL) || (hasBinary('initdb') && hasBinary('pg_ctl'))

// Server-side suites (shared, server, storage, adapters, migrate, cli) run in plain Node; the browser parts
// (tracker, client, react, dashboard) get happy-dom. Real browsers run in vitest.browser.config.ts.
const NODE_TESTS = ['test/{shared,server,storage,adapters,migrate,cli}-*.test.ts']
const SERVER_SOURCES = 'src/{shared,server,storage,adapters,migrate,cli}/**/*.ts'
const GATE = { statements: 92, branches: 85, functions: 95, lines: 95 }
// Per-file floor on statements: no single gated file may fall below it, however well the group as a whole does.
// Set from the measured per-file numbers (lowest file 80.00), so it passes today and fails on a drop.
const FILE_FLOOR = 80
// The same for branches, from the same measurement (lowest file 50.00, src/server/import/manage.ts). Raise it as files
// improve; lower it only with a reason stated in the change that does.
const FILE_BRANCH_FLOOR = 50
const GATED = 'src/{shared,server,storage,adapters,migrate,cli,testing,tracker,client,react,dashboard}/**/*.{ts,tsx}'

export default defineConfig({
  plugins: [react()],
  resolve: {
    // The library build generates this module (the dashboard app as strings); tests get a small stand-in.
    alias: {
      'virtual:analytik-standalone': fileURLToPath(new URL('test/helpers/standalone-assets.ts', import.meta.url)),
    },
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          environment: 'node',
          include: NODE_TESTS,
          globalSetup: ['test/helpers/postgres-setup.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'dom',
          environment: 'happy-dom',
          include: ['test/**/*.test.{ts,tsx}'],
          exclude: [...NODE_TESTS, 'test/browser/**'],
          // Under coverage and on a busy runner the dashboard renders take several seconds: a ceiling, not a wait.
          testTimeout: 15_000,
        },
      },
      // Type tests for the public API: `expectTypeOf` only, checked by tsc, nothing runs.
      {
        extends: true,
        test: {
          name: 'types',
          include: [],
          typecheck: { enabled: true, include: ['test/types/**/*.test-d.ts'] },
        },
      },
    ],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      // types.ts is declarations only; src/cli.ts is the few lines that wire the real process into src/cli/run.ts, which the
      // CLI tests run in-process and which is gated. The
      // PNG encoder draws to a canvas, which happy-dom cannot, so test/browser runs it in real browsers.
      exclude: [
        'src/index.ts',
        'src/shared/types.ts',
        'src/cli.ts',
        'src/standalone/main.tsx',
        'src/dashboard/chart-export.ts',
        ...(postgresTestsRun ? [] : ['src/storage/postgres.ts']),
      ],
      reporter: ['text-summary', 'text', 'html', 'lcov'],
      thresholds: {
        [SERVER_SOURCES]: GATE,
        'src/{tracker,client,react,dashboard}/**/*.{ts,tsx}': GATE,
        [GATED]: { statements: FILE_FLOOR, branches: FILE_BRANCH_FLOOR, perFile: true },
      },
    },
  },
})
