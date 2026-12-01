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

test('the revenue numbers are figures from the seed, and the chart says what it draws', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/?section=revenue&range=30d#full')
  const view = page.locator('.analytik-main')
  // Total revenue, orders and conversion are real numbers, and the chart's text alternative counts its points.
  await expect(view.getByText(/^\$[\d,]+\.\d{2}$/).first()).toBeVisible()
  await expect(view.getByText('Orders', { exact: true })).toBeVisible()
  await expect(view.getByText(/^[1-9][\d,]*$/).first()).toBeVisible()
  await expect(view.getByText(/^\d+(\.\d+)?%$/).first()).toBeVisible()
  await expect(view.getByText(/^Revenue, \d+ points, peak \$[\d,]+\.\d{2} at /)).toBeAttached()
  expect(errors).toEqual([])
})
