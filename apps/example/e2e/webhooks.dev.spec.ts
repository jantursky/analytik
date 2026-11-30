import { expect, test } from '@playwright/test'

import { watchErrors } from './helpers'

// Runs against the dev server, where writes are allowed (see playwright.config.ts). Removes what it adds.

test('adds an outgoing webhook, pauses it and removes it again', async ({ page }) => {
  const errors = watchErrors(page)
  const host = `hooks-${Date.now()}.example.org`
  await page.goto('/?section=settings&tab=payments#full')
  const form = page.locator('form.analytik-form', { has: page.getByRole('button', { name: 'Add webhook' }) })
  await form.getByLabel('Address', { exact: true }).fill(`https://${host}/events`)
  await form.getByRole('button', { name: 'Add webhook' }).click()

  const item = page.locator('li', { hasText: host })
  await expect(item).toBeVisible()
  await item.getByRole('button', { name: 'Pause', exact: true }).click()
  await expect(item.getByRole('button', { name: 'Resume', exact: true })).toBeVisible()

  await item.getByRole('button', { name: 'Remove', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Remove this webhook?' })
  await dialog.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(item).toHaveCount(0)
  expect(errors).toEqual([])
})
