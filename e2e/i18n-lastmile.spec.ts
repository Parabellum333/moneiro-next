import { test, expect } from '@playwright/test'

/**
 * Etapa 5A.1d — the final feature surfaces render behind LAZY namespaces split from
 * the (now removed) legacy monolith. These dev/e2e harnesses render the real page
 * shells without auth, proving both locales load their namespace chunk and render
 * real translations — no raw `ns:key` leaks — with no horizontal scroll. Runs at
 * every configured breakpoint (320…1440).
 */
const RAW_KEY = /\b(money|planning|debts|savings|receipts|reconciliation|documents|reports|ai|help|common|navigation|auth|onboarding|settings|errors|accessibility):[a-zA-Z]/

const PAGES = [
  { name: 'Documents', path: '/dev/documents' },
  { name: 'Receipts', path: '/dev/receipts' },
  { name: 'Reconciliation', path: '/dev/reconciliation' },
  { name: 'Reports', path: '/dev/reports' },
  { name: 'AI', path: '/dev/ai' },
  { name: 'Help', path: '/dev/help' },
] as const

for (const lang of ['ro', 'en'] as const) {
  for (const pageDef of PAGES) {
    test(`${pageDef.name} renders real ${lang.toUpperCase()} translations (no raw namespaced keys)`, async ({ page }, testInfo) => {
      await page.addInitScript((l) => localStorage.setItem('moneiro.language', l), lang)
      await page.goto(pageDef.path)

      await expect(page.getByRole('heading').first()).toBeVisible()
      const body = (await page.locator('body').innerText()).trim()
      expect(body.length).toBeGreaterThan(0)
      expect(body, `raw namespaced key leaked on ${pageDef.name} (${lang})`).not.toMatch(RAW_KEY)

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      )
      expect(overflow, `horizontal scroll on ${pageDef.name} at ${testInfo.project.name}`).toBe(false)
    })
  }
}

// The application (post-auth) namespaces must never be fetched on the sign-in page.
// auth/onboarding/settings are the auth-flow namespaces and MAY load here.
const APP_NS_CHUNK = /\/(money|planning|debts|savings|receipts|reconciliation|documents|reports|ai|help)-[A-Za-z0-9_-]+\.js/

test('sign-in loads no application-namespace chunk', async ({ page }) => {
  const requested: string[] = []
  page.on('request', (r) => requested.push(r.url()))
  await page.goto('/auth/sign-in')
  await expect(page.getByRole('heading').first()).toBeVisible()
  // give any stray lazy fetch a beat to appear
  await page.waitForTimeout(300)
  const leaked = requested.filter((u) => APP_NS_CHUNK.test(u))
  expect(leaked, `application namespace chunk fetched on sign-in:\n${leaked.join('\n')}`).toEqual([])
})
