import { expect, test, type Page } from '@playwright/test'

import { watchErrors } from './helpers'

// The views and interactions the demo's prompts and guided steps name, followed the way a visitor would.

test.use({ reducedMotion: 'reduce' })

const open = async (page: Page, address: string): Promise<string[]> => {
  const errors = watchErrors(page)
  await page.goto(address)
  return errors
}

test('goal targets show progress', async ({ page }) => {
  const errors = await open(page, '/?section=overview#full')
  const targets = page.getByRole('list', { name: 'Goal targets' })
  await expect(targets.getByRole('progressbar', { name: 'signup' })).toBeVisible()
  await expect(targets.getByRole('progressbar', { name: 'checkout' })).toBeVisible()
  expect(errors).toEqual([])
})

test('a goal filter lists its seeded properties', async ({ page }) => {
  const errors = await open(page, '/?section=events&range=30d&f.goal=signup#full')
  const values = page.getByRole('region', { name: /Properties of/ }).getByRole('listitem')
  await expect(values.filter({ hasText: /free|pro|team/ }).first()).toBeVisible()
  expect(errors).toEqual([])
})

test('the bots view has crawler requests', async ({ page }) => {
  const errors = await open(page, '/?section=bots&range=30d#full')
  await expect(page.locator('.analytik-view').getByText('GPTBot').first()).toBeVisible()
  expect(errors).toEqual([])
})

test('the data settings list the imported history, and removing it is refused', async ({ page }) => {
  await open(page, '/?section=settings&tab=data#full')
  const item = page.locator('.analytik-import-list li', { hasText: 'Umami' })
  await expect(item).toContainText('Visits')
  await item.getByRole('button', { name: 'Remove' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click()
  await expect(page.getByText(/This demo is read-only\. Removing an import/)).toBeVisible()
})

test('the changelog lists releases', async ({ page }) => {
  const errors = await open(page, '/?section=settings&tab=changelog#full')
  await expect(page.getByRole('heading', { name: /^\d+\.\d+\.\d+$/ }).first()).toBeVisible()
  expect(errors).toEqual([])
})

test('the seeded webhook is shown, and adding one says the demo is read-only', async ({ page }) => {
  await open(page, '/?section=settings&tab=payments#full')
  await expect(page.locator('li', { hasText: 'hooks.slack.com' })).toBeVisible()
  const form = page.locator('form.analytik-form', { has: page.getByRole('button', { name: 'Add webhook' }) })
  await form.getByLabel('Address', { exact: true }).fill('https://hooks.example.org/events')
  await form.getByRole('button', { name: 'Add webhook' }).click()
  await expect(page.getByText(/This demo is read-only\. An outgoing webhook/)).toBeVisible()
})

test.describe('guided steps', () => {
  const chart = (page: Page) => page.locator('.analytik-overview figure')

  test.beforeEach(async ({ page }) => {
    await page.goto('/#dashboard')
    await page.getByText('Guided steps').click()
    await expect(page.locator('[data-step]')).toHaveCount(5)
    await expect(chart(page).locator('.recharts-surface').first()).toBeVisible()
  })

  test('comparing draws the comparison line', async ({ page }) => {
    await page.getByRole('combobox', { name: 'Compare' }).click()
    await page.getByRole('option', { name: 'Previous period' }).click()
    await expect(chart(page).locator('.recharts-line-curve[stroke-dasharray="5 4"]').first()).toBeVisible()
  })

  test('applying a saved segment adds its filter', async ({ page }) => {
    await page.getByRole('button', { name: 'Segments' }).click()
    await page.getByRole('menuitem', { name: /Visitors from the US/ }).click()
    await expect(page.getByRole('group', { name: 'Active filters' })).toContainText('Country is United States')
  })

  test('a flag on the chart opens its note', async ({ page }) => {
    await chart(page).locator('.analytik-note-dot').first().click()
    await expect(page.getByRole('group', { name: 'Notes' })).toContainText(
      /Newsletter|Product Hunt launch|New pricing page/,
    )
  })

  test('the question mark lists the shortcuts', async ({ page }) => {
    await page.getByRole('button', { name: 'Overview', exact: true }).focus()
    await page.keyboard.press('?')
    await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible()
  })

  test('the shortcut opens the command palette', async ({ page }) => {
    await page.getByRole('button', { name: 'Overview', exact: true }).focus()
    await page.keyboard.press('ControlOrMeta+K')
    await expect(page.getByRole('dialog', { name: 'Command palette' })).toBeVisible()
  })
})

test('acquisition lists the searches of the linked property', async ({ page }) => {
  const errors = await open(page, '/?section=sources&range=30d#full')
  const report = page.getByRole('region', { name: 'Search keywords' })
  await expect(report.getByRole('cell', { name: 'privacy friendly analytics' })).toBeVisible()
  expect(errors).toEqual([])
})

test('the Search Console settings show the linked property, and disconnecting is refused', async ({ page }) => {
  await open(page, '/?section=settings&tab=search#full')
  await expect(page.getByText('sc-domain:demo.analytik.dev')).toBeVisible()
  await page.getByRole('button', { name: 'Disconnect' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Disconnect' }).click()
  await expect(page.getByText(/This demo is read-only\. Disconnecting/)).toBeVisible()
})

test('the alert settings show the seeded rule', async ({ page }) => {
  const errors = await open(page, '/?section=settings&tab=alerts#full')
  await expect(page.getByRole('spinbutton', { name: 'Percent' })).toHaveValue('50')
  expect(errors).toEqual([])
})
