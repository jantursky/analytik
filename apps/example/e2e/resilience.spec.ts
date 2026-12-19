import { expect, test, type Page } from '@playwright/test'

import { watchErrors } from './helpers'

// A service worker would answer some requests before `page.route` sees them.
test.use({ reducedMotion: 'reduce', serviceWorkers: 'block' })

const loaded = (page: Page) =>
  expect(page.locator('.analytik-skeleton, .analytik-chart-skeleton, [aria-busy="true"]')).toHaveCount(0)

test('dragging across three days of the chart makes them the range, and Reset zoom undoes it', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/?range=30d#full')
  const zoom = page.locator('.analytik-overview .analytik-zoom')
  await expect(zoom.locator('.recharts-cartesian-grid')).toBeVisible()
  await zoom.scrollIntoViewIfNeeded()
  const grid = (await zoom.locator('.recharts-cartesian-grid').boundingBox())!
  // Thirty daily points span the plot edge to edge: drag from the tenth to the twelfth.
  const at = (index: number) => grid.x + (grid.width * index) / 29
  const y = grid.y + grid.height / 2
  await page.mouse.move(at(9), y)
  await page.mouse.down()
  await page.mouse.move(at(11), y, { steps: 5 })
  await expect(zoom.locator('.analytik-zoom-selection')).toBeVisible()
  await page.mouse.up()
  await expect(page).toHaveURL(/from=\d{4}-\d{2}-\d{2}&to=\d{4}-\d{2}-\d{2}/)
  const url = new URL(page.url())
  const days = (Date.parse(url.searchParams.get('to')!) - Date.parse(url.searchParams.get('from')!)) / 86_400_000
  // Both dates are included, so three days are two apart.
  expect(days).toBe(2)
  await page.getByRole('button', { name: 'Reset zoom' }).click()
  await expect(page).toHaveURL(/range=30d/)
  expect(errors).toEqual([])
})

test('print media hides the header and toolbar and keeps cards whole', async ({ page }) => {
  await page.goto('/#full')
  await loaded(page)
  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('.analytik-header')).toBeHidden()
  await expect(page.locator('.analytik-toolbar')).toBeHidden()
  await expect(page.locator('.analytik-card').first()).toHaveCSS('break-inside', 'avoid')
})

// Each view with the route its main card loads from.
for (const [view, endpoint] of [
  ['sessions', 'sessions'],
  ['events', 'event-log'],
  ['retention', 'retention'],
] as const) {
  test(`the ${view} skeleton gives way to content`, async ({ page }) => {
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    await page.route(
      (url) => url.pathname.endsWith(`/sites/demo/${endpoint}`),
      async (request) => {
        await held
        await request.continue()
      },
    )
    await page.goto(`/?section=${view}#full`)
    const card = page.locator('.analytik-view .analytik-card').last()
    await expect(card.locator('.analytik-skeleton')).toBeVisible()
    if (view !== 'retention') await expect(card.locator('.analytik-skeleton-block')).toHaveCount(25)
    release()
    await loaded(page)
    await expect(card.locator('table')).toBeVisible()
  })
}

test('paused realtime says so and keeps the feed', async ({ page }) => {
  await page.goto('/?section=realtime#full')
  await loaded(page)
  const pause = page.getByRole('button', { name: 'Pause updates' })
  await pause.click()
  await expect(pause).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText(/^Last updated /)).toBeVisible()
})
