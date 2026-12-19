import { expect, test, type Page } from '@playwright/test'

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
] as const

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

test('the retention view draws cohorts, not an explanation', async ({ page }) => {
  await page.goto('/?section=retention&range=30d#full')
  await expect(page.getByRole('heading', { level: 1, name: 'Retention' })).toBeAttached()
  await expect(page.locator('.analytik-view table tbody tr').first()).toBeVisible()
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
