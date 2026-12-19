import { afterEach, describe, expect, it, vi } from 'vitest'

import type { Fetcher } from '../src/dashboard/api'
import { Dashboard, type DashboardView } from '../src/dashboard/index'
import { fakeApi } from './dashboard-fixtures'
import { choose, waitFor } from './dashboard-helpers'
import { byText, click, render, settled } from './react-render'

const STATUS = { linked: false, property: '', properties: [] as string[] }
const ROW = { query: 'web analytics', page: 'https://example.com/', clicks: 12, impressions: 340, position: 2.345 }

/** The dashboard's fake server with a Google client configured, answering the Search Console routes. */
function configured(status = STATUS, failures = { report: 0 }) {
  const api = fakeApi()
  const calls: { method: string; path: string; body?: unknown }[] = []
  let current = status
  const fetcher: Fetcher = async (input, init = {}) => {
    const url = new URL(input, 'https://example.com')
    const method = init.method ?? 'GET'
    if (url.pathname.endsWith('/auth/me')) {
      return Response.json({ loggedIn: true, login: 'password', searchConsole: true })
    }
    if (!url.pathname.includes('/search-console')) return api.fetcher(input, init)
    calls.push({
      method,
      path: url.pathname,
      ...(init.body ? { body: JSON.parse(init.body as string) as unknown } : {}),
    })
    if (url.pathname.endsWith('/report')) {
      if (failures.report-- > 0) return Response.json({ error: 'Google answered 500' }, { status: 502 })
      return Response.json({ property: current.property, rows: current.property ? [ROW] : [] })
    }
    if (url.pathname.endsWith('/connect')) return Response.json({ url: 'https://accounts.google.test/consent' })
    if (method === 'DELETE') current = STATUS
    if (method === 'PUT')
      current = { ...current, property: (JSON.parse(init.body as string) as { property: string }).property }
    return Response.json(current)
  }
  return { fetcher, calls }
}

async function open(fetcher: Fetcher, view: DashboardView) {
  const result = await render(<Dashboard api="/api" fetcher={fetcher} siteId="site_1" view={view} />)
  await settled()
  return result
}

const LINKED = {
  linked: true,
  property: 'sc-domain:example.com',
  properties: ['https://other.test/', 'sc-domain:example.com'],
}

async function section(container: Element): Promise<void> {
  const tab = () => byText(container, 'Search Console', '.analytik-settings-nav button')
  await waitFor(() => container.querySelector('.analytik-settings-nav')?.textContent.includes('Search Console'))
  await click(tab())
  await settled()
}

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('Search Console', () => {
  it('is nowhere without a Google client', async () => {
    const api = fakeApi()
    const settings = await open(api.fetcher, 'settings')
    expect(settings.container.textContent).not.toContain('Search Console')
    await settings.unmount()
    const sources = await open(api.fetcher, 'sources')
    expect(sources.container.textContent).not.toContain('Search keywords')
  })

  it('shows the queries of a linked site, and loads again after a failure', async () => {
    const api = configured(LINKED, { report: 1 })
    const { container } = await open(api.fetcher, 'sources')
    await waitFor(() => container.textContent.includes('Google answered 500'))
    await click(byText(container, 'Retry', 'button'))
    await waitFor(() => container.textContent.includes('web analytics'))
    const cells = [...container.querySelectorAll('.analytik-table tbody td')].map((td) => td.textContent)
    expect(cells).toEqual(['web analytics', '/', '12', '340', '2.3'])
    expect(container.querySelector('.analytik-table a')?.getAttribute('href')).toBe('https://example.com/')
  })

  it('shows no report for a site that is not linked', async () => {
    const api = configured()
    const { container } = await open(api.fetcher, 'sources')
    await waitFor(() => api.calls.length > 0)
    await settled()
    expect(container.textContent).not.toContain('Search keywords')
  })

  it('sends the owner to Google', async () => {
    const api = configured()
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => undefined)
    const { container } = await open(api.fetcher, 'settings')
    await section(container)
    await waitFor(() => container.textContent.includes('Connect Google'))
    await click(byText(container, 'Connect Google', 'button'))
    await waitFor(() => assign.mock.calls.length > 0)
    expect(assign).toHaveBeenCalledWith('https://accounts.google.test/consent')
  })

  it('chooses a property and disconnects', async () => {
    const api = configured(LINKED)
    const { container } = await open(api.fetcher, 'settings')
    await section(container)
    await waitFor(() => container.querySelector('[role="combobox"]'))
    await choose(container.querySelector('.analytik-form [role="combobox"]'), 'https://other.test/')
    await waitFor(() => api.calls.some((call) => call.method === 'PUT'))
    expect(api.calls.find((call) => call.method === 'PUT')?.body).toEqual({ property: 'https://other.test/' })
    await click(byText(container, 'Disconnect', 'button'))
    await click(byText(document.body, 'Disconnect', '[role="dialog"] button'))
    await waitFor(() => container.textContent.includes('Connect Google'))
  })
})
