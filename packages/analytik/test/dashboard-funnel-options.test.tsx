import { describe, expect, it } from 'vitest'

import { Dashboard } from '../src/dashboard/index'
import type { Funnel } from '../src/shared/types'
import { fakeApi } from './dashboard-fixtures'
import { switchFor, type, waitFor } from './dashboard-helpers'
import { byLabel, byText, click, fill, render, settled, submit } from './react-render'

async function open(api = fakeApi(), search = '?section=funnels') {
  history.replaceState(null, '', `/${search}`)
  const result = await render(<Dashboard api="/api" fetcher={api.fetcher} urlState />)
  await waitFor(() => result.container.querySelector('.analytik-funnel li'), { timeout: 10_000 })
  await settled()
  return { ...result, api }
}

const editForm = (container: Element) => container.querySelector('.analytik-card form')
const stepInputs = (container: Element) => [
  ...(editForm(container)?.querySelectorAll<HTMLInputElement>('fieldset input.analytik-input') ?? []),
]

describe('funnel options', () => {
  it('edits a funnel in place, with conditions and strict order', async () => {
    const { container, api } = await open()
    await click(byText(container, 'Edit', 'button'))
    expect(byLabel(container, 'Funnel name')!.value).toBe('Signup')
    // Only the funnel being edited has a form.
    expect(container.querySelectorAll('form')).toHaveLength(1)
    await click(container.querySelector('[aria-label="Add condition to step 2"]'))
    await fill(byLabel(container, 'Property'), 'plan')
    await fill(byLabel(container, 'Value'), 'pro')
    await click(switchFor(container, 'Strict order: each step must be the very next page view or goal'))
    await submit(editForm(container))
    await settled()
    expect(api.find('PATCH', '/sites/site_1/funnels/f1')[0]?.body).toEqual({
      name: 'Signup',
      steps: [
        { type: 'page', match: '/' },
        { type: 'goal', match: 'signup', props: [{ key: 'plan', value: 'pro' }] },
      ],
      strict: true,
    })
    await waitFor(() => container.querySelector('.analytik-funnel li'))
    await settled()
    expect(container.querySelector('.analytik-funnel')?.textContent).toContain('(plan = pro)')
  })

  it('leaves the funnel alone when editing is cancelled, and drops a removed or empty condition', async () => {
    const api = fakeApi()
    const { container } = await open(api)
    await click(byText(container, 'Edit', 'button'))
    await click(container.querySelector('[aria-label="Add condition to step 1"]'))
    await click(container.querySelector('[aria-label="Add condition to step 2"]'))
    await click(container.querySelector('[aria-label="Remove condition 1 of step 1"]'))
    await submit(editForm(container))
    await settled()
    const steps = (api.find('PATCH', '/sites/site_1/funnels/f1')[0]?.body as Funnel).steps
    expect(steps.some((step) => step.props)).toBe(false)
    await waitFor(() => byText(container, 'Edit', 'button'))
    await click(byText(container, 'Edit', 'button'))
    await click(byText(editForm(container)!, 'Cancel', 'button'))
    expect(api.find('PATCH', '/sites/site_1/funnels/f1')).toHaveLength(1)
  })

  it('suggests recorded paths and goals and accepts any other value', async () => {
    const api = fakeApi({
      'GET /sites/:id/breakdown': ({ params }) =>
        (params.dimension === 'goal' ? ['signup'] : ['/', '/pricing', '/docs']).map((key) => ({
          key,
          visitors: 1,
          sessions: 1,
          pageviews: 1,
          revenue: 0,
          orders: 0,
          conversionRate: 0,
        })),
    })
    const { container } = await open(api)
    await click(byText(container, 'Edit', 'button'))
    const [path] = stepInputs(container)
    await type(path, '/pri')
    await waitFor(() => document.querySelector('.analytik-suggestions [role="option"]'))
    expect([...document.querySelectorAll('.analytik-suggestions [role="option"]')].map((o) => o.textContent)).toEqual([
      '/pricing',
    ])
    await type(path, '/not-recorded-yet')
    await submit(editForm(container))
    await settled()
    expect((api.find('PATCH', '/sites/site_1/funnels/f1')[0]?.body as Funnel).steps[0]?.match).toBe('/not-recorded-yet')
  })

  it('shows each step of the earlier period next to the current one', async () => {
    const api = fakeApi({
      'GET /sites/:id/funnels/:fid': () => ({
        funnel: { id: 'f1', name: 'Signup', steps: [] },
        truncated: false,
        steps: [
          { match: '/', visitors: 1000, dropOff: null, previous: 500 },
          { match: 'signup', visitors: 250, dropOff: 0.75, previous: 0 },
        ],
      }),
    })
    const { container } = await open(api)
    expect([...container.querySelectorAll('.analytik-funnel-previous')].map((e) => e.textContent)).toEqual([
      expect.stringMatching(/^before: 500 · 100%.*100%$/),
      expect.stringMatching(/^before: 0 · 0%/),
    ])
  })

  it('saves page goals in the goals settings', async () => {
    const api = fakeApi()
    history.replaceState(null, '', '/?section=settings&tab=goals')
    const { container } = await render(<Dashboard api="/api" fetcher={api.fetcher} urlState />)
    await waitFor(() => byText(container, 'Add a page goal', 'button'), { timeout: 10_000 })
    await settled()
    await click(byText(container, 'Add a page goal', 'button'))
    await click(byText(container, 'Add a page goal', 'button'))
    await fill(byLabel(container, 'Page path'), '/thank-you')
    const card = byText(container, 'Add a page goal', 'button')?.closest('form')
    await fill(card?.querySelector('input.analytik-input'), 'signup')
    await submit(card)
    await settled()
    expect(api.find('PATCH', '/sites/site_1')[0]?.body).toEqual({
      pageGoals: [{ name: 'signup', path: '/thank-you' }],
    })
  })
})
