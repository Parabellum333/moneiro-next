import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { createHash } from 'node:crypto'

/**
 * F-03 (mitigated on the Supabase Free plan — see docs/security.md): sign-up
 * gates a new password behind the HIBP Pwned Passwords check before ever
 * calling Supabase Auth. The HIBP endpoint and the (placeholder, per
 * playwright.config.ts) Supabase Auth endpoint are both intercepted here —
 * no live network call to either service. Runs across every configured
 * viewport, which already spans 320px through 1440px.
 */

function sha1Upper(value: string): string {
  return createHash('sha1').update(value, 'utf8').digest('hex').toUpperCase()
}

const HIBP_PATTERN = 'https://api.pwnedpasswords.com/**'
const SUPABASE_PATTERN = 'https://placeholder.supabase.co/**'
// A syntactically valid, 35-hex-char padding suffix that never equals the
// real target suffix in these tests.
const PADDING_SUFFIX = 'B'.repeat(35)

type HibpMode = 'compromised' | 'safe' | 'unavailable'

async function mockHibp(page: Page, password: string, mode: HibpMode) {
  const suffix = sha1Upper(password).slice(5)
  await page.route(HIBP_PATTERN, async (route) => {
    if (mode === 'unavailable') {
      await route.fulfill({ status: 503, body: 'service unavailable' })
      return
    }
    const body =
      mode === 'compromised'
        ? `${suffix}:7\r\n${PADDING_SUFFIX}:1\r\n`
        : `${PADDING_SUFFIX}:1\r\n`
    await route.fulfill({ status: 200, headers: { 'content-type': 'text/plain' }, body })
  })
}

/** Intercepts Supabase Auth so no real call ever leaves the test; returns a hit counter. */
async function mockSupabaseAuth(page: Page) {
  let hits = 0
  await page.route(SUPABASE_PATTERN, async (route) => {
    hits++
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        user: { id: '00000000-0000-0000-0000-000000000000', email: 'e2e@example.test' },
        session: null,
      }),
    })
  })
  return { count: () => hits }
}

async function fillAndSubmitSignUp(page: Page, password: string, submitLabel: string) {
  await page.locator('input[type="email"]').fill(`e2e-${Math.random().toString(36).slice(2)}@example.test`)
  const passwords = page.locator('input[type="password"]')
  await passwords.nth(0).fill(password)
  await passwords.nth(1).fill(password)
  await page.getByRole('button', { name: submitLabel }).click()
}

const COPY = {
  ro: {
    submit: 'Creează contul',
    pwned: 'Această parolă a apărut într-o breșă de date. Alege una diferită.',
    unavailable: 'Nu am putut verifica parola. Încearcă din nou.',
    passwordHint:
      'Folosește 8–72 de caractere, cu cel puțin o literă mică, o literă mare, o cifră și un simbol.',
  },
  en: {
    submit: 'Create account',
    pwned: 'This password has appeared in a data breach. Choose a different one.',
    unavailable: "We couldn't verify this password. Please try again.",
    passwordHint:
      'Use 8–72 characters with at least one lowercase letter, one uppercase letter, one number, and one symbol.',
  },
} as const

for (const lang of ['ro', 'en'] as const) {
  const copy = COPY[lang]

  test.describe(`password security (${lang.toUpperCase()})`, () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript((l) => localStorage.setItem('moneiro.language', l), lang)
    })

    test('a compromised password blocks sign-up and never reaches Supabase Auth', async ({ page }) => {
      const password = `Compromised-${lang}-Pw-1!`
      await mockHibp(page, password, 'compromised')
      const supabase = await mockSupabaseAuth(page)
      await page.goto('/auth/sign-up')

      await fillAndSubmitSignUp(page, password, copy.submit)

      await expect(page.getByRole('alert')).toHaveText(copy.pwned)
      expect(supabase.count()).toBe(0)
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      )
      expect(overflow).toBe(false)
    })

    test('a safe password proceeds to Supabase Auth exactly once', async ({ page }) => {
      const password = `Safe-${lang}-Unbreached-Pw-1!`
      await mockHibp(page, password, 'safe')
      const supabase = await mockSupabaseAuth(page)
      await page.goto('/auth/sign-up')

      await fillAndSubmitSignUp(page, password, copy.submit)

      await expect(page).toHaveURL(/\/auth\/verify-email$/)
      expect(supabase.count()).toBe(1)
    })

    test('an unavailable HIBP service blocks sign-up and never reaches Supabase Auth', async ({ page }) => {
      const password = `Unavailable-${lang}-Pw-1!`
      await mockHibp(page, password, 'unavailable')
      const supabase = await mockSupabaseAuth(page)
      await page.goto('/auth/sign-up')

      await fillAndSubmitSignUp(page, password, copy.submit)

      await expect(page.getByRole('alert')).toHaveText(copy.unavailable)
      expect(supabase.count()).toBe(0)
    })

    // Security Gate 5S.4b.1 — the new-password complexity policy's requirements
    // must be visible, complete, and non-truncated before submit, at every
    // configured viewport (this file runs across all of playwright.config.ts's
    // projects, 320px through 1440px).
    test('shows the password requirements hint, fully visible with no horizontal scroll', async ({ page }) => {
      await page.goto('/auth/sign-up')

      const hint = page.getByText(copy.passwordHint, { exact: true })
      await expect(hint).toBeVisible()

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      )
      expect(overflow).toBe(false)
    })
  })
}
