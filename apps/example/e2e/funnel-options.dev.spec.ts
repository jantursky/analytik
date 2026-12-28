import { expect, test } from '@playwright/test'

import { watchErrors } from './helpers'

// Runs against the dev server, where writes are allowed (see playwright.config.ts). Removes what it adds.

test('creates a funnel, edits it, compares it and deletes it', async ({ page }) => {
  const errors = watchErrors(page)
  const name = `Funnel ${Date.now()}`
  await page.goto('/?section=funnels&range=7d#full')

  const create = page.locator('form.analytik-form', { hasText: 'Create funnel' })
  await create.getByLabel('Funnel name').fill(name)
  const paths = create.getByLabel('Path (trailing * matches a prefix)')
  await paths.first().pressSequentially('/pri')
  await page.getByRole('option', { name: '/pricing', exact: true }).click()
  await expect(paths.first()).toHaveValue('/pricing')
  await paths.nth(1).fill('/')
  // Leaving the input closes its suggestions.
  await paths.nth(1).press('Tab')
  await create.getByRole('button', { name: 'Create funnel' }).click()

  await expect(page.getByRole('heading', { level: 2, name })).toBeVisible()
  const steps = page.getByRole('list', { name: `${name} steps` })
  await expect(steps.getByText('1. /pricing')).toBeVisible()

  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  const edit = page.locator('form.analytik-form', { hasText: 'Save funnel' })
  await edit.getByLabel('Path (trailing * matches a prefix)').nth(1).fill('/*')
  await page.keyboard.press('Tab')
  await edit.getByRole('switch', { name: /Strict order/ }).click()
  await edit.getByRole('button', { name: 'Save funnel' }).click()
  await expect(steps.getByText('2. /*')).toBeVisible()

  await page.goto(`${page.url().replace('#full', '')}&compare=previous#full`)
  const card = page.locator('.analytik-card', { has: page.getByRole('heading', { level: 2, name }) })
  // The address keeps the section; the newest funnel is chosen again from the list.
  const chosen = page.getByRole('combobox', { name: 'Funnel', exact: true })
  await chosen.click()
  await page.getByRole('option', { name }).click()
  await expect(card.getByText(/^before: /).first()).toBeVisible()

  await card.getByRole('button', { name: 'Delete', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete funnel' }).click()
  await expect(page.getByRole('heading', { level: 2, name })).toHaveCount(0)
  expect(errors).toEqual([])
})
