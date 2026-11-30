import { expect, test } from '@playwright/test'

import { watchErrors } from './helpers'

// Runs against the dev server, where writes are allowed (see playwright.config.ts). Deletes the key it creates.

test('creates an API key, disables it and deletes it', async ({ page }) => {
  const errors = watchErrors(page)
  const name = `e2e key ${Date.now()}`
  await page.goto('/?section=settings&tab=api#full')
  await page.getByLabel('Name', { exact: true }).fill(name)
  await page.getByRole('button', { name: 'Create key', exact: true }).click()

  const confirm = page.getByRole('dialog', { name: 'Create an API key?' })
  const password = confirm.getByLabel('Admin password', { exact: true })
  if (await password.count()) await password.fill('dev-admin')
  await confirm.getByRole('button', { name: 'Create key', exact: true }).click()

  const created = page.getByRole('dialog', { name: 'Your API key' })
  await expect(created.getByLabel('API key')).not.toHaveValue('')
  await page.keyboard.press('Escape')

  // Only key rows have a Delete button; the activity log also names the key.
  const row = page.locator('li, tr', { hasText: name, has: page.getByRole('button', { name: 'Delete', exact: true }) })
  await expect(row).toBeVisible()
  await row.getByRole('button', { name: 'Disable', exact: true }).click()
  await expect(row.getByRole('button', { name: 'Enable', exact: true })).toBeVisible()

  await row.getByRole('button', { name: 'Delete', exact: true }).click()
  const removal = page.getByRole('dialog', { name: 'Delete this key?' })
  const removalPassword = removal.getByLabel('Admin password', { exact: true })
  if (await removalPassword.count()) await removalPassword.fill('dev-admin')
  await removal.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(row).toHaveCount(0)
  expect(errors).toEqual([])
})
