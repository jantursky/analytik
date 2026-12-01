import { expect, test } from '@playwright/test'

import { watchErrors } from './helpers'

test('funnels lists the demo funnels and opens one into its steps', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/?section=funnels&range=30d#full')
  await expect(page.getByRole('heading', { level: 1, name: 'Funnels' })).toBeAttached()
  await expect(page.getByText('New funnel', { exact: true })).toBeVisible()
  // The seeded funnel shows each step with its visitors and the share that dropped out after the first.
  const view = page.locator('.analytik-main')
  await expect(view.getByText(/^1\. \/\S+$/).first()).toBeVisible()
  await expect(view.getByText(/^[\d,]+ · 100%$/).first()).toBeVisible()
  await expect(view.getByText(/^2\. \S+$/).first()).toBeVisible()
  await expect(view.getByText(/^[\d,]+ · \d+% · \d+% dropped$/).first()).toBeVisible()
  expect(errors).toEqual([])
})
