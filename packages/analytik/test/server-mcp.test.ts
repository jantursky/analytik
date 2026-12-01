import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { ApiKey } from '../src/shared/types'
import { PASSWORD, type TestServer, testServer } from './helpers/server'

let server: TestServer
let siteId = ''
let secret = ''

const RANGE = { from: '2026-03-16', to: '2026-03-17' }

beforeEach(async () => {
  server = await testServer()
  siteId = (await server.createSite()).site.id
  secret = await newKey({ scope: 'read' })
  for (let i = 0; i < 3; i++) {
    await server.event(
      { w: siteId, t: 'pageview', u: `https://example.com/page-${i}` },
      { 'user-agent': `Mozilla/5.0 Chrome/${100 + i}` },
    )
  }
})
afterEach(() => server.close())

async function newKey(json: Record<string, unknown> = {}): Promise<string> {
  const response = await server.admin('/api-keys', {
    method: 'POST',
    json: { label: 'Assistant', password: PASSWORD, ...json },
  })
  return ((await response.json()) as { secret: string; key: ApiKey }).secret
}

const rpc = (body: unknown, key: string | null = secret, path = '/v1/mcp') =>
  server.request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(key && { authorization: `Bearer ${key}` }) },
    body: JSON.stringify(body),
  })
const call = async (method: string, params?: unknown, key: string | null = secret) =>
  (await (await rpc({ jsonrpc: '2.0', id: 1, method, params }, key)).json()) as {
    result?: { content?: { text: string }[]; isError?: boolean; tools?: { name: string }[]; protocolVersion?: string }
    error?: { code: number }
  }
const tool = async (name: string, args: Record<string, unknown> = {}, key: string | null = secret) => {
  const { result } = await call('tools/call', { name, arguments: args }, key)
  const text = result?.content?.[0]?.text ?? 'null'
  // A tool error is a message; a result is JSON.
  const data: unknown = result?.isError ? text : JSON.parse(text)
  return { isError: result?.isError === true, data }
}

describe('MCP endpoint', () => {
  it('answers initialize and ping, and takes a notification without an answer', async () => {
    const init = await call('initialize', { protocolVersion: '2025-03-26' })
    expect(init.result).toMatchObject({ protocolVersion: '2025-03-26', serverInfo: { name: 'analytik' } })
    expect((await call('initialize', { protocolVersion: 'old' })).result?.protocolVersion).toBe('2025-06-18')
    expect((await call('ping')).result).toEqual({})
    const note = await rpc({ jsonrpc: '2.0', method: 'notifications/initialized' })
    expect(note.status).toBe(202)
  })

  it('lists read tools only', async () => {
    const names = (await call('tools/list')).result?.tools?.map((t) => t.name)
    expect(names).toEqual(['list_sites', 'get_summary', 'get_breakdown', 'get_goals', 'get_timeseries'])
  })

  it('returns the same figures as the stats API', async () => {
    const viaTool = await tool('get_summary', { site: siteId, ...RANGE, timezone: 'UTC' })
    const direct = (await (
      await server.admin(`/sites/${siteId}/overview?from=2026-03-16&to=2026-03-17&tz=UTC&compare=previous`)
    ).json()) as unknown
    expect(viaTool.isError).toBe(false)
    expect(viaTool.data).toEqual(direct)
    const sites = await tool('list_sites')
    expect((sites.data as { id: string }[]).map((s) => s.id)).toEqual([siteId])
  })

  it('applies filters and lists breakdown rows with a total and a cut flag', async () => {
    const pages = await tool('get_breakdown', { site: siteId, dimension: 'page', limit: 2, ...RANGE })
    expect(pages.data).toMatchObject({ total: 3, truncated: true })
    expect((pages.data as { rows: unknown[] }).rows).toHaveLength(2)
    const all = await tool('get_breakdown', { site: siteId, dimension: 'page', ...RANGE, filters: { page: '/page-1' } })
    expect(all.data).toMatchObject({ total: 1, truncated: false })
    expect((await tool('get_goals', { site: siteId, ...RANGE })).data).toMatchObject({ rows: [], total: 0 })
    expect(Array.isArray((await tool('get_timeseries', { site: siteId, ...RANGE, interval: 'hour' })).data)).toBe(true)
  })

  it('reports bad arguments as tool errors, and unknown tools and methods as protocol errors', async () => {
    expect(await tool('get_breakdown', { site: siteId })).toMatchObject({ isError: true })
    expect(await tool('get_timeseries', { site: siteId, interval: 'year' })).toMatchObject({ isError: true })
    expect(await tool('get_breakdown', { site: siteId, dimension: 'page', limit: 0 })).toMatchObject({ isError: true })
    expect(await tool('get_summary', { site: siteId, filters: 'x' })).toMatchObject({ isError: true })
    expect(await tool('get_summary', { site: siteId, filters: { country: 1 } })).toMatchObject({ isError: true })
    expect(await tool('get_summary', { site: siteId, filters: { contry: 'DE' } })).toMatchObject({ isError: true })
    expect(await tool('get_summary', { site: 7 })).toMatchObject({ isError: true })
    expect((await call('tools/call', { name: 'delete_site' })).error?.code).toBe(-32602)
    expect((await call('resources/list')).error?.code).toBe(-32601)
    expect(
      (await (await rpc([{ jsonrpc: '2.0', id: 1, method: 'ping' }])).json()) as { error: { code: number } },
    ).toMatchObject({ error: { code: -32700 } })
    const notRpc = await rpc({ id: 1, method: 'ping' })
    expect(notRpc.status).toBe(400)
    expect((await rpc('{nope')).status).toBe(400)
    expect((await rpc(null)).status).toBe(400)
  })

  it('needs an API key', async () => {
    expect((await rpc({ jsonrpc: '2.0', id: 1, method: 'ping' }, null)).status).toBe(401)
    expect(
      (await rpc({ jsonrpc: '2.0', id: 1, method: 'ping' }, 'anl_wrongwrongwrongwrongwrongwrongwrongwrongw')).status,
    ).toBe(401)
    const login = await server.admin('/v1/mcp', { method: 'POST', json: { jsonrpc: '2.0', id: 1, method: 'ping' } })
    expect(login.status).toBe(401)
  })

  it('shows nothing of a site the key cannot use', async () => {
    const other = (await server.createSite({ domain: 'other.example.org' })).site.id
    const limited = await newKey({ scope: 'read', siteIds: [siteId] })
    expect(await tool('get_summary', { site: other, ...RANGE }, limited)).toMatchObject({
      isError: true,
      data: 'this key cannot use this site',
    })
    expect((await tool('list_sites', {}, limited)).data).toHaveLength(1)
  })

  it('refuses an address outside the key’s allow list', async () => {
    const listed = await newKey({ scope: 'read', ipAllowlist: ['198.51.100.0/24'] })
    expect((await rpc({ jsonrpc: '2.0', id: 1, method: 'ping' }, listed)).status).toBe(403)
  })
})
