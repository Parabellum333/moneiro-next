import { test } from '@playwright/test'

const PHONES = ['phone-390', 'phone-320']

/**
 * Normal viewport screenshots (not fullPage) of "Today". For phones we also
 * capture the view after scrolling fully down, to prove the fixed bottom bar
 * never blocks the last element.
 */
test('capture Today', async ({ page }, testInfo) => {
  const name = testInfo.project.name
  await page.goto('/app/today')
  await page.getByRole('heading', { level: 1 }).waitFor()

  await page.screenshot({ path: `screenshots/today-${name}-top.png` })

  if (PHONES.includes(name)) {
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    await page.waitForTimeout(200)
    await page.screenshot({ path: `screenshots/today-${name}-bottom.png` })
  }
})
