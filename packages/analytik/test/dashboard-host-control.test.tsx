import { act, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { Dashboard, type DashboardView } from '../src/dashboard/index'
import { fakeApi, otherSite, site } from './dashboard-fixtures'
import { selectTrigger, waitFor } from './dashboard-helpers'
import { byText, click, render, settled } from './react-render'

afterEach(() => {
  history.replaceState(null, '', '/')
  localStorage.clear()
})

const siteName = (container: Element) => selectTrigger(container, 'Site')?.textContent
const title = (container: Element) => container.querySelector('.analytik-toolbar h1')?.textContent
const nav = (container: Element, name: string) => byText(container, name, '.analytik-nav-item')

/** A host with its own switcher. `store` passes back what the dashboard reports, as an app keeping it in state would. */
async function host({ store = false } = {}) {
  const api = fakeApi()
  const onSiteChange = vi.fn<(id: string) => void>()
  const onViewChange = vi.fn<(view: DashboardView) => void>()
  let set: (next: { siteId?: string; view?: DashboardView }) => void = () => undefined
  function Host() {
    const [props, setProps] = useState<{ siteId?: string; view?: DashboardView }>({ siteId: site.id })
    set = (next) => setProps((current) => ({ ...current, ...next }))
    return (
      <Dashboard
        api="/api"
        fetcher={api.fetcher}
        {...props}
        onSiteChange={(siteId) => {
          onSiteChange(siteId)
          if (store) set({ siteId })
        }}
        onViewChange={(view) => {
          onViewChange(view)
          if (store) set({ view })
        }}
      />
    )
  }
  const result = await render(<Host />)
  await waitFor(() => result.container.querySelector('.analytik-overview'), { timeout: 10_000 })
  await settled()
  const change = async (next: Parameters<typeof set>[0]) => {
    await act(() => {
      set(next)
      return Promise.resolve()
    })
    await settled()
  }
  return { ...result, change, onSiteChange, onViewChange }
}

describe('a host driving the dashboard', () => {
  it('follows another site and view without a remount, and reports neither', async () => {
    const { container, change, onSiteChange, onViewChange } = await host()
    const root = container.querySelector('.analytik')
    await change({ siteId: otherSite.id })
    await waitFor(() => siteName(container)?.includes(otherSite.name))
    await change({ view: 'pages' })
    await waitFor(() => title(container) === 'Pages')
    expect(container.querySelector('.analytik')).toBe(root)
    expect(onSiteChange).not.toHaveBeenCalled()
    expect(onViewChange).not.toHaveBeenCalled()
  })

  it.each([false, true])('reports a view opened inside once (the host stores it: %s)', async (store) => {
    const { container, onViewChange } = await host({ store })
    await click(nav(container, 'Pages'))
    await settled()
    expect(onViewChange.mock.calls).toEqual([['pages']])
  })

  it('leaves the choice made inside alone while the host passes the same value', async () => {
    const { container, change } = await host()
    await click(nav(container, 'Pages'))
    await change({ siteId: site.id })
    expect(title(container)).toBe('Pages')
  })

  it('does not report a site the host named that the dashboard does not have', async () => {
    const { change, onSiteChange } = await host()
    await change({ siteId: 'nope' })
    expect(onSiteChange).not.toHaveBeenCalled()
  })
})
