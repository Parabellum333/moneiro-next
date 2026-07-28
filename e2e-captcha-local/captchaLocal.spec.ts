import { test, expect } from '@playwright/test'
import type { Page, APIRequestContext } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'

/**
 * Security Gate 5S.3b — REAL end-to-end proof that Turnstile is verified by
 * local Supabase Auth itself, not just gated in the app's own UI:
 *
 *   browser → real Cloudflare Turnstile widget (official test keys) →
 *   real captchaToken → local Supabase Auth (GoTrue) → real Cloudflare
 *   siteverify call → accept/reject.
 *
 * No mocking of the Turnstile script, the Cloudflare siteverify endpoint, or
 * any Supabase Auth endpoint. Only ever run via `npm run test:e2e:captcha-local`
 * (scripts/run-captcha-local-e2e.mjs), which temporarily enables CAPTCHA on
 * the local stack and restores it afterward — this file assumes that has
 * already happened and refuses to run otherwise.
 *
 * The real Cloudflare test widget ("always passes") resolves once, quickly,
 * on its own — a single wait-then-click is the correct pattern. An earlier
 * version of this suite retried clicking submit in a loop, which forced the
 * widget to re-challenge (reset) repeatedly and made the real Cloudflare
 * round trip unreliable; a single wait + single submit is both faster and
 * more representative of a real user.
 */

const SUPABASE_URL = process.env.VITE_SUPABASE_URL ?? ''
const ANON_KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? ''
// Node-side only (the Playwright test-runner process) — never passed to the
// browser page, never part of the built app bundle.
const SERVICE_ROLE_KEY = process.env.E2E_LOCAL_SERVICE_ROLE_KEY ?? ''
// Mailpit (local dev mail capture — not a secret) reads the real reset email
// without ever sending anything externally.
const MAILPIT_URL = process.env.E2E_LOCAL_MAILPIT_URL ?? ''

function assertLocalOnly(url: string): void {
  if (!url)
    throw new Error(
      'VITE_SUPABASE_URL is not set — run via `npm run test:e2e:captcha-local`, not directly.',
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
if (!SERVICE_ROLE_KEY)
  throw new Error(
    'E2E_LOCAL_SERVICE_ROLE_KEY is not set — run via `npm run test:e2e:captcha-local`.',
  )
if (!MAILPIT_URL)
  throw new Error(
    'E2E_LOCAL_MAILPIT_URL is not set — run via `npm run test:e2e:captcha-local`.',
  )
assertLocalOnly(MAILPIT_URL)

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY)
const createdUserIds: string[] = []

test.afterAll(async () => {
  for (const id of createdUserIds) {
    try {
      await admin.auth.admin.deleteUser(id)
    } catch {
      // Best-effort — the local stack is restored/restarted by the wrapper regardless.
    }
  }
})

function uniqueEmail(label: string): string {
  return `captcha-local-${label}-${Date.now()}-${Math.random().toString(36).slice(2)}@example.test`
}

const PASSWORD = 'RealTurnstileTest-1!'
// The real "always passes" test widget resolves in a couple of seconds; this
// leaves comfortable margin for a real Cloudflare round trip (confirmed
// empirically: a 15s wait reliably produces a token in this environment).
const WIDGET_SOLVE_WAIT_MS = 15000

/** Direct REST calls to local GoTrue — proves SERVER-side enforcement, independent of the app's UI gate. */
async function restSignUp(
  request: APIRequestContext,
  email: string,
  captchaToken?: string,
) {
  return request.post(`${SUPABASE_URL}/auth/v1/signup`, {
    headers: { apikey: ANON_KEY, 'Content-Type': 'application/json' },
    data: {
      email,
      password: PASSWORD,
      options: captchaToken ? { captchaToken } : undefined,
    },
  })
}

/** Waits for the real widget to auto-solve, then submits exactly once. */
async function waitForWidgetThenSubmit(page: Page, submitButtonName: RegExp) {
  await page.waitForTimeout(WIDGET_SOLVE_WAIT_MS)
  await page.getByRole('button', { name: submitButtonName }).click()
}

interface MailpitMessageSummary {
  ID: string
}
interface MailpitMessageDetail {
  Text?: string
  HTML?: string
}

/**
 * Polls local Mailpit (no real external email is ever sent — everything is
 * captured locally, per supabase/config.toml's [local_smtp]) for the most
 * recent email to `email`, and extracts the recovery link from its body.
 */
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

test.describe('Turnstile CAPTCHA — real local Supabase Auth enforcement (5S.3b)', () => {
  test('sign-up: server rejects no-token and malformed-token requests; the real browser widget produces a token GoTrue accepts', async ({
    page,
    request,
  }) => {
    const noToken = await restSignUp(request, uniqueEmail('no-token'))
    expect(noToken.ok()).toBe(false)
    const noTokenBody = await noToken.json()
    expect(JSON.stringify(noTokenBody).toLowerCase()).toContain('captcha')

    const badToken = await restSignUp(
      request,
      uniqueEmail('bad-token'),
      'not-a-real-turnstile-token',
    )
    expect(badToken.ok()).toBe(false)
    const badTokenBody = await badToken.json()
    expect(JSON.stringify(badTokenBody).toLowerCase()).toContain('captcha')

    const email = uniqueEmail('browser-signup')
    await page.goto('/auth/sign-up')
    await page.locator('input[type="email"]').fill(email)
    const passwords = page.locator('input[type="password"]')
    await passwords.nth(0).fill(PASSWORD)
    await passwords.nth(1).fill(PASSWORD)

    await waitForWidgetThenSubmit(page, /Creează contul|Create account/i)

    // Local Supabase has email confirmations disabled (supabase/config.toml),
    // so a successful sign-up establishes a session immediately and the
    // route guards send the new, not-yet-onboarded user straight to
    // onboarding — this is the real, honest local behavior, not a stand-in
    // for a "check your email" screen.
    await expect(page).toHaveURL(/\/onboarding$/, { timeout: 15000 })

    const { data: listed } = await admin.auth.admin.listUsers()
    const user = listed.users.find((u) => u.email === email)
    expect(
      user,
      'the real widget token must have resulted in a real local Supabase user',
    ).toBeTruthy()
    if (user) createdUserIds.push(user.id)
  })

  test('sign-in: an ephemeral local user authenticates with a real widget token; missing token is rejected server-side; wrong password stays neutral', async ({
    page,
    request,
  }) => {
    const email = uniqueEmail('signin')
    const { data: created, error: createError } = await admin.auth.admin.createUser(
      {
        email,
        password: PASSWORD,
        email_confirm: true,
      },
    )
    expect(createError).toBeNull()
    if (created.user) createdUserIds.push(created.user.id)

    const noToken = await request.post(
      `${SUPABASE_URL}/auth/v1/token?grant_type=password`,
      {
        headers: { apikey: ANON_KEY, 'Content-Type': 'application/json' },
        data: { email, password: PASSWORD },
      },
    )
    expect(noToken.ok()).toBe(false)

    // Wrong password, but WITH a real solved token: proves the neutral
    // invalid-credentials message survives captcha, and that CAPTCHA success
    // never substitutes for a correct password.
    await page.goto('/auth/sign-in')
    await page.locator('input[type="email"]').fill(email)
    await page.locator('input[type="password"]').fill('TheWrongPassword1!')
    await waitForWidgetThenSubmit(page, /Autentifică-te|Sign in/i)

    const alert = page.getByRole('alert')
    await expect(alert).toBeVisible({ timeout: 15000 })
    const wrongPasswordAlertText =
      (await alert.textContent())?.trim().toLowerCase() ?? ''
    expect(wrongPasswordAlertText.length).toBeGreaterThan(0)
    expect(wrongPasswordAlertText).not.toContain('captcha')

    // Now the correct password, with a freshly-resolved token (the widget
    // resets itself after every Auth attempt, per 5S.3a).
    await page.locator('input[type="password"]').fill(PASSWORD)
    await waitForWidgetThenSubmit(page, /Autentifică-te|Sign in/i)
    await expect(page).toHaveURL(/\/(app|onboarding)/, { timeout: 15000 })
  })

  test('forgot password: real token accepted, missing token rejected server-side, response stays neutral either way', async ({
    page,
    request,
  }) => {
    const existingEmail = uniqueEmail('forgot-existing')
    const { data: created } = await admin.auth.admin.createUser({
      email: existingEmail,
      password: PASSWORD,
      email_confirm: true,
    })
    if (created.user) createdUserIds.push(created.user.id)

    const noToken = await request.post(`${SUPABASE_URL}/auth/v1/recover`, {
      headers: { apikey: ANON_KEY, 'Content-Type': 'application/json' },
      data: { email: existingEmail },
    })
    expect(noToken.ok()).toBe(false)

    await page.goto('/auth/forgot-password')
    await page
      .locator('input[type="email"]')
      .fill(uniqueEmail('forgot-nonexistent'))
    await waitForWidgetThenSubmit(page, /Trimite linkul|Send the link/i)

    // Same neutral confirmation regardless of whether the address exists —
    // the submit button disappears in favor of the "check your email" panel.
    await expect(
      page.getByRole('button', { name: /Trimite linkul|Send the link/i }),
    ).not.toBeVisible({
      timeout: 15000,
    })
    const confirmationText = (await page.locator('body').innerText()).toLowerCase()
    expect(confirmationText).not.toContain('captcha')
  })

  /**
   * Security Gate 5S.7b — resend verification (`auth.resend({ type: 'signup' })`)
   * against real local GoTrue, with CAPTCHA enabled the same way as every
   * other flow in this suite. The no-token/malformed-token checks are direct
   * REST calls (proves SERVER-side enforcement, independent of the app's UI
   * gate — same pattern as `restSignUp` above) and consume no email budget
   * (rejected before any send). The acceptance case uses a REAL widget-solved
   * token read directly from the hidden `cf-turnstile-response` input
   * Cloudflare's own script creates once solved (documented default
   * behavior, `response-field: true`) — this avoids needing to navigate the
   * app through VerifyEmailPage's own router-state-gated UI (unreachable via
   * a bare `page.goto()`, and locally `enable_confirmations = false` means a
   * real sign-up establishes a session immediately, redirecting away from
   * that page before it could be used reliably). The token is read before it
   * is ever submitted anywhere, so it is still unconsumed (Turnstile tokens
   * are single-use at verification time, not at issuance).
   */
  test('resend verification: server rejects no-token and malformed-token requests; a real widget token is accepted', async ({
    page,
    request,
  }) => {
    const email = uniqueEmail('resend')
    // Deliberately UNCONFIRMED — resend verification targets exactly this state.
    const { data: created, error } = await admin.auth.admin.createUser({
      email,
      password: PASSWORD,
      email_confirm: false,
    })
    expect(error).toBeNull()
    if (created.user) createdUserIds.push(created.user.id)

    const noToken = await request.post(`${SUPABASE_URL}/auth/v1/resend`, {
      headers: { apikey: ANON_KEY, 'Content-Type': 'application/json' },
      data: { type: 'signup', email },
    })
    expect(noToken.ok()).toBe(false)
    const noTokenBody = await noToken.json()
    expect(JSON.stringify(noTokenBody).toLowerCase()).toContain('captcha')

    // The installed JS SDK's own `resend()` (see node_modules/@supabase/
    // auth-js/dist/module/GoTrueClient.js) sends the token over the wire as
    // `gotrue_meta_security.captcha_token` — NOT `options.captchaToken`,
    // which is only the SDK-level parameter name. Confirmed by reading the
    // SDK's actual request-building code, not assumed.
    //
    // This uses an EMPTY token string, not a garbage-but-present one
    // ("not-a-real-turnstile-token"): confirmed by direct reproduction, the
    // official Cloudflare "always passes validation" dummy secret this local
    // stack is configured with (per docs/security.md, 5S.3b) accepts ANY
    // non-empty token value — so a present-but-garbage token is (correctly,
    // by Cloudflare's own documented dummy-key behavior) ACCEPTED here, and
    // cannot be used to prove real content-level rejection locally. An empty
    // string is different: GoTrue itself treats it as "no captcha_token
    // found" before ever asking Cloudflare, so it is genuinely,
    // reproducibly rejected in this environment. Real malformed-TOKEN-VALUE
    // rejection (a real secret actually invalidating a garbage token) is
    // already proven against `moneiro-dev`'s real secret in
    // security-tests-remote/captchaRemoteBoundary.test.ts.
    const badToken = await request.post(`${SUPABASE_URL}/auth/v1/resend`, {
      headers: { apikey: ANON_KEY, 'Content-Type': 'application/json' },
      data: {
        type: 'signup',
        email,
        gotrue_meta_security: { captcha_token: '' },
      },
    })
    expect(badToken.ok()).toBe(false)
    const badTokenBody = await badToken.json()
    expect(JSON.stringify(badTokenBody).toLowerCase()).toContain('captcha')

    // A real, freshly-solved widget token — read directly off the DOM,
    // never submitted through any Auth call before this point.
    await page.goto('/auth/sign-up')
    await page.waitForTimeout(WIDGET_SOLVE_WAIT_MS)
    const realToken = await page
      .locator('[name="cf-turnstile-response"]')
      .inputValue()
    expect(realToken.length).toBeGreaterThan(0)

    const accepted = await request.post(`${SUPABASE_URL}/auth/v1/resend`, {
      headers: { apikey: ANON_KEY, 'Content-Type': 'application/json' },
      data: {
        type: 'signup',
        email,
        gotrue_meta_security: { captcha_token: realToken },
      },
    })
    expect(accepted.ok()).toBe(true)

    // No real external email — Mailpit captured it locally (per
    // supabase/config.toml's [local_smtp]); this only checks it arrived,
    // never reads its body/link.
    const arrived = await fetchLatestResetLink(email).catch(() => null)
    expect(
      arrived,
      'the real accepted resend must have queued a real (locally-captured) email',
    ).not.toBeNull()
  })

  test('ResetPasswordPage regression: a real recovery session (via the real PKCE flow) still completes without any captchaToken', async ({
    page,
  }) => {
    test.setTimeout(60000)
    const email = uniqueEmail('reset-regression')
    const { data: created } = await admin.auth.admin.createUser({
      email,
      password: PASSWORD,
      email_confirm: true,
    })
    expect(created.user).toBeTruthy()
    if (created.user) createdUserIds.push(created.user.id)

    // The app's Supabase client is configured for the PKCE flow
    // (src/lib/supabase/client.ts). PKCE binds the request and the
    // redemption to the same code_verifier, stored in THIS browser's
    // storage — so the reset request itself must be made by this same
    // browser page (via the real, captcha-gated ForgotPasswordPage, exactly
    // like a real user), not synthesized server-side. Server-side admin
    // link generation (auth.admin.generateLink) produces an older,
    // hash-fragment-based link that a PKCE-only client cannot consume —
    // confirmed by reproducing that exact "invalid or expired link" failure
    // before switching to this approach.
    await page.goto('/auth/forgot-password')
    await page.locator('input[type="email"]').fill(email)
    await waitForWidgetThenSubmit(page, /Trimite linkul|Send the link/i)
    await expect(
      page.getByRole('button', { name: /Trimite linkul|Send the link/i }),
    ).not.toBeVisible({
      timeout: 15000,
    })

    const resetLink = await fetchLatestResetLink(email)

    // Simulates the user clicking the real recovery email link, in the same
    // browser context that requested it — completes the real PKCE exchange,
    // no mock involved.
    await page.goto(resetLink, { timeout: 15000 })
    await expect(page).toHaveURL(/\/auth\/reset-password/, { timeout: 10000 })

    const passwords = page.locator('input[type="password"]')
    await passwords.nth(0).fill('NewPasswordAfterReset-1!')
    await passwords.nth(1).fill('NewPasswordAfterReset-1!')
    // updateUser() has no captchaToken parameter in the installed SDK (see
    // docs/security.md) — this submit proves that flow still works
    // unmodified even with CAPTCHA enabled project-wide. ResetPasswordPage
    // itself navigates to /app/today, but this admin-created user has never
    // completed onboarding, so ProtectedRoute's guard (src/components/routing/guards.tsx)
    // deterministically redirects it on to /onboarding — this is expected
    // app routing behavior, not a captcha-related concern.
    await page
      .getByRole('button', { name: /Salvează parola|Save password/i })
      .click()

    await expect(page).toHaveURL(/\/onboarding$/, { timeout: 10000 })
  })
})
