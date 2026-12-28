import { afterEach, describe, expect, it } from 'vitest'

import { Dashboard } from '../src/dashboard/index'
import { fakeApi } from './dashboard-fixtures'
import { choose, press, selectTrigger, waitFor } from './dashboard-helpers'
import { actAsync, byText, click, fill, render, settled, submit } from './react-render'

async function open(search = '') {
  history.replaceState(null, '', `/${search}`)
  const api = fakeApi()
  const result = await render(<Dashboard api="/api" fetcher={api.fetcher} urlState />)
  await waitFor(() => result.container.querySelector('.analytik-overview'), { timeout: 10_000 })
  await settled()
  return { ...result, api }
}

const form = () => waitFor(() => document.querySelector<HTMLFormElement>('.analytik-filter-form'))
const value = () => document.querySelector<HTMLInputElement>('.analytik-filter-form input.analytik-input')
const chips = (container: Element) =>
  [...container.querySelectorAll('.analytik-chip-edit')].map((chip) => chip.textContent)
const filtersInAddress = () => [...new URLSearchParams(location.search)].filter(([name]) => name.startsWith('f.'))

describe('filter editor', () => {
  afterEach(() => {
    localStorage.clear()
    history.replaceState(null, '', '/')
  })

  // Two selects in a row are left to e2e/filter-editor.spec.ts: happy-dom closes the popover between them.
  it('turns a filter into an exclusion and asks for it', async () => {
    const { container, api } = await open('?f.channel=Direct')
    await click(container.querySelector('.analytik-chip-edit'))
    await form()
    await choose(selectTrigger(document.body, 'Condition'), 'is not')
    await submit(await form())
    await settled()
    expect(chips(container)).toEqual(['Channel is not Direct'])
    expect(filtersInAddress()).toEqual([['f.channel', '!Direct']])
    expect(api.find('GET', '/sites/site_1/overview').at(-1)?.params.channel).toBe('!Direct')
    expect(document.querySelector('.analytik-filter-form')).toBeNull()
  })

  it.each([
    ['the next filter', 0, 'Page is /a'],
    ['the previous one after the last', 2, 'Page is /a'],
  ])('moves focus to %s when one is removed', async (_, at, expected) => {
    const { container } = await open(at === 0 ? '?f.country=SK&f.page=/a' : '?f.country=SK&f.page=/a&f.device=Mobile')
    await click(container.querySelectorAll('.analytik-chip-remove')[at])
    await settled()
    expect(document.activeElement?.textContent).toBe(expected)
  })

  it('moves focus to "Add filter" after the only filter, or all of them, are removed', async () => {
    const { container } = await open('?f.page=/a')
    await click(container.querySelector('.analytik-chip-remove'))
    await settled()
    expect(document.activeElement?.textContent).toBe('Add filter')
  })

  it('takes several values, typed or picked from what was recorded', async () => {
    const { container, api } = await open()
    await click(container.querySelector('.analytik-add-filter'))
    await form()
    await choose(selectTrigger(document.body, 'Dimension'), 'Country')
    const box = () => document.querySelector<HTMLInputElement>('.analytik-filter-values input')
    const recorded = await waitFor(box)
    expect(api.find('GET', '/sites/site_1/breakdown').some((call) => call.params.dimension === 'country')).toBe(true)
    await click(recorded)
    await fill(value(), 'AT')
    await submit(await form())
    await settled()
    expect(filtersInAddress()[0]?.[1]).toMatch(/^[^|]+\|AT$/)
    expect(chips(container)[0]).toMatch(/^Country is .+ or Austria$/)
  })

  it('replaces the filter it edits', async () => {
    const { container } = await open('?f.page=*blog*')
    await click(container.querySelector('.analytik-chip-edit'))
    await form()
    await click(
      byText(document.querySelector<HTMLElement>('.analytik-filter-values')!, 'blog', 'label')?.firstElementChild,
    )
    await fill(value(), 'docs')
    await submit(await form())
    await settled()
    expect(filtersInAddress()).toEqual([['f.page', '*docs*']])
    expect(chips(container)).toEqual(['Page contains docs'])
  })

  it('opens from the command palette', async () => {
    const { container } = await open()
    await actAsync(() => {
      container
        .querySelector('.analytik-nav-item')
        ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true }))
    })
    const item = await waitFor(() => byText(document.body, 'Add filter', '[role="option"]'))
    await press(item)
    expect(await form()).toBeTruthy()
  })
})
