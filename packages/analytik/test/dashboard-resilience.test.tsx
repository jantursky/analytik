import { readFileSync } from 'node:fs'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { Dashboard, type DashboardView } from '../src/dashboard/index'
import { dateKey } from '../src/dashboard/format'
import { Status } from '../src/dashboard/ui'
import { columnChoice, hiddenByDefault, arrangeColumns } from '../src/dashboard/views/columns'
import { fakeApi, realtime, site, timeseries } from './dashboard-fixtures'
import { switchFor, waitFor } from './dashboard-helpers'
import { actAsync, byText, click, key, render, settled } from './react-render'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  localStorage.clear()
})

async function open(api = fakeApi(), view?: DashboardView) {
  const result = await render(<Dashboard api="/api" fetcher={api.fetcher} view={view} />)
  await waitFor(() => result.container.querySelector('.analytik-nav-item, h1, [role="alert"]'), { timeout: 10_000 })
  await settled()
  return { ...result, api }
}

const setOnline = (online: boolean) => {
  vi.stubGlobal(
    'navigator',
    new Proxy(navigator, { get: (t, p): unknown => (p === 'onLine' ? online : Reflect.get(t, p)) }),
  )
  return actAsync(() => dispatchEvent(new Event(online ? 'online' : 'offline')))
}

const realtimeCalls = (api: ReturnType<typeof fakeApi>) => api.find('GET', '/sites/site_1/realtime').length

describe('realtime', () => {
  it('freezes on Pause, and loads again on Resume', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
    let online = 3
    const api = fakeApi({ 'GET /sites/:id/realtime': () => ({ ...realtime, online }) })
    const { container } = await open(api, 'realtime')
    const pause = () => container.querySelector('[aria-label="Pause updates"]')
    await click(pause())
    expect(pause()?.getAttribute('aria-pressed')).toBe('true')
    online = 9
    await actAsync(() => vi.advanceTimersByTime(120_000))
    await settled()
    expect(realtimeCalls(api)).toBe(1)
    expect(container.querySelector('.analytik-live-count')?.textContent).toMatch(/^3 /)
    await click(pause())
    await waitFor(() => container.querySelector('.analytik-live-count')?.textContent.startsWith('9 '))
  })

  it('announces how many events arrived instead of marking the feed live', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
    let recent = realtime.recent
    const api = fakeApi({ 'GET /sites/:id/realtime': () => ({ ...realtime, recent }) })
    const { container } = await open(api, 'realtime')
    expect(container.querySelector('.analytik-timeline')?.hasAttribute('aria-live')).toBe(false)
    const ts = Date.now() + 1000
    recent = [...Array.from({ length: 10 }, (_, i) => ({ ...realtime.recent[0]!, ts: ts + i })), ...recent]
    await actAsync(() => vi.advanceTimersByTime(10_000))
    await waitFor(() => byText(container, '10 new events', '[role="status"]'))
  })

  it('closes the place card with Escape even when the card has no focus', async () => {
    const { container } = await open(fakeApi(), 'realtime')
    await click(container.querySelector('.analytik-map-marker'))
    await waitFor(() => container.querySelector('.analytik-place-card'))
    await key(document.body, 'Escape')
    await waitFor(() => !container.querySelector('.analytik-place-card'))
  })

  it('keeps its data offline, says so, and refreshes when the connection returns', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
    const { container, api } = await open(fakeApi(), 'realtime')
    const updated = () => container.querySelector('.analytik-updated')?.textContent
    expect(updated()).toMatch(/^Last updated /)
    await setOnline(false)
    expect(updated()).toMatch(/^Offline\. Last updated /)
    await actAsync(() => vi.advanceTimersByTime(120_000))
    expect(realtimeCalls(api)).toBe(1)
    expect(container.querySelector('.analytik-live-count')).not.toBeNull()
    await setOnline(true)
    await waitFor(() => realtimeCalls(api) === 2)
  })

  it('shows the sign-in screen when a refresh answers 401', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
    let signedIn = true
    const api = fakeApi({
      'GET /sites/:id/realtime': () => (signedIn ? realtime : Response.json({ error: 'no' }, { status: 401 })),
    })
    const { container } = await open(api, 'realtime')
    signedIn = false
    await actAsync(() => vi.advanceTimersByTime(10_000))
    await waitFor(() => container.querySelector('input[type="password"]'))
  })
})

describe('live refresh', () => {
  it('stops while offline and shows when it last refreshed', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const { container, api } = await open()
    await click(switchFor(container, 'Live'))
    const calls = () => api.find('GET', '/sites/site_1/overview').length
    expect(container.querySelector('.analytik-toolbar .analytik-updated')).not.toBeNull()
    await setOnline(false)
    const before = calls()
    await actAsync(() => vi.advanceTimersByTime(180_000))
    await settled()
    expect(calls()).toBe(before)
    await setOnline(true)
    await waitFor(() => calls() > before)
  })
})

describe('skeletons', () => {
  it('keeps a status message and draws blocks in the asked shape', async () => {
    const { container } = await render(<Status loading skeleton="table" />)
    const status = container.querySelector('[role="status"]')
    expect(status?.textContent).toBe('Loading…')
    expect(status?.getAttribute('data-shape')).toBe('table')
    expect(container.querySelectorAll('.analytik-skeleton-block[aria-hidden="true"]')).toHaveLength(8)
  })

  it('draws as many blocks as asked, such as one per row of a page', async () => {
    const { container } = await render(<Status loading skeleton="table" blocks={25} />)
    expect(container.querySelectorAll('.analytik-skeleton-block')).toHaveLength(25)
  })
})

describe('chart zoom', () => {
  const shiftRight = (element: Element) =>
    actAsync(() =>
      element.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true })),
    )
  const selection = (container: Element) => container.querySelector('.analytik-zoom [aria-live]')?.textContent

  it('picks a range with Shift and arrows, applies it with Enter, and can be reset', async () => {
    // Buckets inside the default seven days, one day apart.
    const day = (back: number) => new Date().setUTCHours(0, 0, 0, 0) - back * 86_400_000
    const points = timeseries.map((point, i) => ({ ...point, ts: day(5 - i) }))
    const { container, api } = await open(fakeApi({ 'GET /sites/:id/timeseries': () => points }))
    const zoom = await waitFor(() => container.querySelector('.analytik-overview .analytik-zoom'))
    await shiftRight(zoom)
    await shiftRight(zoom)
    expect(selection(container)).toMatch(/^Selected .+ to .+\. Press Enter to zoom\.$/)
    await key(zoom, 'Enter')
    await settled()
    // The three picked buckets end where the fourth begins.
    const last = api.find('GET', '/sites/site_1/timeseries').at(-1)?.params
    const dates = [Date.parse(last?.from ?? ''), Date.parse(last?.to ?? '') - 1].map((ts) => dateKey(ts, site.timezone))
    expect(dates).toEqual([dateKey(points[0]!.ts, site.timezone), dateKey(points[2]!.ts, site.timezone)])
    const reset = byText(container, 'Reset zoom', 'button')
    expect(reset).toBeDefined()
    await click(reset)
    await waitFor(() => !byText(container, 'Reset zoom', 'button'))
  })

  it('drops the selection with Escape and ignores Enter without one', async () => {
    const { container, api } = await open()
    const zoom = await waitFor(() => container.querySelector('.analytik-overview .analytik-zoom'))
    const before = api.find('GET', '/sites/site_1/timeseries').length
    await key(zoom, 'Enter')
    await shiftRight(zoom)
    await key(zoom, 'Escape')
    await key(zoom, 'Enter')
    await settled()
    expect(selection(container)).toBe('')
    expect(api.find('GET', '/sites/site_1/timeseries')).toHaveLength(before)
  })
})

describe('phone columns', () => {
  const columns = [
    { key: 'a', label: 'A', render: () => null },
    { key: 'b', label: 'B', render: () => null, phone: false },
  ]

  it('leaves columns out by default, and stores nothing until the choice differs', () => {
    const defaults = hiddenByDefault(columns)
    const start = arrangeColumns(columns, defaults)
    expect(start.map((item) => item.shown)).toEqual([true, false])
    expect(columnChoice(start, columns, defaults.hidden)).toBeUndefined()
    const all = start.map((item) => ({ ...item, shown: true }))
    expect(columnChoice(all, columns, defaults.hidden)).toEqual({ order: ['a', 'b'], hidden: [] })
  })

  it('shows a short table on a phone and keeps the choice apart from the desktop one', async () => {
    const real: typeof window.matchMedia = window.matchMedia.bind(window)
    vi.spyOn(window, 'matchMedia').mockImplementation((query) =>
      query === '(max-width: 640px)'
        ? ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined } as never)
        : real(query),
    )
    const { container } = await open(fakeApi(), 'sessions')
    const heads = () => [...container.querySelectorAll('.analytik-table th')].map((th) => th.textContent)
    await waitFor(() => heads().length)
    expect(heads()).toEqual(['Visitor', 'Started', 'Source', 'Pages', 'Open'])
    expect(container.querySelector('.analytik-table th[aria-sort], .analytik-table th button')).not.toBeNull()
    vi.restoreAllMocks()
  })
})

describe('stylesheet', () => {
  const css = readFileSync('src/dashboard/styles.css', 'utf8')

  it('has no text below 12px', () => {
    // The data URLs that draw chart patterns are pictures, not text.
    const text = css.replace(/url\("data:[^"]*"\)/g, '')
    const sizes = [...text.matchAll(/font-size:\s*([\d.]+)(px|rem)/g)].map(([, n, unit]) =>
      unit === 'rem' ? Number(n) * 16 : Number(n),
    )
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(12)
  })
})
