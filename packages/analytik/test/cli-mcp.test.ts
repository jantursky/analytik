import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { mcpUrl, runMcpStdio } from '../src/mcp-stdio'

const packageDir = fileURLToPath(new URL('..', import.meta.url))

async function* lines(...items: string[]) {
  await Promise.resolve()
  for (const item of items) yield item
}

describe('mcpUrl', () => {
  it('adds /v1/mcp to the API address once', () => {
    expect(mcpUrl('https://stats.example.com/api/')).toBe('https://stats.example.com/api/v1/mcp')
    expect(mcpUrl('https://stats.example.com/api/v1/mcp')).toBe('https://stats.example.com/api/v1/mcp')
  })
})

describe('runMcpStdio', () => {
  it('sends each line with the key and writes each answer as one line', async () => {
    const seen: { url: string; auth: string; body: string }[] = []
    const fetcher = ((url: string, init: RequestInit) => {
      seen.push({ url, auth: (init.headers as Record<string, string>).authorization ?? '', body: init.body as string })
      const message = JSON.parse(init.body as string) as { id?: number }
      return Promise.resolve(
        message.id === undefined
          ? new Response(null, { status: 202 })
          : new Response(JSON.stringify({ jsonrpc: '2.0', id: message.id, result: {} })),
      )
    }) as unknown as typeof fetch
    const out: string[] = []
    await runMcpStdio({
      url: 'https://x.test/api',
      key: 'anl_secret',
      input: lines(
        '',
        '{"jsonrpc":"2.0","id":1,"method":"ping"}',
        '{"jsonrpc":"2.0","method":"notifications/initialized"}',
      ),
      write: (line) => out.push(line),
      fetcher,
    })
    expect(seen.map((s) => [s.url, s.auth])).toEqual([
      ['https://x.test/api/v1/mcp', 'Bearer anl_secret'],
      ['https://x.test/api/v1/mcp', 'Bearer anl_secret'],
    ])
    expect(out).toEqual(['{"jsonrpc":"2.0","id":1,"result":{}}'])
  })

  it('wraps an HTTP error body and a network failure in a JSON-RPC error with the request id', async () => {
    let call = 0
    const fetcher = (() =>
      ++call === 1
        ? Promise.resolve(
            new Response(JSON.stringify({ error: 'invalid API key', code: 'unauthorized' }), { status: 401 }),
          )
        : Promise.reject(new Error('offline'))) as unknown as typeof fetch
    const out: string[] = []
    await runMcpStdio({
      url: 'https://x.test/api',
      key: 'k',
      input: lines('{"jsonrpc":"2.0","id":7,"method":"ping"}', 'not json'),
      write: (line) => out.push(line),
      fetcher,
    })
    expect(out.map((l) => JSON.parse(l) as unknown)).toEqual([
      { jsonrpc: '2.0', id: 7, error: { code: -32000, message: 'invalid API key' } },
      { jsonrpc: '2.0', id: null, error: { code: -32000, message: 'offline' } },
    ])
  })
})

describe('analytik mcp', () => {
  it('needs a URL and a key', async () => {
    const run = (...args: string[]) =>
      new Promise<{ code: number; stderr: string }>((resolve) => {
        execFile(
          'bun',
          ['src/cli.ts', 'mcp', ...args],
          { cwd: packageDir, env: { ...process.env, ANALYTIK_API_KEY: '' } },
          (error, _out, stderr) => resolve({ code: error ? Number(error.code ?? 1) : 0, stderr }),
        )
      })
    expect(await run()).toMatchObject({ code: 2, stderr: expect.stringContaining('Missing --url') as string })
    expect(await run('--url', 'https://x.test/api')).toMatchObject({
      code: 2,
      stderr: expect.stringContaining('Missing --key') as string,
    })
  })
})
