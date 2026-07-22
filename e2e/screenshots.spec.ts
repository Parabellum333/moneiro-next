import { test } from '@playwright/test'

/** Captures a full-page screenshot of "Today" per configured viewport. */
test('capture Today', async ({ page }, testInfo) => {
  await page.goto('/app/today')
  await page.getByRole('heading', { level: 1 }).waitFor()
  await page.screenshot({
    path: `screenshots/today-${testInfo.project.name}.png`,
    fullPage: true,
  })
})
