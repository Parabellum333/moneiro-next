import { test } from '@playwright/test'

/** Normal viewport screenshots of the sign-in screen per configured viewport. */
test('capture sign-in', async ({ page }, testInfo) => {
  await page.goto('/auth/sign-in')
  await page.getByRole('heading', { level: 1 }).waitFor()
  await page.getByRole('button', { name: /Autentifică|Sign in/ }).waitFor()
  await page.screenshot({ path: `screenshots/sign-in-${testInfo.project.name}.png` })
})
