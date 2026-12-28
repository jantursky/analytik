import { expect, test } from '@playwright/test'

import { watchErrors } from './helpers'

test('the theme switch sets each choice and keeps it over a reload', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/')
  const root = page.locator('html')
  await expect(page.getByRole('button', { name: 'System theme' })).toHaveAttribute('aria-pressed', 'true')

  for (const theme of ['dark', 'light']) {
    const button = page.getByRole('button', { name: `${theme === 'dark' ? 'Dark' : 'Light'} theme` })
    await button.click()
    // Reloading while the dashboard still loads its chunks makes Firefox and WebKit report the aborted imports.
    await page.waitForLoadState('networkidle')
    await page.reload()
    await expect(root).toHaveAttribute('data-theme', theme)
    await expect(button).toHaveAttribute('aria-pressed', 'true')
  }

  await page.getByRole('button', { name: 'System theme' }).click()
  await expect(root).not.toHaveAttribute('data-theme')
  expect(errors).toEqual([])
})

test('the header links to GitHub and npm and keeps every control on one row of a narrow phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 })
  await page.goto('/')
  const github = page.getByRole('link', { name: 'Analytik on GitHub' })
  await expect(github).toHaveAttribute('href', 'https://github.com/jantursky/analytik')
  await expect(page.getByRole('link', { name: 'Analytik on npm' })).toBeVisible()
  const brand = await page.locator('.brand img').boundingBox()
  const actions = await page.locator('.header__actions').boundingBox()
  expect(Math.abs((brand?.y ?? 0) - (actions?.y ?? 100))).toBeLessThan(10)
})

test('the pills copy the install command and the prompt', async ({ page }) => {
  // Reading the real clipboard needs permissions that differ per browser, so the write is recorded instead.
  await page.addInitScript(() => {
    navigator.clipboard.writeText = (text) => {
      document.documentElement.dataset.copiedText = text
      return Promise.resolve()
    }
  })
  await page.goto('/')
  const root = page.locator('html')
  await page.getByRole('button', { name: 'npm install analytik hono, copy' }).click()
  await expect(root).toHaveAttribute('data-copied-text', 'npm install analytik hono')
  await expect(page.getByRole('status').filter({ hasText: 'Copied' })).toBeAttached()
  await page.getByRole('button', { name: 'Copy prompt for AI' }).click()
  await expect(root).toHaveAttribute('data-copied-text', /^Read https:\/\/analytik\.vercel\.app\/llms\.txt and add /)
})

test('the privacy mode is in the address', async ({ page }) => {
  await page.goto('/?mode=persistent#privacy')
  await expect(page.getByRole('button', { name: 'Persistent' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Enriched' }).click()
  await expect(page).toHaveURL(/\?mode=enriched#privacy$/)
})

test('search engines and agents get the page, its metadata and llms.txt without JavaScript', async ({ request }) => {
  const html = await (await request.get('/')).text()
  expect(html).toContain('<link rel="canonical" href="https://analytik.vercel.app/"')
  expect(html).toContain('property="og:image" content="https://analytik.vercel.app/og.png"')
  expect(html).toContain('"@type":"SoftwareSourceCode"')
  expect(html).toContain('npm install analytik hono')

  const llms = await request.get('/llms.txt')
  expect(llms.headers()['content-type']).toContain('text/plain')
  const text = await llms.text()
  expect(text).toContain('createAnalytik(')
  expect(text).toContain('`enriched`')
  expect(text).toContain('https://analytik-docs.vercel.app/llms-full.txt')

  expect(await (await request.get('/robots.txt')).text()).toContain('Sitemap: https://analytik.vercel.app/sitemap.xml')
  expect(await (await request.get('/sitemap.xml')).text()).toContain('<loc>https://analytik.vercel.app/</loc>')
  expect((await request.get('/og.png')).ok()).toBe(true)
  expect((await request.get('/favicon.ico')).ok()).toBe(true)
})
