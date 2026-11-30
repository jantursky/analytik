import { expect, test } from '@playwright/test'

import { watchErrors } from './helpers'

test('sessions lists visitors and opens one visitor timeline', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/?section=sessions&range=30d#full')
  await expect(page.getByRole('heading', { level: 1, name: 'Sessions' })).toBeAttached()
  const rows = page.locator('.analytik-table tbody tr')
  await expect(rows.first()).toBeVisible()
  await rows.first().click()
  const timeline = page.getByRole('dialog', { name: 'Visitor timeline' })
  await expect(timeline).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(timeline).toBeHidden()
  expect(errors).toEqual([])
})
