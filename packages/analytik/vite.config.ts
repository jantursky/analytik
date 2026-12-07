import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import react from '@vitejs/plugin-react'
import { type Plugin, build, defineConfig } from 'vite'
import dts from 'vite-plugin-dts'

const root = (path: string): string => resolve(import.meta.dirname, path)

// One entry per subpath export in package.json; `storage/d1` builds to dist/storage/d1.js.
const entries = {
  // Server side: runs on Workers, Vercel, Bun and Node.
  index: 'src/index.ts',
  server: 'src/server/index.ts',
  email: 'src/server/email/senders.ts',
  'storage/d1': 'src/storage/d1.ts',
  'storage/postgres': 'src/storage/postgres.ts',
  'storage/sqlite': 'src/storage/sqlite.ts',
  'storage/memory': 'src/storage/memory.ts',
  'adapters/stripe': 'src/adapters/stripe.ts',
  'adapters/dodo': 'src/adapters/dodo.ts',
  'adapters/lemonsqueezy': 'src/adapters/lemonsqueezy.ts',
  'adapters/paddle': 'src/adapters/paddle.ts',
  'adapters/polar': 'src/adapters/polar.ts',
  'adapters/razorpay': 'src/adapters/razorpay.ts',
  'adapters/creem': 'src/adapters/creem.ts',
  'adapters/gumroad': 'src/adapters/gumroad.ts',
  migrate: 'src/migrate/index.ts',
  // For tests of code that embeds analytik; no other entry imports it (see test/testing-isolation.test.ts).
  testing: 'src/testing/index.ts',
  cli: 'src/cli.ts',
  // Browser side. The tracker script (dist/analytik.js) is a separate IIFE build below.
  client: 'src/client/index.ts',
  react: 'src/react/index.ts',
  dashboard: 'src/dashboard/index.ts',
  // The server-side wrapper that serves the dashboard built into it; see standaloneAssets() below.
  standalone: 'src/standalone/index.ts',
}

const PEERS = ['hono', 'pg', 'postgres', 'react', 'react-dom', '@base-ui/react', 'recharts', 'motion']
const isExternal = (id: string): boolean =>
  /^(node|bun|cloudflare):/.test(id) || PEERS.some((name) => id === name || id.startsWith(`${name}/`))

/** The dashboard stylesheet ships as-is: plain CSS variables, nothing to compile. */
function dashboardCss(): Plugin {
  return {
    name: 'analytik:dashboard-css',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'dashboard.css',
        source: readFileSync(root('src/dashboard/styles.css')),
      })
    },
  }
}

/**
 * `virtual:analytik-standalone`: builds the dashboard as a browser app and the tracker as a script, and hands both
 * to src/standalone as strings, so `analytik/standalone` carries everything a Worker needs to serve them.
 */
function standaloneAssets(): Plugin {
  const id = 'virtual:analytik-standalone'
  const output = async (config: Parameters<typeof build>[0]) => {
    const result = await build({ configFile: false, logLevel: 'warn', ...config })
    const bundles = Array.isArray(result) ? result : [result]
    return bundles.flatMap((bundle) => ('output' in bundle ? bundle.output : []))
  }
  return {
    name: 'analytik:standalone-assets',
    resolveId: (source) => (source === id ? `\0${id}` : undefined),
    async load(loaded) {
      if (loaded !== `\0${id}`) return undefined
      const files = await output({
        plugins: [react()],
        build: {
          write: false,
          target: 'es2022',
          minify: true,
          cssCodeSplit: false,
          rollupOptions: { input: root('src/standalone/main.tsx'), output: { inlineDynamicImports: true } },
        },
      })
      const scripts = await output({
        build: {
          write: false,
          target: 'es2020',
          minify: true,
          lib: { entry: root('src/tracker/tracker.ts'), formats: ['iife'], name: 'analytikTracker' },
        },
      })
      const vitals = await output({
        build: {
          write: false,
          target: 'es2020',
          minify: true,
          lib: { entry: root('src/tracker/vitals.ts'), formats: ['iife'], name: 'analytikVitals' },
        },
      })
      const extras = await output({
        build: {
          write: false,
          target: 'es2020',
          minify: true,
          lib: { entry: root('src/tracker/extras.ts'), formats: ['iife'], name: 'analytikExtras' },
        },
      })
      const code = (list: typeof files): string => {
        const chunk = list.find((file) => file.type === 'chunk')
        return chunk && 'code' in chunk ? chunk.code : ''
      }
      const css = files.find((file) => file.type === 'asset' && file.fileName.endsWith('.css'))
      return `export default ${JSON.stringify({
        js: code(files),
        css: css && 'source' in css ? String(css.source) : '',
        tracker: code(scripts),
        vitals: code(vitals),
        extras: code(extras),
      })}`
    },
  }
}

/** `<script src=".../analytik.js">` and the opt-in `analytik-vitals.js` and `analytik-extras.js`: self-contained IIFEs, built after the library. */
function trackerScript(): Plugin {
  return {
    name: 'analytik:tracker',
    apply: 'build',
    async closeBundle() {
      for (const [entry, name, fileName] of [
        ['src/tracker/tracker.ts', 'analytikTracker', 'analytik.js'],
        ['src/tracker/vitals.ts', 'analytikVitals', 'analytik-vitals.js'],
        ['src/tracker/extras.ts', 'analytikExtras', 'analytik-extras.js'],
      ] as const) {
        await build({
          configFile: false,
          logLevel: 'warn',
          build: {
            outDir: root('dist'),
            emptyOutDir: false,
            target: 'es2020',
            minify: true,
            lib: { entry: root(entry), formats: ['iife'], name, fileName: () => fileName },
          },
        })
      }
    },
  }
}

export default defineConfig({
  plugins: [
    react(),
    dts({ tsconfigPath: './tsconfig.build.json', include: ['src'], bundleTypes: true }),
    dashboardCss(),
    standaloneAssets(),
    trackerScript(),
  ],
  build: {
    lib: {
      entry: Object.fromEntries(Object.entries(entries).map(([name, path]) => [name, root(path)])),
      formats: ['es'],
      fileName: (_format, name) => `${name}.js`,
    },
    rollupOptions: {
      external: isExternal,
      output: {
        // The 'use client' directives of the react and dashboard entries are kept from their sources.
        banner: (chunk) => (chunk.name === 'cli' ? '#!/usr/bin/env node' : ''),
        chunkFileNames: 'chunks/[name]-[hash].js',
      },
    },
    sourcemap: true,
    minify: true,
    target: 'es2022',
    emptyOutDir: true,
  },
})
