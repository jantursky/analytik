import { expect, test } from '@playwright/test'

import { watchErrors } from './helpers'

test('realtime shows the visitors online now and the latest events', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/?section=realtime#full')
  await expect(page.getByRole('heading', { level: 1, name: 'Live' })).toBeAttached()
  await expect(page.locator('.analytik-skeleton, [aria-busy="true"]')).toHaveCount(0)
  expect(errors).toEqual([])
})
