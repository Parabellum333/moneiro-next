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
// Mailpit (local dev mail capture — not a secret) — used by the recovery
// session lifecycle suite (5S.4c.2a) to read a real password-reset email
// without ever sending anything externally.
const MAILPIT_URL = process.env.E2E_LOCAL_MAILPIT_URL ?? ''

function assertLocalOnly(url: string): void {
  if (!url)
    throw new Error(
      'VITE_SUPABASE_URL is not set — run via `npm run test:e2e:dev-auth`, not directly.',
    )
  const { hostname } = new URL(url)
  const allowed =
    hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1'
  if (!allowed) {
    throw new Error(
      `Refusing to run: Supabase URL host "${hostname}" is not local. ` +
        'This suite must never run against a remote Supabase project.',
    )
  }
}
assertLocalOnly(SUPABASE_URL)
if (!ANON_KEY)
  throw new Error(
    'VITE_SUPABASE_PUBLISHABLE_KEY is not set — run via `npm run test:e2e:dev-auth`.',
  )
if (!SERVICE_ROLE_KEY)
  throw new Error(
    'E2E_LOCAL_SERVICE_ROLE_KEY is not set — run via `npm run test:e2e:dev-auth`.',
  )
if (!MAILPIT_URL)
  throw new Error(
    'E2E_LOCAL_MAILPIT_URL is not set — run via `npm run test:e2e:dev-auth`.',
  )
assertLocalOnly(MAILPIT_URL)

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
    if (
      SUSPENSE_INPUT_PATTERN.test(text) ||
      UNEXPECTED_APP_ERROR_PATTERN.test(text)
    ) {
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
    const { data: created, error: createError } = await admin.auth.admin.createUser(
      {
        email,
        password: PASSWORD,
        email_confirm: true,
      },
    )
    if (createError || !created.user)
      throw createError ?? new Error('user creation returned no user')
    userId = created.user.id

    // `profiles` has no service_role grant (RLS-restricted to the owner —
    // see supabase/migrations/20260722182542_create_profiles.sql); writing it
    // goes through the user's own authenticated session, same as the app
    // does. Pre-completing onboarding here means a successful sign-in lands
    // directly on /app/today (the page this regression is about) instead of
    // /onboarding. `ensureProfile`'s own upsert uses ignoreDuplicates, so it
    // never overwrites this.
    const setupClient = createClient(SUPABASE_URL, ANON_KEY)
    const { error: signInError } = await setupClient.auth.signInWithPassword({
      email,
      password: PASSWORD,
    })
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

  test('sign-in reaches /app/today with the Today page visible, no crash', async ({
    sharedPage: page,
  }) => {
    const { pageErrors, badConsoleMessages } = watchForCrashSignals(page)

    await fillAndSubmitSignIn(page, email, PASSWORD)

    await expect(page).toHaveURL(/\/app\/today$/, { timeout: 15000 })
    // The onboarding-step "Today" content ensureProfile/ensurePersonalHousehold
    // renders for a brand-new, account-less household — proof the real
    // TodayPage rendered, not a blank or error screen.
    await expect(page.getByText(/Bun venit|Welcome/i)).toBeVisible({
      timeout: 10000,
    })

    const bodyText = (await page.locator('body').innerText()).toLowerCase()
    expect(bodyText).not.toContain('unexpected application error')

    expect(
      badConsoleMessages,
      `crash-signaling console messages: ${badConsoleMessages.join('\n')}`,
    ).toEqual([])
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
    await expect(page.getByText(/Bun venit|Welcome/i)).toBeVisible({
      timeout: 10000,
    })

    const bodyText = (await page.locator('body').innerText()).toLowerCase()
    expect(bodyText).not.toContain('unexpected application error')
    expect(
      badConsoleMessages,
      `crash-signaling console messages: ${badConsoleMessages.join('\n')}`,
    ).toEqual([])
    expect(
      pageErrors.map((e) => e.message),
      `uncaught page errors: ${pageErrors.map((e) => e.message).join('\n')}`,
    ).toEqual([])
  })

  test('logout returns to sign-in and a fresh sign-in works again', async ({
    sharedPage: page,
  }) => {
    await page.getByRole('button', { name: /Deconectare|Sign out/i }).click()
    await expect(page).toHaveURL(/\/auth\/sign-in$/, { timeout: 10000 })

    const { pageErrors, badConsoleMessages } = watchForCrashSignals(page)
    await fillAndSubmitSignIn(page, email, PASSWORD)
    await expect(page).toHaveURL(/\/app\/today$/, { timeout: 15000 })

    expect(
      badConsoleMessages,
      `crash-signaling console messages: ${badConsoleMessages.join('\n')}`,
    ).toEqual([])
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
    if (error || !created.user)
      throw error ?? new Error('user creation returned no user')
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

  test('a normal signed-in session cannot open the password-reset form', async ({
    page,
  }) => {
    // Sign in for real — this establishes an ordinary session, NOT a recovery one.
    await fillAndSubmitSignIn(page, gateEmail, PASSWORD)
    // This user has not onboarded, so a successful sign-in lands on /onboarding —
    // either way it is now authenticated.
    await expect(page).toHaveURL(/\/(app|onboarding)/, { timeout: 15000 })

    await page.goto('/auth/reset-password')
    await expect(page).toHaveURL(/\/auth\/reset-password/)

    // The neutral "request a new link" panel must render (language-independent
    // selector: the link always points at /auth/forgot-password)...
    await expect(page.locator('a[href="/auth/forgot-password"]')).toBeVisible({
      timeout: 10000,
    })
    // ...and, crucially, the new-password form must NOT be present, so
    // `updateUser({ password })` is unreachable. The panel above having settled
    // is proof the page did not merely lag before flipping to a form.
    await expect(page.locator('input[type="password"]')).toHaveCount(0)
    await expect(
      page.getByRole('button', { name: /Salvează parola|Save password/i }),
    ).toHaveCount(0)
  })
})

/**
 * Security Gate 5S.4c.2a — REAL proof (local Supabase + Mailpit, no mocks)
 * that the recovery grant established by a genuine PASSWORD_RECOVERY event:
 *   - survives a refresh in the same browser tab (required tests 1, 2);
 *   - is ended by a successful password change, so the route cannot be
 *     reused afterward (required tests 3, 9);
 *   - is ended by signing out while still open (required test 4);
 *   - is never opened by a bogus recovery URL with no real session, since no
 *     PASSWORD_RECOVERY event ever fires for it (required test 7).
 *
 * This is defense-in-depth layered on the 5S.4c.2 gate above: the real
 * authority is always Supabase Auth's own session, independently re-checked
 * on every load (`AuthProvider.resolveRecovery`, src/features/auth/
 * AuthProvider.tsx) — it does not replace a server-side secure-password-change
 * control. "Required test 5" (a marker never leaks to a different user) and
 * "required test 6" (marker expiry) exercise the exact same production code
 * deterministically in src/features/auth/AuthProvider.test.tsx and
 * src/features/auth/recoverySession.test.ts — not duplicated here, to respect
 * `moneiro-dev`-local's `email_sent = 2`/hour Auth rate limit (only two real
 * `forgot-password` emails are sent across this whole describe block).
 */
interface MailpitMessageSummary {
  ID: string
}
interface MailpitMessageDetail {
  Text?: string
  HTML?: string
}

async function fetchLatestResetLink(
  email: string,
  timeoutMs = 20000,
): Promise<string> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const searchRes = await fetch(
      `${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`,
    )
    if (searchRes.ok) {
      const searchJson = (await searchRes.json()) as {
        messages?: MailpitMessageSummary[]
      }
      const latest = searchJson.messages?.[0]
      if (latest) {
        const msgRes = await fetch(`${MAILPIT_URL}/api/v1/message/${latest.ID}`)
        if (msgRes.ok) {
          const msg = (await msgRes.json()) as MailpitMessageDetail
          const body = `${msg.Text ?? ''}\n${msg.HTML ?? ''}`
          const match = body.match(
            /https?:\/\/[^\s"'<>]*\/auth\/(?:v1\/verify|reset-password)[^\s"'<>]*/,
          )
          if (match) return match[0].replace(/&amp;/g, '&')
        }
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
  throw new Error(
    `no reset-password email found for ${email} within ${timeoutMs}ms`,
  )
}

/** Real forgot-password submit (no CAPTCHA — this suite never enables it) + real Mailpit fetch. */
async function requestRealRecoveryLink(page: Page, email: string): Promise<string> {
  await page.goto('/auth/forgot-password')
  await page.locator('input[type="email"]').fill(email)
  await page.getByRole('button', { name: /Trimite linkul|Send the link/i }).click()
  await expect(
    page.getByRole('button', { name: /Trimite linkul|Send the link/i }),
  ).not.toBeVisible({
    timeout: 15000,
  })
  return fetchLatestResetLink(email)
}

test.describe('password-reset recovery session lifecycle (5S.4c.2a)', () => {
  const createdUserIds: string[] = []

  test.afterAll(async () => {
    for (const id of createdUserIds) {
      try {
        await admin.auth.admin.deleteUser(id)
      } catch {
        // best-effort cleanup
      }
    }
  })

  test('a real recovery session shows the form, survives a refresh, and a successful change ends the grant', async ({
    page,
  }) => {
    test.setTimeout(60000)
    const email = uniqueEmail('recovery-lifecycle')
    const { data: created } = await admin.auth.admin.createUser({
      email,
      password: PASSWORD,
      email_confirm: true,
    })
    expect(created.user).toBeTruthy()
    if (created.user) createdUserIds.push(created.user.id)

    const resetLink = await requestRealRecoveryLink(page, email)

    // Required test 1: the real recovery link opens the new-password form.
    await page.goto(resetLink, { timeout: 15000 })
    await expect(page).toHaveURL(/\/auth\/reset-password/, { timeout: 10000 })
    await expect(page.locator('input[type="password"]')).toHaveCount(2)

    // Required test 2: a refresh in the SAME tab must still show the form —
    // auth-js does not re-fire PASSWORD_RECOVERY on a cold reload, so only
    // the tab-scoped sessionStorage marker can make this hold.
    await page.reload()
    await expect(page).toHaveURL(/\/auth\/reset-password/)
    await expect(page.locator('input[type="password"]')).toHaveCount(2, {
      timeout: 10000,
    })
    await expect(page.locator('a[href="/auth/forgot-password"]')).toHaveCount(0)

    // Required tests 3 & 9: complete the change for real, then prove the
    // route cannot be reused — `updateUser({ password })` must never be
    // reachable again for this session.
    const passwords = page.locator('input[type="password"]')
    await passwords.nth(0).fill('LifecycleReuseCheck-1!')
    await passwords.nth(1).fill('LifecycleReuseCheck-1!')
    await page
      .getByRole('button', { name: /Salvează parola|Save password/i })
      .click()
    // Admin-created users have never onboarded, so ProtectedRoute sends the
    // now-normal session on to /onboarding — still proof the recovery form's
    // own navigate() away fired, i.e. the change actually succeeded.
    await expect(page).toHaveURL(/\/(app|onboarding)/, { timeout: 15000 })

    await page.goto('/auth/reset-password')
    await expect(page.locator('a[href="/auth/forgot-password"]')).toBeVisible({
      timeout: 10000,
    })
    await expect(page.locator('input[type="password"]')).toHaveCount(0)
    await expect(
      page.getByRole('button', { name: /Salvează parola|Save password/i }),
    ).toHaveCount(0)
  })

  test('signing out while a recovery grant is still open ends it (required test 4)', async ({
    page,
  }) => {
    test.setTimeout(60000)
    const email = uniqueEmail('recovery-logout')
    const { data: created } = await admin.auth.admin.createUser({
      email,
      password: PASSWORD,
      email_confirm: true,
    })
    expect(created.user).toBeTruthy()
    const userId = created.user!.id
    createdUserIds.push(userId)
    // Pre-complete onboarding so the recovery session can reach a full app
    // shell (with a sign-out control) without ever submitting a new password.
    const setupClient = createClient(SUPABASE_URL, ANON_KEY)
    const { error: signInError } = await setupClient.auth.signInWithPassword({
      email,
      password: PASSWORD,
    })
    expect(signInError).toBeNull()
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
    expect(profileError).toBeNull()
    await setupClient.auth.signOut()

    const resetLink = await requestRealRecoveryLink(page, email)
    await page.goto(resetLink, { timeout: 15000 })
    await expect(page).toHaveURL(/\/auth\/reset-password/, { timeout: 10000 })
    await expect(page.locator('input[type="password"]')).toHaveCount(2)

    // Navigate away WITHOUT completing the password change, then sign out —
    // the recovery session is a real, still-"authenticated" Supabase session,
    // so ordinary routing and the real sign-out control both apply to it.
    await page.goto('/app/today')
    await expect(page).toHaveURL(/\/app\/today$/, { timeout: 15000 })
    await page.getByRole('button', { name: /Deconectare|Sign out/i }).click()
    await expect(page).toHaveURL(/\/auth\/sign-in$/, { timeout: 10000 })

    await page.goto('/auth/reset-password')
    await expect(page.locator('a[href="/auth/forgot-password"]')).toBeVisible({
      timeout: 10000,
    })
    await expect(page.locator('input[type="password"]')).toHaveCount(0)
  })

  test('a fake recovery URL with no real session never opens the form; zero updateUser is reachable (required test 7)', async ({
    page,
  }) => {
    // No user created, no email sent — Supabase's own PKCE code exchange
    // rejects the bogus code, so no session and no PASSWORD_RECOVERY ever
    // exist for this page load at all.
    await page.goto('/auth/reset-password?code=not-a-real-recovery-code')
    await expect(page).toHaveURL(/\/auth\/reset-password/)
    await expect(page.locator('a[href="/auth/forgot-password"]')).toBeVisible({
      timeout: 10000,
    })
    await expect(page.locator('input[type="password"]')).toHaveCount(0)
    await expect(
      page.getByRole('button', { name: /Salvează parola|Save password/i }),
    ).toHaveCount(0)
  })
})

/**
 * Security Gate 5S.5a — REAL proof (local Supabase, no mocks) that user A's
 * financial data cannot survive in this tab's React Query cache to be shown
 * to user B after A logs out and B signs in. Each ephemeral user gets their
 * own household (via the real `ensure_personal_setup` RPC) and a single
 * account whose NAME is the identifiable value under test — accounts render
 * their `name` directly on `/app/money` (src/features/money/MoneyPage.tsx).
 */
test.describe('session cache isolation across users (5S.5a)', () => {
  const createdUserIds: string[] = []

  test.afterAll(async () => {
    for (const id of createdUserIds) {
      try {
        await admin.auth.admin.deleteUser(id)
      } catch {
        // best-effort cleanup
      }
    }
  })

  /** Creates + onboards an ephemeral user and gives them one account named `accountName`. */
  async function setUpUserWithAccount(email: string, accountName: string) {
    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email,
      password: PASSWORD,
      email_confirm: true,
    })
    if (createErr || !created.user)
      throw createErr ?? new Error('user creation returned no user')
    createdUserIds.push(created.user.id)

    const setupClient = createClient(SUPABASE_URL, ANON_KEY)
    const { error: signInError } = await setupClient.auth.signInWithPassword({
      email,
      password: PASSWORD,
    })
    if (signInError) throw signInError
    const { error: profileError } = await setupClient.from('profiles').upsert(
      {
        id: created.user.id,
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

    const { data: householdId, error: rpcError } = await setupClient.rpc(
      'ensure_personal_setup',
    )
    if (rpcError || !householdId)
      throw rpcError ?? new Error('ensure_personal_setup returned no household')

    const { error: accountError } = await setupClient.from('accounts').insert({
      household_id: householdId,
      name: accountName,
      type: 'checking',
      currency: 'MDL',
      initial_balance: '100',
    })
    if (accountError) throw accountError

    await setupClient.auth.signOut()
  }

  test("user A's account name never appears — not even transiently — after A logs out and B signs in; B's own data loads correctly", async ({
    page,
  }) => {
    test.setTimeout(60000)
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`
    const emailA = uniqueEmail('cache-a')
    const emailB = uniqueEmail('cache-b')
    const accountNameA = `Gate5S5a-User-A-Account-${suffix}`
    const accountNameB = `Gate5S5a-User-B-Account-${suffix}`

    await setUpUserWithAccount(emailA, accountNameA)
    await setUpUserWithAccount(emailB, accountNameB)

    // --- User A signs in, in a real browser, and sees their own account. ---
    await fillAndSubmitSignIn(page, emailA, PASSWORD)
    await expect(page).toHaveURL(/\/app\/today$/, { timeout: 15000 })
    await page.goto('/app/money')
    await expect(page.getByText(accountNameA)).toBeVisible({ timeout: 10000 })
    expect(await page.locator('body').innerText()).not.toContain(accountNameB)

    // --- Logout. ---
    await page.getByRole('button', { name: /Deconectare|Sign out/i }).click()
    await expect(page).toHaveURL(/\/auth\/sign-in$/, { timeout: 10000 })

    // --- User B signs in, in the SAME browser tab/context. ---
    await fillAndSubmitSignIn(page, emailB, PASSWORD)
    await expect(page).toHaveURL(/\/app\/today$/, { timeout: 15000 })
    // Not even transiently on the page A's account name was last visible on:
    // poll repeatedly while navigating to /app/money and while it loads, not
    // just once at the end.
    const deadline = Date.now() + 4000
    await page.goto('/app/money')
    while (Date.now() < deadline) {
      const bodyText = await page.locator('body').innerText()
      expect(
        bodyText,
        "user A's account name leaked into user B's tab",
      ).not.toContain(accountNameA)
      if (bodyText.includes(accountNameB)) break
      await page.waitForTimeout(100)
    }

    // --- B's own data is shown correctly. ---
    await expect(page.getByText(accountNameB)).toBeVisible({ timeout: 10000 })
    const finalBodyText = await page.locator('body').innerText()
    expect(finalBodyText).not.toContain(accountNameA)
  })
})
