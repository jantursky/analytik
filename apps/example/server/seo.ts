import { readFileSync } from 'node:fs'

import type { Plugin } from 'vite'

import { DEMO_URL, INSTALL_COMMAND } from '../src/lib/hero'
import { MODES } from '../src/lib/privacy'
import { SERVER_TARGETS, SITE_TARGETS } from '../src/lib/prompts'
import { DEFAULT_OPTIONS, scriptTag } from '../src/lib/snippet'

const DOCS_URL = 'https://analytik-docs.vercel.app'
const REPO_URL = 'https://github.com/jantursky/analytik'
const NPM_URL = 'https://www.npmjs.com/package/analytik'

const library = (file: string): string =>
  readFileSync(new URL(`../../../packages/analytik/${file}`, import.meta.url), 'utf8')

/** The README's code samples, which `bun run check` type-checks, so llms.txt can't show code that does not compile. */
const readmeSamples = (): string[] =>
  [...library('README.md').matchAll(/^```ts sample\n([\s\S]*?)^```/gm)].map((match) => (match[1] ?? '').trimEnd())

const list = (items: readonly { label: string }[]): string => items.map((item) => item.label).join(', ')

/** The text served at /llms.txt, written for a coding assistant adding Analytik to a project. */
export const llmsText = (): string => {
  const [server, client] = readmeSamples()
  if (!server || !client) throw new Error('llms.txt needs the server and client samples of the package README')
  const tag = scriptTag(DEFAULT_OPTIONS)
  return `# Analytik

> Web analytics you host yourself, cookieless by default: a Hono server, storage on D1, Postgres or SQLite, a small tracker, React bindings, revenue tracking and an embeddable React dashboard. npm package \`analytik\`, MIT.

## Install

\`\`\`sh
${INSTALL_COMMAND}
\`\`\`

## Server (Cloudflare Workers with D1)

\`\`\`ts
${server}
\`\`\`

## Tracker on the site

\`\`\`html
${tag}
\`\`\`

## Events and revenue

\`\`\`ts
${client}
\`\`\`

## Privacy modes

${MODES.map((mode) => `- \`${mode.mode}\`: stored on the device: ${mode.deviceStorage} Consent banner: ${mode.banner}`).join('\n')}

## Where it runs

- Server: ${list(SERVER_TARGETS)}
- Sites: ${list(SITE_TARGETS)}

## Links

- [Documentation](${DOCS_URL})
- [Full documentation as one file](${DOCS_URL}/llms-full.txt)
- [Deploy guides](${DOCS_URL}/deploy/cloudflare-workers-d1)
- [Live demo](${DEMO_URL})
- [Source](${REPO_URL})
- [npm](${NPM_URL})
`
}

/** Serves /llms.txt and writes the JSON-LD with the library's current version into the page. */
export const demoSeo = (): Plugin => ({
  name: 'demo-seo',
  configureServer(server) {
    server.middlewares.use('/llms.txt', (_request, response) => {
      response.setHeader('Content-Type', 'text/plain; charset=utf-8')
      response.end(llmsText())
    })
  },
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'llms.txt', source: llmsText() })
  },
  transformIndexHtml() {
    const { version, description } = JSON.parse(library('package.json')) as { version: string; description: string }
    const data = {
      '@context': 'https://schema.org',
      '@type': 'SoftwareSourceCode',
      name: 'Analytik',
      description,
      version,
      license: 'https://spdx.org/licenses/MIT',
      programmingLanguage: 'TypeScript',
      codeRepository: REPO_URL,
      url: DEMO_URL,
      sameAs: [NPM_URL, DOCS_URL],
      author: { '@type': 'Person', name: 'Jan Tursky', url: 'https://jantursky.com' },
    }
    return [{ tag: 'script', attrs: { type: 'application/ld+json' }, children: JSON.stringify(data), injectTo: 'head' }]
  },
})
