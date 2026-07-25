import { test, expect } from '@playwright/test'

/**
 * Etapa 5A.1b — the sign-in entry uses the LAZY `auth` namespace behind a
 * Suspense boundary. This checks that both RO and EN render real translations
 * (no raw `ns:key` leaks) with no horizontal scroll — proof the lazy namespaces
 * load and resolve at runtime.
 */
const RAW_KEY = /\b(common|navigation|auth|onboarding|settings|errors|accessibility):[a-zA-Z]/

for (const lang of ['ro', 'en'] as const) {
  test(`sign-in renders real ${lang.toUpperCase()} translations (no raw namespaced keys)`, async ({ page }) => {
    await page.addInitScript((l) => localStorage.setItem('moneiro.language', l), lang)
    await page.goto('/auth/sign-in')

    // The auth namespace has loaded and resolved (a heading is visible).
    await expect(page.getByRole('heading').first()).toBeVisible()
    const body = (await page.locator('body').innerText()).trim()
    expect(body.length).toBeGreaterThan(0)
    expect(body, `raw namespaced key leaked in ${lang}`).not.toMatch(RAW_KEY)

    // No horizontal scroll at the active viewport.
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)
    expect(overflow).toBe(false)
  })
}
