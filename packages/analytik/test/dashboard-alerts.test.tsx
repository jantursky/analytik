import { afterEach, describe, expect, it, vi } from 'vitest'

import { Dashboard } from '../src/dashboard/index'
import { fakeApi, site } from './dashboard-fixtures'
import { choose, waitFor } from './dashboard-helpers'
import { byLabel, byText, click, fill, render, settled, submit } from './react-render'

async function open(api = fakeApi()) {
  const result = await render(<Dashboard api="/api" fetcher={api.fetcher} siteId="site_1" view="settings" />)
  await settled()
  const tab = () =>
    [...result.container.querySelectorAll('button, [role="tab"], a')].find((el) => el.textContent.trim() === 'Alerts')
  await waitFor(tab)
  await click(tab())
  await waitFor(() => result.container.textContent.includes('Add an alert'))
  return { ...result, api }
}

const rows = (container: Element) => container.querySelectorAll('.analytik-target-row')
const boxes = (container: Element) => container.querySelectorAll('.analytik-target-row [role="combobox"]')

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('All sites', () => {
  it('adds the sites up once there is more than one, when the Appearance setting shows totals', async () => {
    const api = fakeApi()
    api.state.sites = [site, { ...site, id: 'site_2', name: 'Second' }]
    api.state.preferences = { sitesTotals: true }
    const { container } = await render(<Dashboard api="/api" fetcher={api.fetcher} view="sites" />)
    const total = await waitFor(() => container.querySelector('.analytik-rollup'))
    expect(total.textContent).toBe('Visitors2,400Pageviews6,800')
    expect(container.querySelector('.analytik-site-card')?.textContent).toContain('3,400 pageviews')
  })

  it('hides the totals of all sites by default', async () => {
    const api = fakeApi()
    api.state.sites = [site, { ...site, id: 'site_2', name: 'Second' }]
    const { container } = await render(<Dashboard api="/api" fetcher={api.fetcher} view="sites" />)
    await waitFor(() => container.querySelector('.analytik-site-card'))
    expect(container.querySelector('.analytik-rollup')).toBeNull()
    expect(container.querySelector('.analytik-site-card')?.textContent).toContain('3,400 pageviews')
  })
})

describe('Settings → Alerts', () => {
  it('adds a rule and saves only that field', async () => {
    const { container, api } = await open()
    expect(container.textContent).toContain('No alerts yet')

    await click(byText(container, 'Add an alert', 'button'))
    await choose(boxes(container)[0], 'A goal')
    await fill(byLabel(container, 'Goal name'), 'signup')
    await choose(boxes(container)[1], 'The last day')
    await choose(boxes(container)[2], 'Falls by')
    await fill(byLabel(container, 'Percent'), '50')
    await fill(byLabel(container, 'At least before'), '5')
    await submit(container.querySelector('form'))
    await waitFor(() => api.find('PATCH', '/sites/site_1').length > 0)

    expect(api.find('PATCH', '/sites/site_1')[0]?.body).toEqual({
      alertRules: [{ metric: 'goal', goal: 'signup', window: 'day', direction: 'down', percent: 50, minimum: 5 }],
    })
  })

  it('drops a goal rule left without a name', async () => {
    const { container, api } = await open()
    await click(byText(container, 'Add an alert', 'button'))
    await choose(boxes(container)[0], 'A goal')
    await submit(container.querySelector('form'))
    await waitFor(() => api.find('PATCH', '/sites/site_1').length > 0)
    expect(api.find('PATCH', '/sites/site_1')[0]?.body).toEqual({ alertRules: [] })
  })

  it('shows saved rules and removes one', async () => {
    const api = fakeApi()
    api.state.sites = api.state.sites.map((s) =>
      s.id === site.id
        ? { ...s, alertRules: [{ metric: 'visitors', window: 'hour', direction: 'up', percent: 100, minimum: 20 }] }
        : s,
    )
    const { container } = await open(api)
    expect(rows(container)).toHaveLength(1)
    expect(byLabel(container, 'Percent')!.value).toBe('100')
    await click(container.querySelector('button[aria-label="Remove alert 1"]'))
    expect(rows(container)).toHaveLength(0)
  })
})
