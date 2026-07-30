import { test as base, expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'

/**
 * Etapa 6A.3b — local E2E for the Free/Pro entitlement gate against the real
 * local Supabase stack (billing_customers/subscriptions seeded directly with
 * the service-role client, since those tables grant no client access at all —
 * exactly the same seeding technique 5S.5a's cache-isolation suite already
 * uses for accounts). Covers the four scenarios the gate requires:
 *   1. Free at the accounts limit -> the next creation shows PlanLimitDialog.
 *   2. Pro passes the Free limit -> the create succeeds.
 *   3. A downgraded-over-limit household keeps its existing data visible and
 *      blocks a new creation.
 *   4. A user switch (sign out A, sign in B in the same tab) never shows A's
 *      plan for B — mirrors 5S.5a's account-name cache-isolation guarantee,
 *      generalized to entitlements.
 *
 * Only ever run via `npm run test:e2e:dev-auth` (scripts/run-dev-auth-e2e.mjs).
 */

const test = base.extend<Record<string, never>, Record<string, never>>({})

const SUPABASE_URL = process.env.VITE_SUPABASE_URL ?? ''
const ANON_KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? ''
const SERVICE_ROLE_KEY = process.env.E2E_LOCAL_SERVICE_ROLE_KEY ?? ''

function assertLocalOnly(url: string): void {
  if (!url) throw new Error('VITE_SUPABASE_URL is not set — run via `npm run test:e2e:dev-auth`.')
  const { hostname } = new URL(url)
  const allowed = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1'
  if (!allowed) throw new Error(`Refusing to run: Supabase URL host "${hostname}" is not local.`)
}
assertLocalOnly(SUPABASE_URL)
if (!ANON_KEY) throw new Error('VITE_SUPABASE_PUBLISHABLE_KEY is not set.')
if (!SERVICE_ROLE_KEY) throw new Error('E2E_LOCAL_SERVICE_ROLE_KEY is not set.')

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY)
const PASSWORD = 'DevAuthEntitlements-1!'
const FREE_ACCOUNTS_LIMIT = 3

function uniqueEmail(label: string): string {
  return `dev-auth-ent-${label}-${Date.now()}-${Math.random().toString(36).slice(2)}@example.test`
}

async function fillAndSubmitSignIn(page: Page, email: string, password: string) {
  await page.goto('/auth/sign-in')
  await page.locator('input[type="email"]').fill(email)
  await page.locator('input[type="password"]').fill(password)
  await page.getByRole('button', { name: /Autentifică-te|Sign in/i }).click()
}

/** Creates + onboards an ephemeral user with `accountCount` accounts and an
 *  optional active Lemon Squeezy subscription (Pro). Returns the household id. */
async function setSubscriptionStatus(
  householdId: string,
  userId: string,
  status: 'active' | 'expired',
): Promise<string> {
  const lsCustomerId = `e2e-cust-${userId.slice(0, 8)}`
  await admin.from('billing_customers').upsert(
    { household_id: householdId, ls_customer_id: lsCustomerId },
    { onConflict: 'household_id' },
  )
  const lsSubscriptionId = `e2e-sub-${userId.slice(0, 8)}`
  const { error: subError } = await admin.from('subscriptions').upsert(
    {
      household_id: householdId,
      ls_customer_id: lsCustomerId,
      ls_subscription_id: lsSubscriptionId,
      variant_id: 'e2e-variant',
      status,
      renews_at: status === 'active' ? new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString() : null,
      provider_updated_at: new Date().toISOString(),
    },
    { onConflict: 'ls_subscription_id' },
  )
  if (subError) throw subError
  return lsSubscriptionId
}

/**
 * `accountCount` accounts are always seeded WHILE the household is Pro (a
 * real 6A.3a trigger fires on this direct authenticated insert exactly like
 * it would on any UI-originated one, so seeding more than the Free limit
 * requires it) — then, if `opts.pro` is false, downgraded back to Free
 * afterward, leaving pre-existing accounts a genuinely-downgraded household
 * would have.
 */
async function setUpHousehold(
  email: string,
  accountCount: number,
  opts: { pro?: boolean } = {},
): Promise<{ userId: string; householdId: string }> {
  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
  })
  if (createErr || !created.user) throw createErr ?? new Error('user creation returned no user')
  const userId = created.user.id

  const setupClient = createClient(SUPABASE_URL, ANON_KEY)
  const { error: signInError } = await setupClient.auth.signInWithPassword({ email, password: PASSWORD })
  if (signInError) throw signInError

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

  const { data: householdId, error: rpcError } = await setupClient.rpc('ensure_personal_setup')
  if (rpcError || !householdId) throw rpcError ?? new Error('ensure_personal_setup returned no household')

  // Pro while seeding, whenever more than the Free limit is being seeded, or
  // when the caller wants a genuinely Pro household — either way the trigger
  // must see an active subscription for inserts beyond the Free limit.
  const needsProDuringSeed = opts.pro || accountCount > FREE_ACCOUNTS_LIMIT
  if (needsProDuringSeed) await setSubscriptionStatus(householdId, userId, 'active')

  for (let i = 0; i < accountCount; i++) {
    const { error: accountError } = await setupClient.from('accounts').insert({
      household_id: householdId,
      name: `Seed-${i}-${Date.now()}`,
      type: 'checking',
      currency: 'MDL',
      initial_balance: '0',
    })
    if (accountError) throw accountError
  }

  // Downgrade back to Free once seeding is done, unless the caller actually
  // wants a Pro household.
  if (needsProDuringSeed && !opts.pro) await setSubscriptionStatus(householdId, userId, 'expired')

  await setupClient.auth.signOut()
  return { userId, householdId }
}

async function openAccountWizard(page: Page) {
  await page.getByRole('button', { name: /^Add$|^Adaugă$/ }).click()
  // Scoped to the "what would you like to add" sheet — the Money page itself
  // may also expose its own "Account" CTA with the same accessible name.
  await page
    .getByRole('dialog', { name: /^What would you like to add\?$|^Ce vrei să adaugi\?$/ })
    .getByRole('button', { name: /^Account$|^Cont$/ })
    .click()
}

async function walkAccountWizardToReview(page: Page, name: string) {
  await page.getByRole('button', { name: /^Cash$|^Numerar$/ }).click()
  await page.getByRole('button', { name: /^Continue$|^Continuă$/ }).click()
  await page.getByLabel(/^Name$|^Nume$/).fill(name)
  await page.getByRole('button', { name: /^Continue$|^Continuă$/ }).click()
  await page.getByRole('button', { name: /^Continue$|^Continuă$/ }).click()
}

test.describe('entitlement limit gate (6A.3b) — local, real Supabase', () => {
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

  test('Free at the accounts limit: the next creation shows the plan-limit dialog, not a raw DB error', async ({ page }) => {
    test.setTimeout(60000)
    const email = uniqueEmail('free-at-limit')
    const { userId } = await setUpHousehold(email, FREE_ACCOUNTS_LIMIT)
    createdUserIds.push(userId)

    await fillAndSubmitSignIn(page, email, PASSWORD)
    await expect(page).toHaveURL(/\/app\/today$/, { timeout: 15000 })

    await openAccountWizard(page)
    await walkAccountWizardToReview(page, `Blocked-${Date.now()}`)
    await page.getByRole('button', { name: /^Save$|^Salvează$/ }).click()

    // The capLine copy is unique to PlanLimitDialog — distinguishes it from
    // AccountWizard's own still-open Modal (also role=dialog).
    await expect(
      page.getByText(/Free plan allows up to|Planul Free permite până la/),
    ).toBeVisible({ timeout: 10000 })
    // Never a raw Postgres/PostgREST error string leaked into the UI.
    await expect(page.locator('body')).not.toContainText('MN001')
    await expect(page.locator('body')).not.toContainText('entitlement_limit_exceeded')
  })

  test('Pro passes the Free limit: a 4th account is created successfully', async ({ page }) => {
    test.setTimeout(60000)
    const email = uniqueEmail('pro-passes-limit')
    const { userId } = await setUpHousehold(email, FREE_ACCOUNTS_LIMIT, { pro: true })
    createdUserIds.push(userId)

    await fillAndSubmitSignIn(page, email, PASSWORD)
    await expect(page).toHaveURL(/\/app\/today$/, { timeout: 15000 })

    const accountName = `Pro-4th-${Date.now()}`
    await openAccountWizard(page)
    await walkAccountWizardToReview(page, accountName)
    await page.getByRole('button', { name: /^Save$|^Salvează$/ }).click()

    // No plan-limit dialog for Pro.
    await expect(page.getByText(/Free plan allows up to|Planul Free permite până la/)).not.toBeVisible()
    await page.goto('/app/money')
    await expect(page.getByText(accountName)).toBeVisible({ timeout: 10000 })
  })

  test('downgrade over the limit: existing accounts stay visible; a new creation is still blocked', async ({ page }) => {
    test.setTimeout(60000)
    const email = uniqueEmail('downgrade-over-limit')
    // Already over the Free limit (4 accounts, no subscription -> Free).
    const { userId } = await setUpHousehold(email, FREE_ACCOUNTS_LIMIT + 1)
    createdUserIds.push(userId)

    await fillAndSubmitSignIn(page, email, PASSWORD)
    await expect(page).toHaveURL(/\/app\/today$/, { timeout: 15000 })

    await page.goto('/app/money')
    await expect(page.getByText(/Seed-0-/)).toBeVisible({ timeout: 10000 })
    await expect(page.getByText(/Seed-3-/)).toBeVisible({ timeout: 10000 })

    await openAccountWizard(page)
    await walkAccountWizardToReview(page, `Blocked-downgrade-${Date.now()}`)
    await page.getByRole('button', { name: /^Save$|^Salvează$/ }).click()

    await expect(
      page.getByText(/Free plan allows up to|Planul Free permite până la/),
    ).toBeVisible({ timeout: 10000 })
  })

  test('a user switch never shows the previous user\'s plan (mirrors 5S.5a cache isolation)', async ({ page }) => {
    test.setTimeout(60000)
    const emailPro = uniqueEmail('switch-pro')
    const emailFree = uniqueEmail('switch-free')
    const { userId: userIdPro } = await setUpHousehold(emailPro, 0, { pro: true })
    const { userId: userIdFree } = await setUpHousehold(emailFree, 0)
    createdUserIds.push(userIdPro, userIdFree)

    // --- Pro user signs in and sees Pro in Settings. ---
    await fillAndSubmitSignIn(page, emailPro, PASSWORD)
    await expect(page).toHaveURL(/\/app\/today$/, { timeout: 15000 })
    await page.goto('/app/settings')
    await expect(page.getByText('Pro', { exact: true })).toBeVisible({ timeout: 10000 })

    // --- Sign out (the sidebar nav one — Settings also has its own Account
    // card sign-out button with the same accessible name). ---
    await page.getByRole('complementary').getByRole('button', { name: /Deconectare|Sign out/i }).click()
    await expect(page).toHaveURL(/\/auth\/sign-in$/, { timeout: 10000 })

    // --- Free user signs in, SAME tab. Never shows the Pro badge, not even transiently. ---
    await fillAndSubmitSignIn(page, emailFree, PASSWORD)
    await expect(page).toHaveURL(/\/app\/today$/, { timeout: 15000 })
    await page.goto('/app/settings')

    // Precise element-level check (not a whole-page text scan): the plan
    // badge itself must never read "Pro" — the static "benefits from Pro"
    // household-benefit copy legitimately contains that word regardless of
    // plan, so a page-wide substring check would false-positive on it.
    const deadline = Date.now() + 4000
    while (Date.now() < deadline) {
      const leaked = await page.getByText('Pro', { exact: true }).isVisible().catch(() => false)
      expect(leaked, "Pro user's plan badge leaked into the Free user's tab").toBe(false)
      if (await page.getByText('Free', { exact: true }).isVisible().catch(() => false)) break
      await page.waitForTimeout(100)
    }
    await expect(page.getByText('Free', { exact: true })).toBeVisible({ timeout: 10000 })
  })
})
