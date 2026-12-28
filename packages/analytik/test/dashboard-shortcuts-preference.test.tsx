import { afterEach, describe, expect, it } from 'vitest'

import { Dashboard } from '../src/dashboard/index'
import { fakeApi } from './dashboard-fixtures'
import { press, switchFor, waitFor } from './dashboard-helpers'
import { actAsync, byText, click, render, settled } from './react-render'

async function open(preferences: Record<string, unknown>, view: 'overview' | 'settings' = 'overview') {
  const api = fakeApi()
  api.state.preferences = preferences
  const result = await render(<Dashboard api="/api" fetcher={api.fetcher} view={view} />)
  await waitFor(() => result.container.querySelector('.analytik-overview, .analytik-settings'), { timeout: 10_000 })
  await settled()
  return { ...result, api }
}

const stroke = async (container: Element, key: string, init: KeyboardEventInit = {}) => {
  await actAsync(() => {
    container
      .querySelector('.analytik-nav-item')
      ?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }))
  })
  await settled()
}
const title = (container: Element) => container.querySelector('.analytik-toolbar h1')?.textContent

describe('single-key shortcuts', () => {
  afterEach(() => {
    localStorage.clear()
  })

  it('work unless switched off', async () => {
    const { container } = await open({})
    await stroke(container, 'g')
    await stroke(container, 'p')
    await waitFor(() => title(container) === 'Pages' || null)
  })

  it('do nothing when off, while ⌘K still opens the palette, which opens the help that says so', async () => {
    const { container, api } = await open({ singleKeys: false })
    const before = api.requests.length
    await stroke(container, 'g')
    await stroke(container, 'p')
    await stroke(container, 'r')
    await stroke(container, '?')
    expect(title(container)).toBe('Overview')
    expect(api.requests.length).toBe(before)
    expect(document.querySelector('[role="dialog"]')).toBeNull()

    await stroke(container, 'k', { metaKey: true })
    const help = await waitFor(() => byText(document.body, 'Keyboard shortcuts', '[role="option"]'))
    expect(document.querySelector('[role="dialog"]')?.textContent).not.toContain('g p')
    await press(help)
    await waitFor(() => document.body.textContent.includes('Single-key shortcuts are off.') || null)
  })

  it('are switched in Settings, under Appearance', async () => {
    const { container, api } = await open({}, 'settings')
    await click(byText(container, 'Appearance', '.analytik-nav-item'))
    const toggle = await waitFor(() => switchFor(container, 'Single-key shortcuts'))
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    await click(toggle)
    await waitFor(
      () =>
        api.find('PUT', '/preferences').some((call) => (call.body as { singleKeys?: boolean }).singleKeys === false) ||
        null,
      { timeout: 5000 },
    )
  })
})
