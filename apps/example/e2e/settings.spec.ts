import { expect, test } from '@playwright/test'

import { watchErrors } from './helpers'

test('settings switches tabs and keeps the chosen tab in the address', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/?section=settings&tab=general#full')
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeAttached()
  await page.getByRole('button', { name: 'Sharing', exact: true }).click()
  await expect(page).toHaveURL(/tab=sharing/)
  await page.getByRole('button', { name: 'Privacy', exact: true }).click()
  await expect(page).toHaveURL(/tab=privacy/)
  expect(errors).toEqual([])
})
