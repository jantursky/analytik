import { afterEach, describe, expect, it } from 'vitest'

import { Dashboard } from '../src/dashboard/index'
import { fakeApi } from './dashboard-fixtures'
import { waitFor } from './dashboard-helpers'
import { byText, click, fill, render, settled, submit } from './react-render'

const TOKEN = 'good-token-1234567890abcdef'

afterEach(() => {
  history.replaceState(null, '', '/')
  localStorage.clear()
})

const navItems = (container: Element) =>
  [...container.querySelectorAll('.analytik-nav-item')].map((el) => el.textContent.trim())

describe('locked share links', () => {
  it('creates a link with the filter built in the editor and shows it in the list', async () => {
    const api = fakeApi()
    history.replaceState(null, '', '/?section=settings&tab=sharing')
    const { container } = await render(<Dashboard api="/api" fetcher={api.fetcher} urlState />)
    await waitFor(() => container.querySelector('.analytik-locked-filter'), { timeout: 10_000 })
    await settled()
    await click(container.querySelector('.analytik-locked-filter .analytik-add-filter'))
    const form = await waitFor(() => document.querySelector<HTMLFormElement>('.analytik-filter-form'))
    await fill(form.querySelector('input.analytik-input'), 'Direct')
    await submit(form)
    await settled()
    // Applying the filter does not submit the form around it.
    expect(api.find('POST', '/sites/site_1/share-links')).toHaveLength(0)
    expect(container.querySelector('.analytik-locked-filter .analytik-chip-edit')?.textContent).toBeTruthy()
    await submit(container.querySelector('.analytik-locked-filter')?.closest('form'))
    await settled()
    const body = api.find('POST', '/sites/site_1/share-links')[0]?.body as { filter: Record<string, string> }
    expect(Object.values(body.filter)).toEqual(['Direct'])
    await waitFor(() => container.querySelector('.analytik-share-list li')?.textContent.includes('Limited to:'))
    expect(container.querySelector('.analytik-locked-filter .analytik-chip-edit')).toBeNull()
  })

  it('says what a shared dashboard is limited to and leaves out bot traffic', async () => {
    const api = fakeApi()
    api.state.sharedFilters[TOKEN] = { page: '/blog*' }
    const { container } = await render(<Dashboard api="/api" fetcher={api.fetcher} siteId="site_1" share={TOKEN} />)
    await waitFor(() => container.querySelector('.analytik-locked'), { timeout: 10_000 })
    expect(container.querySelector('.analytik-locked')?.textContent).toBe('Limited to: Page starts with /blog')
    expect(navItems(container)).not.toContain('Bots')
    expect(navItems(container)).toContain('Pages')
    expect(byText(container, 'Bots', '.analytik-nav-item')).toBeUndefined()
  })
})
