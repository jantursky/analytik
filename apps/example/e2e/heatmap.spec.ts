import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

import { watchErrors } from './helpers'

test.use({ reducedMotion: 'reduce' })

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('analytik:preferences', JSON.stringify({ layout: [{ id: 'heatmap', wide: true }] }))
  })
})

test('the busiest hours grid marks one slot, names it and moves with the arrow keys', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/#dashboard')
  const grid = page.getByRole('grid', { name: 'Visitors by weekday and hour' })
  await expect(grid).toBeVisible()
  await expect(grid.getByRole('gridcell')).toHaveCount(7 * 24)
  await expect(grid.locator('[data-peak]')).toHaveCount(1)
  await expect(page.getByText(/^Busiest: \w+ \d\d:00, [\d,]+ visitors\./)).toBeVisible()

  const peak = grid.locator('[data-peak]')
  await peak.focus()
  const [day, hour] = await peak.evaluate((el) => [
    Number(el.getAttribute('data-day')),
    Number(el.getAttribute('data-hour')),
  ])
  const next = hour < 23 ? hour + 1 : hour - 1
  await page.keyboard.press(hour < 23 ? 'ArrowRight' : 'ArrowLeft')
  await expect(grid.locator(`[data-day="${day}"][data-hour="${next}"]`)).toBeFocused()
  await expect(grid.locator('[role="gridcell"][tabindex="0"]')).toHaveCount(1)
  expect(errors).toEqual([])
})

for (const scheme of ['light', 'dark'] as const) {
  test(`the busiest hours grid has no detectable accessibility violations, ${scheme} scheme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme })
    await page.goto('/#dashboard')
    await expect(page.getByRole('grid', { name: 'Visitors by weekday and hour' })).toBeVisible()
    await expect(page.locator('.analytik-skeleton, [aria-busy="true"]')).toHaveCount(0)
    const { violations } = await new AxeBuilder({ page }).exclude('[data-base-ui-focus-guard]').analyze()
    expect(violations).toEqual([])
  })
}
