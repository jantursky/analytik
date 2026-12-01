import { afterEach, describe, expect, it, vi } from 'vitest'

import { Dashboard } from '../src/dashboard/index'
import { fakeApi } from './dashboard-fixtures'
import { waitFor } from './dashboard-helpers'
import { click, render, settled } from './react-render'

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('opening a table row', () => {
  it('ignores a click that ends a text selection and opens on a plain click', async () => {
    const api = fakeApi()
    const { container } = await render(<Dashboard api="/api" fetcher={api.fetcher} siteId="site_1" view="sessions" />)
    await settled()
    const row = await waitFor(() => container.querySelector('tbody tr[data-open]'))
    const selection = vi.spyOn(window, 'getSelection').mockReturnValue({ isCollapsed: false } as Selection)
    await click(row)
    await settled()
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    selection.mockReturnValue({ isCollapsed: true } as Selection)
    await click(row)
    await waitFor(() => document.querySelector('[role="dialog"] .analytik-timeline'))
  })
})
