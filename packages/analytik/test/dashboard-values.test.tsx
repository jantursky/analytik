import { afterEach, describe, expect, it } from 'vitest'

import { Dashboard, type DashboardView } from '../src/dashboard/index'
import { valueLabel } from '../src/dashboard/values'
import { fakeApi } from './dashboard-fixtures'
import { waitFor } from './dashboard-helpers'
import { render, settled } from './react-render'

/** Recorded values of the fixed lists, as they would read untranslated. */
const ENGLISH = /Organic Search|Organic Social|Direct\b|Referral|Desktop|Mobile\b|pageview|Pageview|identify|outbound\b/

async function open(view: DashboardView) {
  const result = await render(<Dashboard api="/api" fetcher={fakeApi().fetcher} view={view} locale="sk" />)
  await waitFor(() => result.container.querySelector('tbody td, .analytik-bar-label'), { timeout: 10_000 })
  await waitFor(() => result.container.textContent.includes('Stránky') || null)
  await settled()
  return result.container
}

describe('recorded values in the chosen language', () => {
  afterEach(() => {
    localStorage.clear()
  })

  // First: a rendered dashboard leaves its language set.
  it('translates the fixed lists and leaves other values alone', () => {
    expect(valueLabel('channel', 'Direct')).toBe('Direct')
    expect(valueLabel('type', 'identify')).toBe('Sign-in')
    expect(valueLabel('browser', 'Chrome')).toBe('Chrome')
    expect(valueLabel('channel', 'Newsletter')).toBe('Newsletter')
  })

  it.each<DashboardView>(['overview', 'sources', 'sessions', 'events'])(
    'shows no English value in %s',
    async (view) => {
      const container = await open(view)
      expect(container.textContent).not.toMatch(ENGLISH)
    },
  )
})
