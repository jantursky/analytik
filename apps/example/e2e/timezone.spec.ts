import { expect, test } from '@playwright/test'

// The viewer is as far from the site as a browser can be; the days asked for must still be the site's.
test.use({ timezoneId: 'Pacific/Kiritimati' })

test("a date range covers the site's days, and the picker names the site's zone", async ({ page }) => {
  const sites = page.waitForResponse((response) => response.url().endsWith('/sites'))
  const asked = page.waitForRequest((request) => request.url().includes('/overview?'))
  await page.goto('/?from=2026-01-05&to=2026-01-05#full')
  const list = (await (await sites).json()) as { timezone: string }[]
  const zone = list[0]!.timezone
  const from = new URL((await asked).url()).searchParams.get('from')!
  // Midnight on the site's clock.
  const hour = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit' })
  expect(hour.format(new Date(from))).toBe('00:00')
  await page.locator('.analytik-range-trigger').click()
  await expect(page.getByText(`Time zone: ${zone}`)).toBeVisible()
})
