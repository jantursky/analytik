import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { type CliIo, runCli } from '../src/cli/run'
import type { MenubarIo } from '../src/create/menubar'

const temp = (name: string) => join(mkdtempSync(join(tmpdir(), 'analytik-cli-run-')), name)

interface Setup {
  env?: Record<string, string>
  stdin?: string[]
  run?: CliIo['create']['run']
  menubar?: Partial<MenubarIo>
}

/** Runs one command line in this process, with the project tools and GitHub replaced by fakes. */
async function run(args: string[], setup: Setup = {}) {
  let stdout = ''
  let stderr = ''
  const calls: string[] = []
  const unused = () => {
    throw new Error('not used here')
  }
  const code = await runCli(args, {
    out: (line) => void (stdout += `${line}\n`),
    err: (line) => void (stderr += `${line}\n`),
    write: (text) => void (stdout += text),
    env: setup.env ?? {},
    stdin: Readable.from(setup.stdin ?? []),
    create: {
      run:
        setup.run ??
        ((command, runArgs) => {
          calls.push([command, ...runArgs].join(' '))
          if (runArgs.includes('deploy')) return { status: 0, output: 'Deployed https://shop.jan.workers.dev' }
          if (runArgs.includes('create'))
            return { status: 0, output: '"database_id": "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"' }
          return { status: 0, output: 'You are logged in' }
        }),
      log: () => undefined,
      random: (bytes) => 'a'.repeat(bytes * 2),
    },
    menubar: {
      platform: 'darwin',
      releases: unused,
      download: unused,
      unzip: unused,
      install: unused,
      open: unused,
      log: (message) => void (stdout += `${message}\n`),
      ...setup.menubar,
    },
  })
  return { code, stdout, stderr, calls }
}

afterEach(() => vi.unstubAllGlobals())

describe('create', () => {
  it('writes a Cloudflare project, deploys it and names the address', async () => {
    const dir = temp('shop')
    const result = await run(['create', dir, '--name', 'shop'])
    expect(result.code).toBe(0)
    expect(result.stdout).toContain('Open https://shop.jan.workers.dev')
    expect(result.stdout).toContain('Sign in with the password: ')
    expect(readFileSync(join(dir, 'wrangler.jsonc'), 'utf8')).toContain('"name": "shop"')
  })

  it('says to open the printed address when the deploy printed none', async () => {
    const result = await run(['create', temp('quiet')], {
      run: (_command, args) => ({
        status: 0,
        output: args.includes('create') ? '"database_id": "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"' : 'ok',
      }),
    })
    expect(result.stdout).toContain('Open the Worker address printed above')
  })

  it('skips the deploy and tells what to run next, for each target', async () => {
    const cloudflare = await run(['create', temp('cf'), '--no-deploy', '--password', 'pw'])
    expect(cloudflare.calls).toEqual([])
    expect(cloudflare.stdout).toContain('npx wrangler d1 create')
    expect(cloudflare.stdout).toContain('Sign in with the password: pw')
    expect(cloudflare.stdout).toContain('.dev.vars')

    const vercel = await run(['create', temp('vercel'), '--target', 'vercel'])
    expect(vercel.stdout).toContain('npx vercel')
    expect(vercel.stdout).toContain('.env')

    const docker = await run(['create', temp('docker'), '--target', 'docker'])
    expect(docker.stdout).toContain('docker compose up -d --build')
  })

  it('refuses an unknown target and reports a failed step', async () => {
    const target = await run(['create', temp('x'), '--target', 'heroku'])
    expect(target.code).toBe(2)
    expect(target.stderr).toContain('--target must be one of')
    const failed = await run(['create', temp('broken')], { run: () => ({ status: 1, output: 'boom' }) })
    expect(failed.code).toBe(1)
    expect(failed.stderr).toContain('analytik:')
  })
})

describe('upgrade', () => {
  /** Writes the version a package manager would install. */
  const installer =
    (version: string): CliIo['create']['run'] =>
    (_command, args, { cwd }) => {
      if (args.includes('analytik@latest')) {
        mkdirSync(join(cwd, 'node_modules/analytik'), { recursive: true })
        writeFileSync(join(cwd, 'node_modules/analytik/package.json'), JSON.stringify({ version }))
      }
      return { status: 0, output: '' }
    }

  it('updates a project and says when there was nothing to update', async () => {
    const dir = temp('stats')
    await run(['create', dir, '--no-deploy'])
    const updated = await run(['upgrade', dir, '--no-deploy'], { run: installer('9.9.9') })
    expect(updated.code).toBe(0)
    expect(updated.stdout).toContain('Done: 9.9.9. The schema updates on the first request.')
    const again = await run(['upgrade', dir, '--no-deploy'], { run: installer('9.9.9') })
    expect(again.stdout).toContain('Nothing to update.')
  })
})

describe('mcp', () => {
  const ask = '{"jsonrpc":"2.0","id":1,"method":"ping"}'

  it('relays standard input to the endpoint with the key from --key or from the environment', async () => {
    const fetcher = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} }))))
    vi.stubGlobal('fetch', fetcher)
    const viaFlag = await run(['mcp', '--url', 'https://x.test/api', '--key', 'k1'], { stdin: [`${ask}\n`] })
    expect(viaFlag.code).toBe(0)
    expect(viaFlag.stdout).toBe('{"jsonrpc":"2.0","id":1,"result":{}}\n')
    const viaEnv = await run(['mcp', '--url', 'https://x.test/api'], {
      env: { ANALYTIK_API_KEY: 'k2' },
      stdin: [`${ask}\n`],
    })
    expect(viaEnv.code).toBe(0)
    const keys = (fetcher.mock.calls as unknown as [string, RequestInit][]).map(
      ([, init]) => (init.headers as Record<string, string>).authorization,
    )
    expect(keys).toEqual(['Bearer k1', 'Bearer k2'])
  })

  it('asks for the address and the key', async () => {
    expect((await run(['mcp', '--key', 'k'])).stderr).toContain('Missing --url')
    const noKey = await run(['mcp', '--url', 'https://x.test/api'])
    expect(noKey.code).toBe(2)
    expect(noKey.stderr).toContain('Missing --key (or set ANALYTIK_API_KEY)')
  })
})

describe('menubar', () => {
  it('installs the app into the chosen folder, and skips opening it on request', async () => {
    const seen: string[] = []
    const result = await run(['menubar', '--dir', '/tmp/apps', '--no-open'], {
      menubar: {
        releases: () =>
          Promise.resolve([
            {
              tag_name: 'menubar-v0.1.0',
              assets: [{ name: 'App.zip', browser_download_url: 'https://example.test/App.zip' }],
            },
          ]),
        download: () => Promise.resolve('/tmp/app.zip'),
        unzip: () => '/tmp/unpacked',
        install: (_unpacked, dir) => (seen.push(`install ${dir}`), `${dir}/Analytik Menu Bar.app`),
        open: (app) => void seen.push(`open ${app}`),
      },
    })
    expect(result.code).toBe(0)
    expect(seen).toEqual(['install /tmp/apps'])
  })

  it('reports a system it cannot install on', async () => {
    const result = await run(['menubar'], { menubar: { platform: 'linux' } })
    expect(result.code).toBe(1)
    expect(result.stderr).toContain('macOS 14')
  })
})
