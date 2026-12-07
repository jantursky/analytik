import { afterEach, describe, expect, it, vi } from 'vitest'

import { Dashboard } from '../src/dashboard/index'
import { fakeApi } from './dashboard-fixtures'
import { waitFor } from './dashboard-helpers'
import { render, settled } from './react-render'

const base = { sessions: 5, pageviews: 8, revenue: 0, orders: 0, conversionRate: 0 }

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('time on page and scroll depth in the pages list', () => {
  it('writes the average time and the scroll depth beside a page that has them, and nothing for one that has not', async () => {
    const api = fakeApi({
      'GET /sites/:id/breakdown': ({ params }) =>
        params.dimension === 'page'
          ? [
              { key: '/guide', visitors: 40, ...base, avgTimeOnPage: 95, avgScrollDepth: 62 },
              { key: '/pricing', visitors: 30, ...base, avgTimeOnPage: 20 },
              { key: '/', visitors: 20, ...base },
            ]
          : [],
    })
    api.state.preferences = { layout: [{ id: 'pages' }] }
    const { container } = await render(<Dashboard api="/api" fetcher={api.fetcher} siteId="site_1" />)
    await settled()
    await waitFor(() => container.querySelector('.analytik-bar-detail'))
    const details = [...container.querySelectorAll('.analytik-bar')].map(
      (bar) => bar.querySelector('.analytik-bar-detail')?.textContent ?? null,
    )
    expect(details).toEqual(['1m 35s on page · 62% scrolled', '20s on page', null])
  })
})
