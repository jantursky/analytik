import { expect, test, type Locator, type Page } from '@playwright/test'

import { DEMO_LOCKED_TOKEN } from '../src/config'
import { watchErrors } from './helpers'

// The demo explains every feature it can show: a "Try this" prompt for each, seed data behind each, and write controls
// that stay visible and say what they would do when the read-only demo blocks them.

const FEATURES = [
  'segments',
  'filters',
  'goals',
  'retention',
  'journeys',
  'vitals',
  'domain',
  'hooks',
  'annotations',
  'erase',
  'keys',
  'targets',
  'properties',
  'bots',
  'import',
  'changelog',
  'busiest',
  'zoom',
  'pause',
  'engagement',
  'versions',
  'channels',
  'alerts',
  'keywords',
  'rating',
  'totals',
  'pagegoals',
  'editor',
  'locked',
] as const

/** What following a newer prompt must bring on screen, by prompt. */
const SHOWS: Record<string, (page: Page) => Locator> = {
  busiest: (page) => page.getByRole('grid', { name: 'Visitors by weekday and hour' }),
  zoom: (page) => page.locator('.analytik-zoom').first(),
  pause: (page) => page.getByRole('button', { name: 'Pause updates' }),
  engagement: (page) => page.getByText(/\d+% scrolled/).first(),
  versions: (page) => page.getByRole('tab', { name: 'Browser version' }),
  channels: (page) => page.getByRole('textbox', { name: 'Channel rules' }),
  alerts: (page) => page.getByRole('heading', { name: 'Alerts' }).first(),
  keywords: (page) => page.getByRole('cell', { name: 'privacy friendly analytics' }),
  rating: (page) => page.getByRole('heading', { name: 'Domain rating' }),
  totals: (page) => page.getByText('Demo shop').first(),
  pagegoals: (page) => page.locator('input[value="Saw pricing"]'),
  editor: (page) => page.getByRole('button', { name: 'Add filter' }),
  locked: (page) => page.getByText(/^Limited to:/),
}

for (const [device, viewport] of [
  ['desktop', { width: 1280, height: 800 }],
  ['phone', { width: 390, height: 844 }],
] as const) {
  test.describe(`following a prompt on a ${device}`, () => {
    test.use({ viewport })
    for (const [feature, shows] of Object.entries(SHOWS)) {
      test(`${feature} opens a view with its data`, async ({ page: demo, context }) => {
        await demo.goto('/')
        const href = await demo.locator(`[data-feature="${feature}"]`).getByRole('link').getAttribute('href')
        // A tab of its own: leaving a page that is still loading its chunks reports them as errors in WebKit.
        const page = await context.newPage()
        await demo.close()
        const errors = watchErrors(page)
        await page.goto(href ?? '')
        await expect(shows(page)).toBeVisible({ timeout: 20_000 })
        expect(errors).toEqual([])
      })
    }
  })
}

test('the prompts about zooming name a touch way', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('[data-feature="journeys"]')).toContainText('zoom buttons')
  await expect(page.locator('[data-feature="zoom"]')).toContainText('press and hold')
})

const day = (offset: number): string => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)
const RANGE = () => `from=${day(-29)}&to=${day(0)}&tz=UTC`

const signIn = async (page: Page): Promise<void> => {
  await page.goto('/')
  await page.request.post('/api/auth/login', { data: { password: 'demo' } })
}

const json = async <T>(page: Page, path: string): Promise<T> => {
  const response = await page.request.get(`/api/sites/demo${path}`)
  expect(response.ok(), path).toBe(true)
  return (await response.json()) as T
}

test('the demo page has a prompt for each feature, linking to its view', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/')
  for (const feature of FEATURES) {
    const prompt = page.locator(`[data-feature="${feature}"]`)
    await expect(prompt).toBeVisible()
    await expect(prompt.getByRole('link')).toHaveAttribute('href', /^\/\?section=[a-z]+/)
    expect((await prompt.textContent())?.length ?? 0).toBeGreaterThan(60)
  }
  expect(errors).toEqual([])
})

test('the seed behind each prompt is not empty', async ({ page }) => {
  await signIn(page)
  const retention = await json<{ available: boolean; cohorts: unknown[] }>(page, `/retention?${RANGE()}`)
  expect(retention.available).toBe(true)
  expect(retention.cohorts.length).toBeGreaterThan(0)
  expect((await json<unknown[]>(page, '/funnels')).length).toBeGreaterThan(0)
  const series = await json<{ notes?: unknown[] }[]>(page, `/timeseries?${RANGE()}&interval=day`)
  expect(series.flatMap((point) => point.notes ?? []).length).toBeGreaterThan(0)
  expect((await json<unknown[]>(page, '/webhooks')).length).toBeGreaterThan(0)
  const keys = await page.request.get('/api/api-keys')
  expect(((await keys.json()) as unknown[]).length).toBeGreaterThan(0)
  const preferences = (await (await page.request.get('/api/preferences')).json()) as { segments?: unknown[] }
  expect(preferences.segments?.length).toBeGreaterThan(0)
  const journeys = await page.request.get(`/api/sites/demo/journeys?${RANGE()}`)
  expect(journeys.ok()).toBe(true)
  const vitals = await page.request.get(`/api/sites/demo/vitals?${RANGE()}`)
  expect(vitals.ok()).toBe(true)
})

test('the newer features have data behind them too', async ({ page }) => {
  await signIn(page)
  const rows = <T>(path: string): Promise<T[]> => json<T[]>(page, path)
  const breakdown = <T>(dimension: string): Promise<T[]> => rows<T>(`/breakdown?${RANGE()}&dimension=${dimension}`)

  // Busiest hours and versions.
  expect((await json<{ cells: unknown[] }>(page, `/heatmap?${RANGE()}`)).cells.length).toBeGreaterThan(0)
  expect((await breakdown<{ key: string }>('browser_version')).map((row) => row.key)).toContain('Chrome 141')
  expect((await breakdown('os_version')).length).toBeGreaterThan(3)
  // Time on page and scroll depth.
  const pages = await breakdown<{ avgTimeOnPage?: number; avgScrollDepth?: number }>('page')
  expect(pages[0]?.avgTimeOnPage).toBeGreaterThan(0)
  expect(pages[0]?.avgScrollDepth).toBeGreaterThan(0)
  // Channel rules and the page goal.
  const site = await json<{ channelRules: unknown[]; pageGoals: { name: string }[]; domainRating: number }>(page, '')
  expect(site.channelRules.length).toBeGreaterThan(0)
  expect((await breakdown<{ key: string }>('goal')).map((row) => row.key)).toContain(site.pageGoals[0]?.name)
  // Domain Rating, and a second site for the totals of all sites.
  expect(site.domainRating).toBe(34)
  expect(await json(page, '/domain-rating')).toMatchObject({ enabled: true })
  const sites = (await (await page.request.get('/api/sites')).json()) as { id: string }[]
  expect(sites.map((entry) => entry.id)).toEqual(['demo', 'shop'])
  const shop = await page.request.get(`/api/sites/shop/overview?${RANGE()}`)
  expect(((await shop.json()) as { visitors: { value: number } }).visitors.value).toBeGreaterThan(0)
  // The alert, the search keywords and the locked share link.
  expect((await json<{ alertRules: unknown[] }>(page, '')).alertRules.length).toBeGreaterThan(0)
  const search = await json<{ rows: unknown[] }>(page, `/search-console/report?${RANGE()}`)
  expect(search.rows.length).toBeGreaterThan(0)
  const locked = await page.request.get(`/api/sites/demo/shared?share=${DEMO_LOCKED_TOKEN}`)
  expect(await locked.json()).toMatchObject({ filter: { country: 'US' } })
})

test('the retention view draws cohorts, not an explanation', async ({ page }) => {
  await page.goto('/?section=retention&range=30d#full')
  await expect(page.getByRole('heading', { level: 1, name: 'Retention' })).toBeAttached()
  // The cohorts are the demo's slowest read, seconds while the other tests keep the server busy.
  await expect(page.locator('.analytik-view table tbody tr').first()).toBeVisible({ timeout: 20_000 })
  // Every cohort starts at 100% in its own week; the later weeks are shares of it, and each cohort has a size.
  const table = page.locator('.analytik-view table').first()
  await expect(table.getByRole('columnheader', { name: 'Week 0' })).toBeVisible()
  const rows = table.locator('tbody tr')
  expect(await rows.count()).toBeGreaterThan(1)
  const first = (await rows.first().locator('td').allInnerTexts()).map((cell) => cell.trim())
  expect(first[0]).toMatch(/^[\d,]+$/)
  expect(first[1]).toBe('100%')
  expect(first[2]).toMatch(/^\d+(\.\d+)?%$/)
})

test('a blocked write says that the demo is read-only and what the action does', async ({ page }) => {
  await signIn(page)
  const cases: [string, string, RegExp][] = [
    ['POST', '/api/sites/demo/annotations', /dated flag on the charts/],
    ['DELETE', '/api/sites/demo/visitors?visitor=x', /deletes their events/],
    ['POST', '/api/api-keys', /call the stats API/],
    ['POST', '/api/sites/demo/webhooks', /Slack, Discord/],
    ['PUT', '/api/preferences', /follows you to every browser/],
  ]
  for (const [method, path, expected] of cases) {
    const response = await page.request.fetch(path, { method, data: {} })
    expect(response.status(), path).toBe(403)
    const { error } = (await response.json()) as { error: string }
    expect(error).toContain('This demo is read-only.')
    expect(error).toMatch(expected)
  }
})

test('Add note stays visible and the read-only message reaches the screen', async ({ page }) => {
  await page.goto('/?section=overview&range=30d#full')
  await page.getByRole('button', { name: 'Add note' }).first().click()
  await page.getByRole('textbox', { name: 'Note' }).fill('Launched')
  await page.getByRole('button', { name: 'Save note' }).click()
  await expect(page.getByText(/This demo is read-only\. Adding a note/)).toBeVisible()
})
