import { expect, test } from '@playwright/test'

import { watchErrors } from './helpers'

// Runs against the dev server, where writes are allowed (see playwright.config.ts). Removes what it adds.

test('creates a link locked to a page and opens the dashboard it gives', async ({ page, context }) => {
  const errors = watchErrors(page)
  const label = `Locked ${Date.now()}`
  await page.goto('/?section=settings&tab=sharing#full')
  const form = page.locator('form.analytik-form', { hasText: 'Limit to a filter' })
  await form.getByRole('textbox', { name: /^Name/ }).fill(label)
  await form.getByRole('button', { name: 'Add filter' }).click()
  const editor = page.locator('.analytik-filter-form')
  await editor.getByLabel('Value').fill('/pricing')
  await editor.getByRole('button', { name: 'Apply' }).click()
  await form.getByRole('button', { name: 'Create link' }).click()
  const address = await page.getByRole('textbox', { name: 'Share link', exact: true }).inputValue()

  const item = page.locator('.analytik-share-list li', { hasText: label })
  await expect(item).toContainText('Limited to:')

  const viewer = await context.newPage()
  await viewer.goto(`${address}#full`)
  await expect(viewer.getByRole('note').filter({ hasText: 'Limited to:' })).toBeVisible()
  const nav = viewer.getByRole('navigation', { name: 'Dashboard' })
  await expect(nav.getByRole('button', { name: 'Overview' })).toBeVisible()
  await expect(nav.getByRole('button', { name: 'Bots' })).toHaveCount(0)
  await viewer.close()

  await item.getByRole('button', { name: 'Revoke' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Revoke link' }).click()
  expect(errors).toEqual([])
})
