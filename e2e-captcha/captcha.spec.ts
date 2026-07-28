import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'

/**
 * Security Gate 5S.3a — Turnstile CAPTCHA E2E, run only via
 * `npm run test:e2e:captcha` (playwright.captcha.config.ts, a separate
 * CAPTCHA-enabled build). No real network call to Cloudflare or Supabase Auth
 * is ever made: the Turnstile script is fully intercepted and replaced with a
 * local mock, and Supabase Auth is intercepted the same way as in
 * e2e/password-security.spec.ts.
 */

const SUPABASE_PATTERN = 'https://placeholder.supabase.co/**'
const TURNSTILE_SCRIPT_PATTERN =
  'https://challenges.cloudflare.com/turnstile/v0/api.js**'

const MOCK_TURNSTILE_SCRIPT = `
(function () {
  window.__turnstileResetCount = 0;
  window.__turnstileWidgets = {};
  window.turnstile = {
    render: function (container, options) {
      var id = 'w' + Object.keys(window.__turnstileWidgets).length;
      window.__turnstileWidgets[id] = options;
      var el = typeof container === 'string' ? document.querySelector(container) : container;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('data-testid', 'mock-turnstile-solve');
      btn.textContent = 'Solve CAPTCHA (mock)';
      btn.style.minHeight = '44px';
      btn.style.minWidth = '44px';
      btn.onclick = function () { options.callback(id + '-mock-token'); };
      el.appendChild(btn);
      return id;
    },
    reset: function () { window.__turnstileResetCount++; },
    remove: function (id) { delete window.__turnstileWidgets[id]; },
  };
})();
`

async function stubTurnstile(page: Page) {
  await page.route(TURNSTILE_SCRIPT_PATTERN, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/javascript',
      body: MOCK_TURNSTILE_SCRIPT,
    })
  })
}

async function mockSupabaseAuth(page: Page) {
  let hits = 0
  await page.route(SUPABASE_PATTERN, async (route) => {
    hits++
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        user: {
          id: '00000000-0000-0000-0000-000000000000',
          email: 'e2e@example.test',
        },
        session: null,
      }),
    })
  })
  return { count: () => hits }
}

function uniqueEmail(): string {
  return `e2e-${Math.random().toString(36).slice(2)}@example.test`
}

async function solveCaptcha(page: Page) {
  await page.getByTestId('mock-turnstile-solve').click()
}

const COPY = {
  ro: {
    signInSubmit: 'Autentifică-te',
    signUpSubmit: 'Creează contul',
    forgotSubmit: 'Trimite linkul',
    resendSubmit: 'Retrimite emailul',
    captchaRequired: 'Te rugăm să completezi verificarea.',
  },
  en: {
    signInSubmit: 'Sign in',
    signUpSubmit: 'Create account',
    forgotSubmit: 'Send the link',
    resendSubmit: 'Resend email',
    captchaRequired: 'Please complete the verification challenge.',
  },
} as const

for (const lang of ['ro', 'en'] as const) {
  const copy = COPY[lang]

  test.describe(`Turnstile CAPTCHA (${lang.toUpperCase()})`, () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript(
        (l) => localStorage.setItem('moneiro.language', l),
        lang,
      )
      await stubTurnstile(page)
    })

    test('sign-in: blocked without solving, proceeds with a token, widget resets after the attempt', async ({
      page,
    }) => {
      const supabase = await mockSupabaseAuth(page)
      await page.goto('/auth/sign-in')
      await expect(page.getByTestId('mock-turnstile-solve')).toBeVisible()

      await page.locator('input[type="email"]').fill(uniqueEmail())
      await page.locator('input[type="password"]').fill('WhateverExistingPassword1')
      await page.getByRole('button', { name: copy.signInSubmit }).click()

      await expect(page.getByRole('alert')).toHaveText(copy.captchaRequired)
      expect(supabase.count()).toBe(0)

      await solveCaptcha(page)
      await page.getByRole('button', { name: copy.signInSubmit }).click()

      await expect.poll(() => supabase.count()).toBe(1)
      await expect
        .poll(() => page.evaluate(() => window.__turnstileResetCount))
        .toBe(1)
    })

    test('sign-up: blocked without solving, proceeds with a token, widget resets after the attempt', async ({
      page,
    }) => {
      const supabase = await mockSupabaseAuth(page)
      await page.goto('/auth/sign-up')
      await expect(page.getByTestId('mock-turnstile-solve')).toBeVisible()

      const password = 'SafeUnbreachedPassword1!'
      await page.locator('input[type="email"]').fill(uniqueEmail())
      const passwordFields = page.locator('input[type="password"]')
      await passwordFields.nth(0).fill(password)
      await passwordFields.nth(1).fill(password)
      await page.getByRole('button', { name: copy.signUpSubmit }).click()

      await expect(page.getByRole('alert')).toHaveText(copy.captchaRequired)
      expect(supabase.count()).toBe(0)

      await solveCaptcha(page)
      await page.getByRole('button', { name: copy.signUpSubmit }).click()

      await expect.poll(() => supabase.count()).toBe(1)
      await expect
        .poll(() => page.evaluate(() => window.__turnstileResetCount))
        .toBe(1)
    })

    // Security Gate 5S.7b — verification resend, reached the same way a real
    // user would: right after sign-up, on /auth/verify-email with the email
    // carried through React Router state. A fresh widget mounts there (the
    // sign-up widget already reset once, per the test above).
    test('verification resend: blocked without solving, proceeds with a token, widget resets after the attempt', async ({
      page,
    }) => {
      const supabase = await mockSupabaseAuth(page)
      await page.goto('/auth/sign-up')
      const password = 'SafeUnbreachedPassword1!'
      await page.locator('input[type="email"]').fill(uniqueEmail())
      const passwordFields = page.locator('input[type="password"]')
      await passwordFields.nth(0).fill(password)
      await passwordFields.nth(1).fill(password)
      await solveCaptcha(page)
      await page.getByRole('button', { name: copy.signUpSubmit }).click()
      await expect.poll(() => supabase.count()).toBe(1)

      await expect(page.getByTestId('mock-turnstile-solve')).toBeVisible()
      await page.getByRole('button', { name: copy.resendSubmit }).click()

      await expect(page.getByText(copy.captchaRequired)).toBeVisible()
      expect(supabase.count()).toBe(1) // resend never reached Supabase

      await solveCaptcha(page)
      await page.getByRole('button', { name: copy.resendSubmit }).click()

      await expect.poll(() => supabase.count()).toBe(2)
      await expect
        .poll(() => page.evaluate(() => window.__turnstileResetCount))
        .toBe(2)
    })

    test('forgot password: blocked without solving, proceeds with a token, widget resets after the attempt', async ({
      page,
    }) => {
      const supabase = await mockSupabaseAuth(page)
      await page.goto('/auth/forgot-password')
      await expect(page.getByTestId('mock-turnstile-solve')).toBeVisible()

      await page.locator('input[type="email"]').fill(uniqueEmail())
      await page.getByRole('button', { name: copy.forgotSubmit }).click()

      await expect(page.getByRole('alert')).toHaveText(copy.captchaRequired)
      expect(supabase.count()).toBe(0)

      await solveCaptcha(page)
      await page.getByRole('button', { name: copy.forgotSubmit }).click()

      await expect.poll(() => supabase.count()).toBe(1)
      await expect
        .poll(() => page.evaluate(() => window.__turnstileResetCount))
        .toBe(1)
      // Always the same neutral confirmation, regardless of whether the address exists.
      await expect(
        page.getByRole('button', { name: copy.forgotSubmit }),
      ).not.toBeVisible()
    })

    test('an expired challenge shows a message and requires solving again before submission', async ({
      page,
    }) => {
      const supabase = await mockSupabaseAuth(page)
      await page.goto('/auth/sign-in')
      await solveCaptcha(page)

      // Simulate Turnstile's own expiry — fires the widget's expired-callback.
      await page.evaluate(() => {
        const widgets = window.__turnstileWidgets as Record<
          string,
          { 'expired-callback': () => void }
        >
        Object.values(widgets)[0]?.['expired-callback']()
      })

      await page.locator('input[type="email"]').fill(uniqueEmail())
      await page.locator('input[type="password"]').fill('WhateverExistingPassword1')
      await page.getByRole('button', { name: copy.signInSubmit }).click()

      await expect(page.getByRole('alert')).toHaveText(copy.captchaRequired)
      expect(supabase.count()).toBe(0)
    })

    test('no horizontal scroll and the CAPTCHA control stays inside the viewport', async ({
      page,
    }) => {
      await page.goto('/auth/sign-up')
      await expect(page.getByTestId('mock-turnstile-solve')).toBeVisible()

      const overflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth >
          document.documentElement.clientWidth,
      )
      expect(overflow).toBe(false)

      const box = await page.getByTestId('mock-turnstile-solve').boundingBox()
      const viewport = page.viewportSize()
      expect(box).not.toBeNull()
      if (box && viewport) {
        expect(box.x).toBeGreaterThanOrEqual(0)
        expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1)
      }
    })

    // Security Gate 5S.7b — required test 15 (320px/1440px, no overflow),
    // for the CAPTCHA widget on /auth/verify-email specifically.
    test('verification resend: no horizontal scroll and the CAPTCHA control stays inside the viewport', async ({
      page,
    }) => {
      const supabase = await mockSupabaseAuth(page)
      await page.goto('/auth/sign-up')
      const password = 'SafeUnbreachedPassword1!'
      await page.locator('input[type="email"]').fill(uniqueEmail())
      const passwordFields = page.locator('input[type="password"]')
      await passwordFields.nth(0).fill(password)
      await passwordFields.nth(1).fill(password)
      await solveCaptcha(page)
      await page.getByRole('button', { name: copy.signUpSubmit }).click()
      await expect.poll(() => supabase.count()).toBe(1)
      await expect(page.getByTestId('mock-turnstile-solve')).toBeVisible()

      const overflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth >
          document.documentElement.clientWidth,
      )
      expect(overflow).toBe(false)

      const box = await page.getByTestId('mock-turnstile-solve').boundingBox()
      const viewport = page.viewportSize()
      expect(box).not.toBeNull()
      if (box && viewport) {
        expect(box.x).toBeGreaterThanOrEqual(0)
        expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1)
      }
    })
  })
}

declare global {
  interface Window {
    __turnstileResetCount: number
    __turnstileWidgets: Record<string, unknown>
  }
}
