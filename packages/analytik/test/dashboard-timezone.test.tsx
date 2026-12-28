import { afterEach, describe, expect, it, vi } from 'vitest'

import { Dashboard } from '../src/dashboard/index'
import { fakeApi, otherSite, site } from './dashboard-fixtures'
import { choose, selectTrigger, waitFor } from './dashboard-helpers'
import { click, render, settled } from './react-render'

const zoned = (first: string, second = 'America/New_York') => {
  const api = fakeApi()
  api.state.sites = [
    { ...site, timezone: first },
    { ...otherSite, timezone: second },
  ]
  return api
}

async function open(api: ReturnType<typeof fakeApi>) {
  const result = await render(<Dashboard api="/api" fetcher={api.fetcher} urlState />)
  await waitFor(() => result.container.querySelector('.analytik-overview'), { timeout: 10_000 })
  await settled()
  return result
}

/** The last overview asked for a range; the call from 1970 only looks whether the site has any data. */
const ranged = (api: ReturnType<typeof fakeApi>, id: string) =>
  api.find('GET', `/sites/${id}/overview`).filter((call) => !call.params.from?.startsWith('1970'))
const asked = (api: ReturnType<typeof fakeApi>, id: string) => ranged(api, id).at(-1)?.params

describe('dashboard dates and the site time zone', () => {
  afterEach(() => {
    vi.useRealTimers()
    localStorage.clear()
    history.replaceState(null, '', '/')
  })
  const now = () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.parse('2026-07-19T20:00:00Z'))
  }

  it("cuts a preset in the open site's zone, again for another site, and names the zone", async () => {
    now()
    history.replaceState(null, '', '/?range=today')
    const api = zoned('Asia/Tokyo')
    const { container } = await open(api)
    // It is already the 20th in Tokyo.
    expect(asked(api, site.id)?.from).toBe('2026-07-19T15:00:00.000Z')
    expect(ranged(api, site.id)).toHaveLength(1)

    await click(container.querySelector('.analytik-range-trigger'))
    await settled()
    expect(document.body.textContent).toContain('Time zone: Asia/Tokyo')
    await click(container.querySelector('.analytik-range-trigger'))

    await choose(selectTrigger(container, 'Site'), otherSite.name)
    await waitFor(() => asked(api, otherSite.id))
    expect(asked(api, otherSite.id)?.from).toBe('2026-07-19T04:00:00.000Z')
  })

  it("reads the dates of an address as the site's days", async () => {
    now()
    history.replaceState(null, '', '/?from=2026-07-01&to=2026-07-02')
    const api = zoned('Asia/Tokyo')
    const { container } = await open(api)
    expect(asked(api, site.id)).toMatchObject({ from: '2026-06-30T15:00:00.000Z', to: '2026-07-02T15:00:00.000Z' })
    expect(location.search).toContain('from=2026-07-01&to=2026-07-02')
    expect(container.querySelector('.analytik-range-trigger')?.textContent).toContain('2')
  })
})
