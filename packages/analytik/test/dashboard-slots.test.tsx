import { afterEach, describe, expect, it, vi } from 'vitest'

import { Dashboard } from '../src/dashboard/index'
import { setLanguage } from '../src/dashboard/i18n'
import { fakeApi } from './dashboard-fixtures'
import { waitFor } from './dashboard-helpers'
import { byText, click, render, settled } from './react-render'

afterEach(() => {
  localStorage.clear()
  setLanguage('en', {})
  history.replaceState(null, '', '/')
})

describe('dashboard slots', () => {
  it('shows header and footer around the view and tells them the open view', async () => {
    const api = fakeApi()
    const { container } = await render(
      <Dashboard
        api="/api"
        fetcher={api.fetcher}
        credits={false}
        header={({ view }) => <p className="mine-header">header {view}</p>}
        footer={({ site }) => <p className="mine-footer">footer {site?.name}</p>}
      />,
    )
    await settled()
    await waitFor(() => container.querySelector('.mine-header'))
    expect(container.querySelector('.mine-header')?.textContent).toBe('header overview')
    expect(container.querySelector('.mine-footer')?.textContent).toMatch(/^footer \S/)
    const root = container.querySelector('.analytik')
    const order = Array.from(root?.children ?? []).map((child) => child.className)
    expect(order.findIndex((c) => c.includes('mine-header'))).toBeLessThan(
      order.findIndex((c) => c.includes('analytik-main')),
    )
    expect(order.findIndex((c) => c.includes('mine-footer'))).toBeGreaterThan(
      order.findIndex((c) => c.includes('analytik-main')),
    )
  })

  it('adds extra views to the navigation and renders the one that is opened', async () => {
    const api = fakeApi()
    const render_ = vi.fn(({ site, filters }: { site: { name: string }; filters: object }) => (
      <p className="mine-view">
        {site.name} {JSON.stringify(filters)}
      </p>
    ))
    const { container } = await render(
      <Dashboard
        api="/api"
        fetcher={api.fetcher}
        extraViews={[{ id: 'billing', label: 'Billing', render: render_ }]}
      />,
    )
    await settled()
    const items = await waitFor(() => {
      const found = Array.from(container.querySelectorAll('.analytik-nav-item'))
      return found.length ? found : null
    })
    expect(items.at(-1)?.textContent).toBe('Billing')
    expect(render_).not.toHaveBeenCalled()
    await click(byText(container, 'Billing', '.analytik-nav-item'))
    await waitFor(() => container.querySelector('.mine-view'))
    expect(container.querySelector('.mine-view')?.textContent).toMatch(/\{\}$/)
    expect(byText(container, 'Billing', '.analytik-nav-item')?.getAttribute('aria-current')).toBe('page')
    expect(byText(container, 'Overview', '.analytik-nav-item')?.getAttribute('aria-current')).toBeNull()
    // A built-in view takes its place again.
    await click(byText(container, 'Pages', '.analytik-nav-item'))
    await settled()
    expect(container.querySelector('.mine-view')).toBeNull()
  })

  it('renders as before without slots', async () => {
    const api = fakeApi()
    const { container } = await render(<Dashboard api="/api" fetcher={api.fetcher} />)
    await settled()
    await waitFor(() => container.querySelector('.analytik-nav-item'))
    expect(container.querySelectorAll('.analytik-nav-item').length).toBeGreaterThan(5)
    expect(byText(container, 'Billing', '.analytik-nav-item')).toBeFalsy()
  })
})
