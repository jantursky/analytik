import { afterEach, describe, expect, it } from 'vitest'

import { Dashboard } from '../src/dashboard/index'
import { fakeApi } from './dashboard-fixtures'
import { waitFor } from './dashboard-helpers'
import { byText, click, fill, render, settled } from './react-render'

async function open() {
  // A search for "zzz" matches nothing.
  const found = fakeApi()
  const list = (await (await found.fetcher('/api/sites/site_1/sessions')).json()) as object
  const api = fakeApi({
    'GET /sites/:id/sessions': ({ params }) => (params.search === 'zzz' ? { items: [], total: 0 } : list),
  })
  const result = await render(<Dashboard api="/api" fetcher={api.fetcher} view="sessions" />)
  await waitFor(() => result.container.querySelector('tbody td'), { timeout: 10_000 })
  await settled()
  return { ...result, api }
}

const status = (container: Element) => container.querySelector('.analytik-table-status')
const search = (container: Element) => container.querySelector<HTMLInputElement>('input[type="search"]')

describe('table announcements and focus', () => {
  afterEach(() => {
    localStorage.clear()
  })

  it('says nothing on the first load, then which rows are shown after sorting', async () => {
    const { container } = await open()
    expect(status(container)?.getAttribute('role')).toBe('status')
    expect(status(container)?.textContent).toBe('')
    await click(container.querySelector('.analytik-sort'))
    await waitFor(() => /^1–\d+ of \d+$/.test(status(container)?.textContent ?? '') || null)
  })

  it('announces that a search matches nothing', async () => {
    const { container } = await open()
    await fill(search(container), 'zzz')
    await waitFor(() => status(container)?.textContent === 'Nothing matches these filters' || null)
  })

  it('moves focus to the search field when the only filter chip, or all filters, are removed', async () => {
    const { container } = await open()
    await click(container.querySelector('tbody .analytik-cell-actions button[aria-label="Show only this visitor"]'))
    const remove = await waitFor(() => container.querySelector('.analytik-filter-chip .analytik-chip-remove'))
    await click(remove)
    await settled()
    expect(document.activeElement).toBe(search(container))

    await click(container.querySelector('tbody .analytik-cell-actions button[aria-label="Show only this visitor"]'))
    await click(await waitFor(() => byText(container, 'Clear', 'button')))
    await settled()
    expect(document.activeElement).toBe(search(container))
  })
})
