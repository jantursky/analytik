import { expect, test } from '@playwright/test'

import { watchErrors } from './helpers'

// Numbers count up as they appear; without motion they read as their final value at once.
test.use({ reducedMotion: 'reduce' })

test('comparing with the previous period puts the choice in the address and shows changes', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/#full')
  await expect(page.locator('.analytik').getByText('Visitors').first()).toBeVisible()

  await page.getByRole('combobox', { name: 'Compare' }).click()
  await page.getByRole('option', { name: 'Previous period' }).click()
  await expect(page).toHaveURL(/compare=previous/)
  await expect(page.locator('.analytik-delta').first()).toBeVisible()

  await page.getByRole('combobox', { name: 'Compare' }).click()
  await page.getByRole('option', { name: 'No comparison' }).click()
  await expect(page).not.toHaveURL(/compare=/)
  expect(errors).toEqual([])
})

test('a click on a breakdown row adds a filter chip that can be removed', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/#full')
  const row = page.getByRole('button', { name: /, filter by this$/ }).first()
  await expect(row).toBeVisible()
  await row.click()

  const filters = page.getByRole('group', { name: 'Active filters' })
  await expect(filters).toBeVisible()
  await expect(page).toHaveURL(/[?&]f\./)
  await filters.getByRole('button', { name: /^Remove filter/ }).click()
  await expect(filters.getByRole('button', { name: /^Remove filter/ })).toHaveCount(0)
  await expect(page).not.toHaveURL(/[?&]f\./)
  expect(errors).toEqual([])
})

test('an excluding filter in the address shows as a chip and takes the visits out', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/?section=overview&range=30d#full')
  // The summary's own number: a list further down may load before it.
  const visitors = page.locator('.analytik-overview .analytik-stat-value').first()
  await expect(visitors).toBeVisible()
  const all = Number((await visitors.innerText()).replace(/,/g, ''))

  // Let the first page finish loading its lazy chunks, or the next navigation cancels them and reports an import error.
  await page.waitForLoadState('networkidle')
  await page.goto('/?section=overview&range=30d&f.channel=!Direct#full')
  const filters = page.getByRole('group', { name: 'Active filters' })
  await expect(filters).toBeVisible()
  await expect(filters.getByText(/Direct/)).toBeVisible()
  await expect(page).toHaveURL(/f\.channel=(!|%21)Direct/)
  await expect.poll(async () => Number((await visitors.innerText()).replace(/,/g, ''))).toBeLessThan(all)

  await filters.getByRole('button', { name: /^Remove filter/ }).click()
  await expect(filters.getByRole('button', { name: /^Remove filter/ })).toHaveCount(0)
  expect(errors).toEqual([])
})

test('a contains filter in the address narrows the visits to the ones that match', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/?section=overview&range=30d#full')
  // The summary's own number: a list further down may load before it.
  const visitors = page.locator('.analytik-overview .analytik-stat-value').first()
  await expect(visitors).toBeVisible()
  const all = Number((await visitors.innerText()).replace(/,/g, ''))

  // Let the first page finish loading its lazy chunks, or the next navigation cancels them and reports an import error.
  await page.waitForLoadState('networkidle')
  await page.goto('/?section=overview&range=30d&f.source=*oogl*#full')
  await expect(page.getByRole('group', { name: 'Active filters' }).getByText(/oogl/)).toBeVisible()
  await expect.poll(async () => Number((await visitors.innerText()).replace(/,/g, ''))).toBeLessThan(all)
  await expect(visitors).not.toHaveText('0')
  expect(errors).toEqual([])
})
