import { expect, test } from '@playwright/test'

const PUBLIC_AND_AUTH_DEEP_LINKS = [
  '/',
  '/pricing',
  '/security',
  '/contact',
  '/privacy',
  '/terms',
  '/refund',
  '/auth/sign-in',
  '/auth/sign-up',
  '/auth/forgot-password',
  '/auth/verify-email',
  '/auth/reset-password',
] as const

const PROTECTED_DEEP_LINKS = [
  '/app',
  '/app/today',
  '/app/money',
  '/app/money/converter',
  '/app/money/categories',
  '/app/money/statements',
  '/app/money/statements/import',
  '/app/money/statements/import-gate-33',
  '/app/money/account-gate-33?tab=activity#transaction-2',
  '/app/money/account-gate-33/reconcile',
  '/app/plans',
  '/app/plans/debt/account-gate-33',
  '/app/plans/goals/goal-gate-33',
  '/app/documents',
  '/app/reports',
  '/app/ai',
  '/app/settings',
  '/app/help',
] as const

test.describe('Gate 33 route, deep-link, refresh and back contracts', () => {
  test('every public and auth surface survives a direct deep link and refresh', async ({
    page,
  }) => {
    for (const path of PUBLIC_AND_AUTH_DEEP_LINKS) {
      await page.goto(path)
      expect(new URL(page.url()).pathname).toBe(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

      await page.reload()
      expect(new URL(page.url()).pathname).toBe(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    }
  })

  test('every application and detail deep link preserves its destination through sign-in and refresh', async ({
    page,
  }) => {
    for (const path of PROTECTED_DEEP_LINKS) {
      await page.goto(path)
      await expect(page).toHaveURL(/\/auth\/sign-in$/)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      expect(
        await page.evaluate(() => history.state?.usr?.returnTo),
        `returnTo for ${path}`,
      ).toBe(path)

      await page.reload()
      await expect(page).toHaveURL(/\/auth\/sign-in$/)
      expect(
        await page.evaluate(() => history.state?.usr?.returnTo),
        `returnTo after refresh for ${path}`,
      ).toBe(path)
    }
  })

  test('the global 404 survives refresh, has a semantic Home link and keeps normal Back behavior', async ({
    page,
  }) => {
    const missing = '/gate-33-route-that-does-not-exist?source=deep-link#proof'
    await page.goto(missing)
    expect(`${new URL(page.url()).pathname}${new URL(page.url()).search}${new URL(page.url()).hash}`).toBe(
      missing,
    )

    const home = page.locator('a[href="/"]')
    await expect(home).toBeVisible()
    await expect(page.getByRole('button')).toHaveCount(0)

    await page.reload()
    await expect(home).toBeVisible()
    await home.click()
    await expect(page).toHaveURL(/\/$/)
    await page.goBack()
    expect(new URL(page.url()).pathname).toBe('/gate-33-route-that-does-not-exist')
  })

  test('guard redirects replace only the protected entry, so Back returns to the prior real page', async ({
    page,
  }) => {
    await page.goto('/pricing')
    await page.goto('/app/reports')
    await expect(page).toHaveURL(/\/auth\/sign-in$/)

    await page.goBack()
    await expect(page).toHaveURL(/\/pricing$/)
  })
})
