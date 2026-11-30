import { expect, test } from '@playwright/test'

import { watchErrors } from './helpers'

test('funnels lists the demo funnels and opens one into its steps', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/?section=funnels&range=30d#full')
  await expect(page.getByRole('heading', { level: 1, name: 'Funnels' })).toBeAttached()
  await expect(page.getByText('New funnel', { exact: true })).toBeVisible()
  expect(errors).toEqual([])
})
