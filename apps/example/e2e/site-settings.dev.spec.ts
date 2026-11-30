import { expect, test } from '@playwright/test'

import { watchErrors } from './helpers'

// Runs against the dev server, where writes are allowed (see playwright.config.ts). Puts the name back afterwards.

test('renames the site, sees the new name saved, and restores the old one', async ({ page, request }) => {
  const errors = watchErrors(page)
  const nameOnServer = async () => ((await (await request.get('/api/sites/demo')).json()) as { name: string }).name
  const original = await nameOnServer()
  const renamed = `Renamed by e2e ${Date.now()}`

  const rename = async (to: string) => {
    await page.goto('/#dashboard')
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    await page.getByLabel('Name', { exact: true }).fill(to)
    await page.getByRole('button', { name: 'Save', exact: true }).first().click()
  }

  try {
    await rename(renamed)
    await expect.poll(nameOnServer).toBe(renamed)
  } finally {
    await rename(original)
    await expect.poll(nameOnServer).toBe(original)
  }
  expect(errors).toEqual([])
})
