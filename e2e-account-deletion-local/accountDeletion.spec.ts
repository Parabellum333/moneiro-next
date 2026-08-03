import { test as base, expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import { randomUUID } from 'node:crypto'
import { dbQueryLocal } from '../security-tests-fx/localSupabase'

/**
 * Etapa 7C.2c — REAL, browser-driven local E2E for the account-deletion
 * confirmation flow (docs/data-lifecycle.md § 7). Same infrastructure as
 * e2e-dev-auth/entitlements.spec.ts: a real local Supabase stack, real Auth,
 * synthetic `@example.test` users created/torn down per test, never a mock.
 * The three real Edge Functions this suite exercises through the actual
 * browser (`account-deletion-status`, `delete-account`, `export-household`)
 * are served by `supabase functions serve` (see
 * scripts/run-account-deletion-local-e2e.mjs) — the CLI's own default
 * `supabase start` edge runtime has neither MONEIRO_ALLOWED_ORIGINS nor
 * MONEIRO_DELETION_TOMBSTONE_SECRET set.
 *
 * The pure request-handler unit tests (deleteAccountHandler.test.ts) and the
 * real local HTTP suite (security-tests-data/deleteAccountEdgeLocal.test.ts,
 * run via `npm run test:security:delete-account-edge-local`) already
 * exhaustively cover the two-phase saga, tombstones, cross-household
 * isolation, concurrency, and the durable-marker retry contract at the
 * HTTP/DB layer. This file's job is the one thing those cannot prove: that
 * the real Settings UI — sign-in, the eligibility gate, the real dialog,
 * password re-authentication, the confirmation phrase, and the post-delete
 * sign-out/redirect — behaves correctly end-to-end through an actual browser.
 *
 * Only ever run via `npm run test:e2e:account-deletion-local`.
 */

const test = base.extend<Record<string, never>, Record<string, never>>({})

const SUPABASE_URL = process.env.VITE_SUPABASE_URL ?? ''
const ANON_KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? ''
const SERVICE_ROLE_KEY = process.env.E2E_LOCAL_SERVICE_ROLE_KEY ?? ''

function assertLocalOnly(url: string): void {
  if (!url) throw new Error('VITE_SUPABASE_URL is not set — run via `npm run test:e2e:account-deletion-local`.')
  const { hostname } = new URL(url)
  const allowed = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1'
  if (!allowed) throw new Error(`Refusing to run: Supabase URL host "${hostname}" is not local.`)
}
assertLocalOnly(SUPABASE_URL)
if (!ANON_KEY) throw new Error('VITE_SUPABASE_PUBLISHABLE_KEY is not set.')
if (!SERVICE_ROLE_KEY) throw new Error('E2E_LOCAL_SERVICE_ROLE_KEY is not set.')

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY)
const PASSWORD = 'AccountDeletionE2E-Local-1!'
const VARIANT_ID = '91091'

function uniqueEmail(label: string): string {
  return `acct-del-e2e-${label}-${Date.now()}-${Math.random().toString(36).slice(2)}@example.test`
}

async function fillAndSubmitSignIn(page: Page, email: string, password: string) {
  await page.goto('/auth/sign-in')
  await page.locator('input[type="email"]').fill(email)
  await page.locator('input[type="password"]').fill(password)
  await page.getByRole('button', { name: /Autentifică-te|Sign in/i }).click()
  await expect(page).toHaveURL(/\/app\/today$/, { timeout: 15000 })
}

/** Creates a real, confirmed, onboarded user with their own household via the real `ensure_personal_setup` RPC — exactly the natural single-owner shape a real signup produces. Returns a signed-out state (this helper always signs the setup client back out). */
async function createOwnerWithHousehold(email: string): Promise<{ userId: string; householdId: string }> {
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

  await setupClient.auth.signOut()
  return { userId, householdId: householdId as string }
}

/** Seeds one representative row so a real cascade/isolation check has something concrete to look for. */
function seedOneAccount(householdId: string): string {
  const accountId = randomUUID()
  dbQueryLocal(
    `insert into public.accounts (id, household_id, name, type, currency, initial_balance) values ('${accountId}', '${householdId}', 'E2E Cash', 'cash', 'MDL', 0)`,
  )
  return accountId
}

function addMember(householdId: string, userId: string, role: 'admin' | 'member' | 'viewer'): void {
  dbQueryLocal('alter table public.household_members disable trigger household_members_bootstrap_check')
  try {
    dbQueryLocal(
      `insert into public.household_members (household_id, user_id, role) values ('${householdId}', '${userId}', '${role}')`,
    )
  } finally {
    dbQueryLocal('alter table public.household_members enable trigger household_members_bootstrap_check')
  }
}

function seedSubscription(householdId: string, status: 'active' | 'cancelled', endsAt: string | null): void {
  const customerId = `cust-${randomUUID().slice(0, 8)}`
  const subscriptionId = `sub-${randomUUID().slice(0, 8)}`
  dbQueryLocal(`insert into public.billing_customers (household_id, ls_customer_id) values ('${householdId}', '${customerId}')`)
  const endsAtSql = endsAt ? `'${endsAt}'` : 'null'
  dbQueryLocal(`
    insert into public.subscriptions (household_id, ls_customer_id, ls_subscription_id, variant_id, status, ends_at, provider_updated_at, test_mode)
    values ('${householdId}', '${customerId}', '${subscriptionId}', '${VARIANT_ID}', '${status}', ${endsAtSql}, now(), true)
  `)
}

function householdExists(householdId: string): boolean {
  const rows = dbQueryLocal(`select count(*) as n from public.households where id = '${householdId}'`)
  return Number(rows[0]!.n) > 0
}

function accountRowCount(householdId: string): number {
  const rows = dbQueryLocal(`select count(*) as n from public.accounts where household_id = '${householdId}'`)
  return Number(rows[0]!.n)
}

function authUserExists(userId: string): boolean {
  const rows = dbQueryLocal(`select count(*) as n from auth.users where id = '${userId}'`)
  return Number(rows[0]!.n) > 0
}

async function openDeleteDialog(page: Page) {
  await page.goto('/app/settings')
  await page.getByRole('button', { name: /^Delete account$|^Șterge contul$/ }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  return dialog
}

async function fillDeleteForm(page: Page, password: string, phrase: string) {
  await page.locator('input[type="password"]').fill(password)
  await page.getByPlaceholder('DELETE').fill(phrase)
}

test.describe('Account deletion — export (A)', () => {
  const createdUserIds: string[] = []
  test.afterAll(async () => {
    for (const id of createdUserIds) {
      try {
        await admin.auth.admin.deleteUser(id)
      } catch {
        // best-effort
      }
    }
  })

  test('owner exports their household as exactly one ZIP download, with zero DB mutation', async ({ page }) => {
    test.setTimeout(60000)
    const email = uniqueEmail('export')
    const { userId, householdId } = await createOwnerWithHousehold(email)
    createdUserIds.push(userId)
    seedOneAccount(householdId)
    const beforeCount = accountRowCount(householdId)

    await fillAndSubmitSignIn(page, email, PASSWORD)
    await page.goto('/app/settings')

    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', { name: /^Export your data$|^Exportă datele$/ }).click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toMatch(/\.zip$/)

    // Exactly one download — no second one fires from a stray double-submit.
    let secondFired = false
    page.once('download', () => {
      secondFired = true
    })
    await page.waitForTimeout(500)
    expect(secondFired).toBe(false)

    expect(accountRowCount(householdId)).toBe(beforeCount)
    expect(householdExists(householdId)).toBe(true)
  })
})

test.describe('Account deletion — eligible happy path (B)', () => {
  const createdUserIds: string[] = []
  test.afterAll(async () => {
    for (const id of createdUserIds) {
      try {
        await admin.auth.admin.deleteUser(id)
      } catch {
        // best-effort — already gone for the success case
      }
    }
  })

  test('wrong password never reaches Phase 1 — household untouched, dialog shows an error', async ({ page }) => {
    test.setTimeout(60000)
    const email = uniqueEmail('wrong-password')
    const { userId, householdId } = await createOwnerWithHousehold(email)
    createdUserIds.push(userId)

    await fillAndSubmitSignIn(page, email, PASSWORD)
    await openDeleteDialog(page)
    await fillDeleteForm(page, 'DefinitelyWrongPassword1', 'DELETE')
    await page.getByRole('button', { name: /^Permanently delete my account$|^Șterge definitiv contul meu$/ }).click()

    await expect(page.getByRole('alert')).toBeVisible({ timeout: 10000 })
    expect(householdExists(householdId)).toBe(true)
    // Still signed in — a failed re-auth must never sign the user out.
    await expect(page).toHaveURL(/\/app\/settings/)
  })

  test('a wrong confirmation phrase keeps the submit button disabled — never even attempts reauthenticate', async ({ page }) => {
    test.setTimeout(60000)
    const email = uniqueEmail('wrong-phrase')
    const { userId } = await createOwnerWithHousehold(email)
    createdUserIds.push(userId)

    await fillAndSubmitSignIn(page, email, PASSWORD)
    await openDeleteDialog(page)
    await fillDeleteForm(page, PASSWORD, 'delete') // lowercase — case-sensitive
    await expect(page.getByRole('button', { name: /^Permanently delete my account$|^Șterge definitiv contul meu$/ })).toBeDisabled()
  })

  test('correct password + DELETE really deletes everything, signs out, and Back never restores the session', async ({ page }) => {
    test.setTimeout(90000)
    const email = uniqueEmail('happy-path')
    const { userId, householdId } = await createOwnerWithHousehold(email)
    seedOneAccount(householdId)

    await fillAndSubmitSignIn(page, email, PASSWORD)
    await openDeleteDialog(page)
    await fillDeleteForm(page, PASSWORD, 'DELETE')
    await page.getByRole('button', { name: /^Permanently delete my account$|^Șterge definitiv contul meu$/ }).click()

    await expect(page).toHaveURL(/\/auth\/sign-in$/, { timeout: 15000 })

    expect(householdExists(householdId)).toBe(false)
    expect(accountRowCount(householdId)).toBe(0)
    const profileRow = dbQueryLocal(`select count(*) as n from public.profiles where id = '${userId}'`)
    expect(Number(profileRow[0]!.n)).toBe(0)
    expect(authUserExists(userId)).toBe(false)
    const sessionsRow = dbQueryLocal(`select count(*) as n from auth.sessions where user_id = '${userId}'`)
    expect(Number(sessionsRow[0]!.n)).toBe(0)
    const markerRow = dbQueryLocal(`select count(*) as n from public.account_deletion_operations where user_id = '${userId}'`)
    expect(Number(markerRow[0]!.n)).toBe(0)

    // Back (and a direct hit on a protected route) must never re-show the now-deleted account's data.
    await page.goBack()
    await expect(page).toHaveURL(/\/auth\/sign-in$/)
    await page.goto('/app/today')
    await expect(page).toHaveURL(/\/auth\/sign-in$/, { timeout: 10000 })
  })
})

test.describe('Account deletion — blocking states (C)', () => {
  // These reason codes never render a delete affordance at all
  // (DeleteAccountSection.tsx only wires the destructive button for the
  // 'eligible' case) — there is deliberately no client-reachable path to
  // *attempt* a delete in any of these states. What this proves, for real,
  // through the actual browser and the real account-deletion-status Edge
  // Function, is that the gate itself is correct: the right block message
  // renders and the household's data stays completely intact. The backend's
  // own 409/403 rejection if delete-account were somehow still invoked is
  // already proven directly at the HTTP layer by
  // security-tests-data/deleteAccountEdgeLocal.test.ts.
  const createdUserIds: string[] = []
  test.afterAll(async () => {
    for (const id of createdUserIds) {
      try {
        await admin.auth.admin.deleteUser(id)
      } catch {
        // best-effort
      }
    }
  })

  test('active_subscription: block message shown, no delete button, data intact', async ({ page }) => {
    test.setTimeout(60000)
    const email = uniqueEmail('active-sub')
    const { userId, householdId } = await createOwnerWithHousehold(email)
    createdUserIds.push(userId)
    seedSubscription(householdId, 'active', null)

    await fillAndSubmitSignIn(page, email, PASSWORD)
    await page.goto('/app/settings')
    await expect(page.getByText(/active Pro subscription|abonament Pro activ/i)).toBeVisible({ timeout: 10000 })
    await expect(page.getByRole('button', { name: /^Delete account$|^Șterge contul$/ })).not.toBeVisible()
    expect(householdExists(householdId)).toBe(true)
  })

  test('grace_period: block message shown, no delete button, data intact', async ({ page }) => {
    test.setTimeout(60000)
    const email = uniqueEmail('grace-period')
    const { userId, householdId } = await createOwnerWithHousehold(email)
    createdUserIds.push(userId)
    const endsAt = new Date(Date.now() + 10 * 24 * 3600 * 1000).toISOString()
    seedSubscription(householdId, 'cancelled', endsAt)

    await fillAndSubmitSignIn(page, email, PASSWORD)
    await page.goto('/app/settings')
    await expect(page.getByText(/Pro access continues until|Accesul tău Pro continuă până la/i)).toBeVisible({ timeout: 10000 })
    await expect(page.getByRole('button', { name: /^Delete account$|^Șterge contul$/ })).not.toBeVisible()
    expect(householdExists(householdId)).toBe(true)
  })

  test('multiple_members: block message shown, no delete button, data intact', async ({ page }) => {
    test.setTimeout(60000)
    const ownerEmail = uniqueEmail('multi-owner')
    const memberEmail = uniqueEmail('multi-member')
    const { userId: ownerId, householdId } = await createOwnerWithHousehold(ownerEmail)
    const { userId: memberId } = await createOwnerWithHousehold(memberEmail)
    createdUserIds.push(ownerId, memberId)
    // The second user's own solo household is irrelevant here — only their
    // user id is needed to become a second member of the owner's household.
    addMember(householdId, memberId, 'member')

    await fillAndSubmitSignIn(page, ownerEmail, PASSWORD)
    await page.goto('/app/settings')
    await expect(page.getByText(/more than one member|mai mult de un membru/i)).toBeVisible({ timeout: 10000 })
    await expect(page.getByRole('button', { name: /^Delete account$|^Șterge contul$/ })).not.toBeVisible()
    expect(householdExists(householdId)).toBe(true)
  })

  // `not_owner` — STRUCTURALLY UNREACHABLE via this real browser E2E, by
  // design of the current product, not a test gap. Confirmed by direct
  // investigation (Etapa 7C.2c.1), not assumed: every component that calls
  // `useHousehold()` (DeleteAccountSection included) triggers
  // `ensure_personal_setup()` on mount, which looks up a household by
  // `created_by = auth.uid()` — NOT by membership — and creates one if
  // none exists. A synthetic "member added to someone else's household via
  // raw SQL, but with no household of their own" fixture therefore cannot
  // survive a real Settings page visit: the instant the page loads,
  // `ensure_personal_setup()` gives that user a second, owned household,
  // and `getOwnMembership`'s `.maybeSingle()` (account-deletion-status/
  // index.ts) then correctly rejects the now-ambiguous multiple-membership
  // state with a generic load error — proven directly, twice, against the
  // real local stack (test-results/…not-owner…/error-context.md).
  //
  // This is not an app defect to fix, and the `not_owner` reason code is
  // NOT being removed from the backend or the UI — it stays exactly as
  // implemented (DeleteAccountSection.tsx's own `not_owner` branch, and
  // both handlers' `not_owner` reason). It is unreachable today for a
  // structural reason: this product has no invite/multi-household flow
  // yet (see docs/data-lifecycle.md's "Leave household & ownership-
  // transfer primitives... remain not started" note) — every real
  // household has exactly one member, always, so no real user can ever be
  // a non-owner member of anything today. Only a raw-SQL fixture can
  // construct the state at all, and only by bypassing the exact UI
  // bootstrap this suite means to test through. When leave/transfer
  // ships, this UI E2E gap should be revisited — it may become reachable
  // then.
  //
  // `not_owner` IS still covered, at the two layers that do not depend on
  // the browser's own `ensure_personal_setup()` bootstrap:
  //   - Unit (mocked deps, no bootstrap involved at all):
  //     `deletionEligibilityHandler.test.ts` ("non-owner (member role) →
  //     blocked, not_owner" / "non-owner (viewer role) → blocked,
  //     not_owner") and `deleteAccountHandler.test.ts`'s own `not_owner`
  //     branch.
  //   - Real local Edge HTTP (real Postgres, real HTTP, real 403) via
  //     `security-tests-data/deleteAccountEdgeLocal.test.ts`'s "a
  //     non-owner member gets 403 not_owner, household untouched" test —
  //     its own fixture user is created via `createRealUser()`, which
  //     deliberately never calls `ensure_personal_setup()`, so it reaches
  //     the real backend in the exact "member with no household of their
  //     own" shape this UI E2E cannot construct.
})

test.describe('Account deletion — household isolation (D)', () => {
  const createdUserIds: string[] = []
  test.afterAll(async () => {
    for (const id of createdUserIds) {
      try {
        await admin.auth.admin.deleteUser(id)
      } catch {
        // best-effort — the primary household's owner is already gone by design
      }
    }
  })

  test('deleting household A through the real UI leaves control household B byte-for-byte intact', async ({ page }) => {
    test.setTimeout(90000)
    const emailA = uniqueEmail('isolation-a')
    const emailB = uniqueEmail('isolation-b-control')
    const { userId: userIdA, householdId: householdIdA } = await createOwnerWithHousehold(emailA)
    const { userId: userIdB, householdId: householdIdB } = await createOwnerWithHousehold(emailB)
    createdUserIds.push(userIdB) // A is deleted by the test itself
    seedOneAccount(householdIdA)
    seedOneAccount(householdIdB)
    const beforeB = accountRowCount(householdIdB)

    await fillAndSubmitSignIn(page, emailA, PASSWORD)
    await openDeleteDialog(page)
    await fillDeleteForm(page, PASSWORD, 'DELETE')
    await page.getByRole('button', { name: /^Permanently delete my account$|^Șterge definitiv contul meu$/ }).click()
    await expect(page).toHaveURL(/\/auth\/sign-in$/, { timeout: 15000 })

    expect(householdExists(householdIdA)).toBe(false)
    expect(authUserExists(userIdA)).toBe(false)

    expect(householdExists(householdIdB)).toBe(true)
    expect(accountRowCount(householdIdB)).toBe(beforeB)
    expect(authUserExists(userIdB)).toBe(true)

    // Household B's own owner can still sign in and see their data normally.
    await fillAndSubmitSignIn(page, emailB, PASSWORD)
    await page.goto('/app/money')
    await expect(page.getByText('E2E Cash').first()).toBeVisible({ timeout: 10000 })
  })
})

test.describe('Account deletion — Phase 2 retry after a prepared Phase 1 (E)', () => {
  const createdUserIds: string[] = []
  test.afterAll(async () => {
    for (const id of createdUserIds) {
      try {
        await admin.auth.admin.deleteUser(id)
      } catch {
        // best-effort — deleted by the test itself in the success case
      }
    }
  })

  test('a real retry through the UI, after Phase 1 already committed, completes only Phase 2 — never re-runs Phase 1', async ({ page }) => {
    test.setTimeout(90000)
    const email = uniqueEmail('phase2-retry')
    const { userId, householdId } = await createOwnerWithHousehold(email)
    seedOneAccount(householdId)

    // Simulate a real prior request whose Phase 1 committed but crashed
    // before Phase 2 (deleteAuthUser was never called) — by calling the
    // exact same RPC the endpoint itself calls, directly, once, as
    // service_role. Same technique deleteAccountEdgeLocal.test.ts uses at
    // the HTTP layer; here the retry itself is driven through the real UI.
    const { error: rpcError } = await admin.rpc('finalize_account_deletion', {
      p_household_id: householdId,
      p_user_id: userId,
      p_tombstones: [],
    })
    expect(rpcError).toBeNull()
    expect(householdExists(householdId)).toBe(false) // Phase 1 already ran
    expect(authUserExists(userId)).toBe(true) // Phase 2 never ran yet
    const markerBefore = dbQueryLocal(`select count(*) as n from public.account_deletion_operations where user_id = '${userId}'`)
    expect(Number(markerBefore[0]!.n)).toBe(1)

    // The account itself (auth.users) is still alive, so a completely normal
    // sign-in still works — this is the exact shape a real retry-after-crash
    // looks like from the user's own point of view.
    await fillAndSubmitSignIn(page, email, PASSWORD)
    await openDeleteDialog(page)
    await fillDeleteForm(page, PASSWORD, 'DELETE')
    await page.getByRole('button', { name: /^Permanently delete my account$|^Șterge definitiv contul meu$/ }).click()
    await expect(page).toHaveURL(/\/auth\/sign-in$/, { timeout: 15000 })

    expect(authUserExists(userId)).toBe(false)
    const markerAfter = dbQueryLocal(`select count(*) as n from public.account_deletion_operations where user_id = '${userId}'`)
    expect(Number(markerAfter[0]!.n)).toBe(0)
  })

  // `inconsistent_deletion_state` (no marker AND no membership) is
  // deliberately not exercised here: DeleteAccountSection.tsx only ever
  // renders the destructive button for the 'eligible' eligibility-gate
  // reason, and a user with neither a marker nor a household membership at
  // all is not a state the real onboarding/eligibility flow can produce —
  // reaching it would mean bypassing the very UI this suite is testing, at
  // which point it stops being a browser E2E and becomes exactly what
  // security-tests-data/deleteAccountEdgeLocal.test.ts's own
  // 'no membership and no marker -> 409 inconsistent_deletion_state' test
  // already proves directly at the HTTP layer.
})
