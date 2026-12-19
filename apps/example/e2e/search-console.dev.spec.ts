import { expect, test } from '@playwright/test'

import { watchErrors } from './helpers'

test('disconnecting and connecting again brings the property back', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/?section=settings&tab=search#full')
  await page.getByRole('button', { name: 'Disconnect' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Disconnect' }).click()
  await page.getByRole('button', { name: 'Connect Google' }).click()
  await expect(page.getByText('sc-domain:demo.analytik.dev')).toBeVisible()
  expect(errors).toEqual([])
})
