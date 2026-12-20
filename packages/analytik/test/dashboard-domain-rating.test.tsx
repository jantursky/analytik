import { afterEach, describe, expect, it, vi } from 'vitest'

import { Dashboard } from '../src/dashboard/index'
import { fakeApi } from './dashboard-fixtures'
import { waitFor } from './dashboard-helpers'
import { byText, click, render, settled } from './react-render'

async function open(api = fakeApi()) {
  const view = await render(<Dashboard api="/api" fetcher={api.fetcher} siteId="site_1" view="settings" />)
  await settled()
  return { ...view, api }
}

const card = (container: Element) => byText(container, 'Domain rating', '*')!.closest<HTMLElement>('.analytik-card')!

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('Domain rating in the site settings', () => {
  it('shows the rating and asks Ahrefs again on Check again', async () => {
    const { container, api } = await open()
    await waitFor(() => byText(card(container), 'Check again', 'button') ?? null)
    expect(api.find('GET', '/sites/site_1/domain-rating')).toHaveLength(1)
    expect(card(container).textContent).toContain('Domain Rating by Ahrefs')
    await click(byText(card(container), 'Check again', 'button'))
    await waitFor(() => api.find('POST', '/sites/site_1/domain-rating')[0] ?? null)
    await settled()
    expect(card(container).textContent).toContain('21')
    expect(card(container).textContent).toContain('Domain rating updated')
  })

  it('says how to turn it on, and offers no check, when the server has no Ahrefs key', async () => {
    const api = fakeApi()
    api.state.ratingEnabled = false
    const { container } = await open(api)
    await waitFor(() => (card(container).textContent.includes('Set an Ahrefs API key') ? true : null))
    expect(byText(card(container), 'Check again', 'button')).toBeUndefined()
  })
})
