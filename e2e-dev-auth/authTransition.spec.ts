import { test as base, expect } from '@playwright/test'
import type { Page, ConsoleMessage } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'

// The three tests below intentionally share one browser tab (sign-in, then
// reload, then sign-out) rather than each starting from a fresh `page` — a
// custom `sharedPage` fixture, worker-scoped so it survives across the
// `.serial` tests in this file.
const test = base.extend<Record<string, never>, { sharedPage: Page }>({
  sharedPage: [
    async ({ browser }, use) => {
      const page = await browser.newPage()
      await use(page)
      await page.close()
    },
    { scope: 'worker' },
  ],
})

/**
 * Hotfix regression — post-login rendering used to crash with:
 *
 *   "A component suspended while responding to synchronous input. This will
 *   cause the UI to be replaced with a loading indicator. To fix, updates
 *   that suspend should be wrapped with startTransition."
 *
 * ...which React Router surfaced as its default "Unexpected Application
 * Error!" screen instead of `/app/today`, both right after a successful
 * sign-in submit and on a cold reload of an already-authenticated session.
 *
 * Root cause (confirmed by direct reproduction against this exact dev
 * server, not assumed): `AddFlow` is mounted unconditionally inside
 * `AppShell`, as a *sibling* of the `<Suspense>` that wraps `<Outlet />` —
 * not a descendant of it. `AddFlow` calls `useTranslation([...,'money'])`,
 * and the lazy `money` i18n namespace is never loaded yet the first time a
 * session authenticates, so it suspends with no enclosing Suspense boundary
 * anywhere above it. The fix (src/components/layout/AppShell.tsx) wraps
 * `<AddFlow>` in its own `<Suspense fallback={null}>`.
 *
 * Only ever run via `npm run test:e2e:dev-auth` (scripts/run-dev-auth-e2e.mjs),
 * which supplies the real local Supabase URL/anon/service-role key via
 * environment variables (never hardcoded here) and runs against the real
 * `vite` *development* server — not a production build — because this bug
 * is specific to the unbundled dev module graph.
 */

const SUPABASE_URL = process.env.VITE_SUPABASE_URL ?? ''
// The publishable/anon key is not a secret (it ships in the built app too).
const ANON_KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? ''
// Node-side only (the Playwright test-runner process) — never passed to the
// browser page, never part of the built app bundle.
const SERVICE_ROLE_KEY = process.env.E2E_LOCAL_SERVICE_ROLE_KEY ?? ''

function assertLocalOnly(url: string): void {
  if (!url) throw new Error('VITE_SUPABASE_URL is not set — run via `npm run test:e2e:dev-auth`, not directly.')
  const { hostname } = new URL(url)
  const allowed = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1'
  if (!allowed) {
    throw new Error(
      `Refusing to run: Supabase URL host "${hostname}" is not local. ` +
        'This suite must never run against a remote Supabase project.',
    )
  }
}
assertLocalOnly(SUPABASE_URL)
if (!ANON_KEY) throw new Error('VITE_SUPABASE_PUBLISHABLE_KEY is not set — run via `npm run test:e2e:dev-auth`.')
if (!SERVICE_ROLE_KEY) throw new Error('E2E_LOCAL_SERVICE_ROLE_KEY is not set — run via `npm run test:e2e:dev-auth`.')

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY)
const PASSWORD = 'DevAuthTransition-1!'

function uniqueEmail(label: string): string {
  return `dev-auth-${label}-${Date.now()}-${Math.random().toString(36).slice(2)}@example.test`
}

/** Matches React's own "suspended while responding to synchronous input" text/warning. */
const SUSPENSE_INPUT_PATTERN = /suspended while responding to synchronous input/i
const UNEXPECTED_APP_ERROR_PATTERN = /unexpected application error/i

/** Wires up pageerror + console listeners BEFORE any navigation, so nothing is missed. */
function watchForCrashSignals(page: Page) {
  const pageErrors: Error[] = []
  const badConsoleMessages: string[] = []
  page.on('pageerror', (err) => pageErrors.push(err))
  page.on('console', (msg: ConsoleMessage) => {
    const text = msg.text()
    if (SUSPENSE_INPUT_PATTERN.test(text) || UNEXPECTED_APP_ERROR_PATTERN.test(text)) {
      badConsoleMessages.push(text)
    }
  })
  return { pageErrors, badConsoleMessages }
}

async function fillAndSubmitSignIn(page: Page, email: string, password: string) {
  await page.goto('/auth/sign-in')
  await page.locator('input[type="email"]').fill(email)
  await page.locator('input[type="password"]').fill(password)
  await page.getByRole('button', { name: /Autentifică-te|Sign in/i }).click()
}

test.describe.serial('post-login rendering (hotfix regression)', () => {
  let email: string
  let userId: string

  test.beforeAll(async () => {
    email = uniqueEmail('signin')
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email,
      password: PASSWORD,
      email_confirm: true,
    })
    if (createError || !created.user) throw createError ?? new Error('user creation returned no user')
    userId = created.user.id

    // `profiles` has no service_role grant (RLS-restricted to the owner —
    // see supabase/migrations/20260722182542_create_profiles.sql); writing it
    // goes through the user's own authenticated session, same as the app
    // does. Pre-completing onboarding here means a successful sign-in lands
    // directly on /app/today (the page this regression is about) instead of
    // /onboarding. `ensureProfile`'s own upsert uses ignoreDuplicates, so it
    // never overwrites this.
    const setupClient = createClient(SUPABASE_URL, ANON_KEY)
    const { error: signInError } = await setupClient.auth.signInWithPassword({ email, password: PASSWORD })
    if (signInError) throw signInError
    // `profiles_onboarding_complete_fields` (see
    // supabase/migrations/20260723040353_require_household_base_currency.sql)
    // requires every regional field set once onboarding_completed is true —
    // ensure_personal_setup() also needs them to create the household.
    const { error: profileError } = await setupClient.from('profiles').upsert(
      {
        id: userId,
        onboarding_completed: true,
        country_code: 'MD',
        fiscal_residence_country_code: 'MD',
        locale: 'ro',
        base_currency: 'MDL',
        timezone: 'Europe/Chisinau',
      },
      { onConflict: 'id' },
    )
    if (profileError) throw profileError
    await setupClient.auth.signOut()
  })

  test.afterAll(async () => {
    if (userId) {
      try {
        await admin.auth.admin.deleteUser(userId)
      } catch {
        // best-effort cleanup
      }
    }
  })

  test('sign-in reaches /app/today with the Today page visible, no crash', async ({ sharedPage: page }) => {
    const { pageErrors, badConsoleMessages } = watchForCrashSignals(page)

    await fillAndSubmitSignIn(page, email, PASSWORD)

    await expect(page).toHaveURL(/\/app\/today$/, { timeout: 15000 })
    // The onboarding-step "Today" content ensureProfile/ensurePersonalHousehold
    // renders for a brand-new, account-less household — proof the real
    // TodayPage rendered, not a blank or error screen.
    await expect(page.getByText(/Bun venit|Welcome/i)).toBeVisible({ timeout: 10000 })

    const bodyText = (await page.locator('body').innerText()).toLowerCase()
    expect(bodyText).not.toContain('unexpected application error')

    expect(badConsoleMessages, `crash-signaling console messages: ${badConsoleMessages.join('\n')}`).toEqual([])
    expect(
      pageErrors.map((e) => e.message),
      `uncaught page errors: ${pageErrors.map((e) => e.message).join('\n')}`,
    ).toEqual([])
  })

  test('session restore: reloading an authenticated session lands back on /app/today cleanly', async ({
    sharedPage: page,
  }) => {
    const { pageErrors, badConsoleMessages } = watchForCrashSignals(page)

    await page.reload()

    await expect(page).toHaveURL(/\/app\/today$/, { timeout: 15000 })
    await expect(page.getByText(/Bun venit|Welcome/i)).toBeVisible({ timeout: 10000 })

    const bodyText = (await page.locator('body').innerText()).toLowerCase()
    expect(bodyText).not.toContain('unexpected application error')
    expect(badConsoleMessages, `crash-signaling console messages: ${badConsoleMessages.join('\n')}`).toEqual([])
    expect(
      pageErrors.map((e) => e.message),
      `uncaught page errors: ${pageErrors.map((e) => e.message).join('\n')}`,
    ).toEqual([])
  })

  test('logout returns to sign-in and a fresh sign-in works again', async ({ sharedPage: page }) => {
    await page.getByRole('button', { name: /Deconectare|Sign out/i }).click()
    await expect(page).toHaveURL(/\/auth\/sign-in$/, { timeout: 10000 })

    const { pageErrors, badConsoleMessages } = watchForCrashSignals(page)
    await fillAndSubmitSignIn(page, email, PASSWORD)
    await expect(page).toHaveURL(/\/app\/today$/, { timeout: 15000 })

    expect(badConsoleMessages, `crash-signaling console messages: ${badConsoleMessages.join('\n')}`).toEqual([])
    expect(
      pageErrors.map((e) => e.message),
      `uncaught page errors: ${pageErrors.map((e) => e.message).join('\n')}`,
    ).toEqual([])
  })
})

/**
 * Security Gate 5S.4c.2 — REAL proof (against the local Supabase stack, no
 * mocks) that a normal, fully-authenticated session that merely navigates to
 * /auth/reset-password NEVER gets the new-password form. Only a genuine
 * password-recovery session (PASSWORD_RECOVERY) may. The form finalizes a
 * password change via `updateUser({ password })`, which acts on the active
 * session — so exposing it to an ordinary session would let any signed-in user
 * rewrite their password with no recovery challenge. The real recovery path
 * still reaching the form is covered end-to-end by the PKCE regression in
 * e2e-captcha-local/captchaLocal.spec.ts.
 */
test.describe('password-reset recovery gate (5S.4c.2)', () => {
  let gateEmail: string
  let gateUserId: string

  test.beforeAll(async () => {
    gateEmail = uniqueEmail('reset-gate')
    const { data: created, error } = await admin.auth.admin.createUser({
      email: gateEmail,
      password: PASSWORD,
      email_confirm: true,
    })
    if (error || !created.user) throw error ?? new Error('user creation returned no user')
    gateUserId = created.user.id
  })

  test.afterAll(async () => {
    if (gateUserId) {
      try {
        await admin.auth.admin.deleteUser(gateUserId)
      } catch {
        // best-effort cleanup
      }
    }
  })

  test('a normal signed-in session cannot open the password-reset form', async ({ page }) => {
    // Sign in for real — this establishes an ordinary session, NOT a recovery one.
    await fillAndSubmitSignIn(page, gateEmail, PASSWORD)
    // This user has not onboarded, so a successful sign-in lands on /onboarding —
    // either way it is now authenticated.
    await expect(page).toHaveURL(/\/(app|onboarding)/, { timeout: 15000 })

    await page.goto('/auth/reset-password')
    await expect(page).toHaveURL(/\/auth\/reset-password/)

    // The neutral "request a new link" panel must render (language-independent
    // selector: the link always points at /auth/forgot-password)...
    await expect(page.locator('a[href="/auth/forgot-password"]')).toBeVisible({ timeout: 10000 })
    // ...and, crucially, the new-password form must NOT be present, so
    // `updateUser({ password })` is unreachable. The panel above having settled
    // is proof the page did not merely lag before flipping to a form.
    await expect(page.locator('input[type="password"]')).toHaveCount(0)
    await expect(page.getByRole('button', { name: /Salvează parola|Save password/i })).toHaveCount(0)
  })
})
