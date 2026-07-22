import { test, expect } from '@playwright/test'

/**
 * Responsive checks for the first reachable screen (sign-in). A new visitor is
 * routed here by the auth guards. The key invariant is no horizontal scroll at
 * any breakpoint (notably 320px) and a usable, centered form.
 */
test.describe('auth responsive', () => {
  test('renders sign-in with no horizontal overflow', async ({ page }, testInfo) => {
    await page.goto('/auth/sign-in')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.getByRole('button', { name: /Autentifică|Sign in/ })).toBeVisible()

    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth,
    )
    expect(overflow, `no horizontal scroll on ${testInfo.project.name}`).toBe(
      false,
    )
  })

  test('protected routes redirect an unauthenticated visitor to sign-in', async ({
    page,
  }) => {
    await page.goto('/app/today')
    await expect(page).toHaveURL(/\/auth\/sign-in$/)
  })

  test('the sign-in submit control meets the 44px touch target', async ({
    page,
  }) => {
    await page.goto('/auth/sign-in')
    const submit = page.getByRole('button', { name: /Autentifică|Sign in/ })
    const box = await submit.boundingBox()
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44)
  })
})
