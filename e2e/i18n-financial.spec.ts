import { test, expect } from '@playwright/test'

/**
 * Etapa 5A.1c — the Money and Plans surfaces render behind the LAZY financial
 * namespaces (money / planning) split from the legacy monolith. These dev/e2e
 * harnesses render the real page shells without auth, proving both locales load
 * their namespace chunk and render real translations — no raw `ns:key` leaks —
 * with no horizontal scroll. Runs at every configured breakpoint (320…1440).
 */
const RAW_KEY = /\b(money|planning|debts|savings|common|navigation|auth|onboarding|settings|errors|accessibility):[a-zA-Z]/

const PAGES = [
  { name: 'Money', path: '/dev/money' },
  { name: 'Plans', path: '/dev/plans' },
] as const

for (const lang of ['ro', 'en'] as const) {
  for (const pageDef of PAGES) {
    test(`${pageDef.name} renders real ${lang.toUpperCase()} translations (no raw namespaced keys)`, async ({ page }, testInfo) => {
      await page.addInitScript((l) => localStorage.setItem('moneiro.language', l), lang)
      await page.goto(pageDef.path)

      // The lazy namespace has loaded and resolved (a heading is visible).
      await expect(page.getByRole('heading').first()).toBeVisible()
      const body = (await page.locator('body').innerText()).trim()
      expect(body.length).toBeGreaterThan(0)
      expect(body, `raw namespaced key leaked on ${pageDef.name} (${lang})`).not.toMatch(RAW_KEY)

      // No horizontal scroll at the active viewport.
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      )
      expect(overflow, `horizontal scroll on ${pageDef.name} at ${testInfo.project.name}`).toBe(false)
    })
  }
}
