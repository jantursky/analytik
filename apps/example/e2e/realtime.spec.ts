import { expect, test } from '@playwright/test'

import { watchErrors } from './helpers'

test('realtime shows the visitors online now and the latest events', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/?section=realtime#full')
  await expect(page.getByRole('heading', { level: 1, name: 'Live' })).toBeAttached()
  await expect(page.locator('.analytik-skeleton, [aria-busy="true"]')).toHaveCount(0)
  const view = page.locator('.analytik-main')
  // The number of visitors and, under Recent activity, at least one event row, not only the headings.
  await expect(view.getByText(/visitors? on /)).toBeVisible()
  await expect(view.getByText('Recent activity', { exact: true })).toBeVisible()
  await expect(view.getByText(/^Visitor from .+ visited \/\S*$/).first()).toBeVisible()
  expect(errors).toEqual([])
})
