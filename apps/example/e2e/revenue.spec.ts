import { expect, test } from '@playwright/test'

import { watchErrors } from './helpers'

// Read-only: the demo is served read-only, so these specs only look.

test('revenue shows the revenue card, the breakdown and the payments', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/?section=revenue&range=30d#full')
  await expect(page.getByRole('heading', { level: 1, name: 'Revenue' })).toBeAttached()
  await expect(page.getByText('Revenue', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('Revenue by', { exact: true })).toBeVisible()
  await expect(page.getByText('Payments', { exact: true })).toBeVisible()
  expect(errors).toEqual([])
})
