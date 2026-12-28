import { expect, type Page, test } from '@playwright/test'

const pick = async (page: Page, select: string, option: string) => {
  await page.getByRole('combobox', { name: select, exact: true }).click()
  await page.getByRole('option', { name: option, exact: true }).click()
}

test('a filter that excludes a channel is built, edited and removed in the dashboard', async ({ page }) => {
  await page.goto('/#full')
  await expect(page.locator('.analytik').getByText('Visitors').first()).toBeVisible()
  await page.getByRole('button', { name: 'Add filter' }).click()
  const editor = page.getByRole('dialog', { name: 'Add filter' })
  await pick(page, 'Dimension', 'Channel')
  await pick(page, 'Condition', 'is not')
  await editor.getByRole('checkbox', { name: 'Direct' }).check()
  await editor.getByRole('button', { name: 'Apply' }).click()
  const chips = page.getByRole('group', { name: 'Active filters' })
  await expect(chips.getByRole('button', { name: 'Channel is not Direct', exact: true })).toBeVisible()
  await expect(page).toHaveURL(/f\.channel=(!|%21)Direct/)

  await chips.getByRole('button', { name: 'Channel is not Direct', exact: true }).click()
  await pick(page, 'Condition', 'is')
  await page.getByRole('dialog', { name: 'Edit filter' }).getByRole('button', { name: 'Apply' }).click()
  await expect(chips.getByRole('button', { name: 'Channel is Direct', exact: true })).toBeVisible()
  await expect(chips.locator('.analytik-chip')).toHaveCount(1)

  // With the keyboard: the only filter goes, and focus lands on the button that adds one.
  await chips.getByRole('button', { name: 'Remove filter Channel is Direct' }).press('Enter')
  await expect(page.getByRole('button', { name: 'Add filter' })).toBeFocused()
})
