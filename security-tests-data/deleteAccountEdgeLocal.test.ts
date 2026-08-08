import type { ChildProcess } from 'node:child_process'
import { createHmac, randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  assertLocalOnly,
  dbQueryLocal,
  getLocalSupabaseConfig,
  removeStaleContainer,
  startFunctionsServe,
  writeTempEnvFile,
} from '../security-tests-fx/localSupabase'
import type { LocalConfig } from '../security-tests-fx/localSupabase'

/**
 * Etapa 7C.2b — real local HTTP coverage of the DEPLOYED delete-account and
 * (tombstone-aware) lemon-squeezy-webhook Edge Functions, served locally via
 * `npx supabase functions serve`, same infrastructure as
 * checkoutPortalEdgeLocal.test.ts/exportHouseholdEdgeLocal.test.ts.
 *
 * This is REAL, DESTRUCTIVE local testing: every user deleted here is a
 * synthetic, freshly-created-for-this-run `@example.test` fixture (created
 * via a real `signUp()`, exactly like production), never a real account, and
 * assertLocalOnly() runs before any request. The whole point of this suite
 * is to prove the two-phase saga's real behavior — the pure handler's own
 * unit tests (deleteAccountHandler.test.ts) already cover every branch with
 * mocked deps; this suite is the one thing a mock cannot prove: that the
 * REAL cascade, the REAL Auth Admin API, the REAL RLS/session checks, and
 * the REAL tombstone-aware webhook all behave exactly as designed together.
 */

const READY_TIMEOUT_MS = 30_000
const STORE_ID = '81081'
const VARIANT_ID = '91091'
const CHECKOUT_HOST = 'moneiro-delete-edge-local-test.lemonsqueezy.com'
const APP_URL = 'https://app.moneiro-delete-edge-local-test.example'
const ALLOWED_ORIGIN = 'https://app.moneiro-delete-edge-local-test.example'
const PASSWORD = 'DeleteAccountEdgeLocalTest-1!'
const WEBHOOK_SECRET = 'delete-edge-local-webhook-secret-do-not-reuse'
const TOMBSTONE_SECRET = 'delete-edge-local-tombstone-secret-do-not-reuse'

interface HttpResponse {
  status: number
  body: unknown
}

async function callDeleteAccount(apiUrl: string, opts: { token?: string | null; body?: unknown } = {}): Promise<HttpResponse> {
  // Etapa 10C.6a/b — Connection: close avoids a confirmed, intermittent
  // `UND_ERR_SOCKET` keep-alive race against the local Edge Runtime/Kong;
  // never a retry (a socket close doesn't prove deletion wasn't already
  // applied). Local test transport only, never production.
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Connection: 'close' }
  if (opts.token !== null) headers.Authorization = `Bearer ${opts.token ?? ''}`
  const res = await fetch(`${apiUrl}/functions/v1/delete-account`, {
    method: 'POST',
    headers,
    body: JSON.stringify(opts.body ?? { confirmation: 'DELETE' }),
  })
  const text = await res.text()
  let parsed: unknown = text
  try {
    parsed = text ? JSON.parse(text) : null
  } catch {
    // keep raw text
  }
  return { status: res.status, body: parsed }
}

function signWebhook(body: string): string {
  return createHmac('sha256', WEBHOOK_SECRET).update(body, 'utf8').digest('hex')
}

async function callWebhook(apiUrl: string, body: string, opts: { signature?: string | null } = {}): Promise<HttpResponse> {
  // Etapa 10C.6a/b — see callDeleteAccount's own comment above.
  const parsedEventName = JSON.parse(body).meta.event_name as string
  const headers: Record<string, string> = { 'Content-Type': 'application/json', 'X-Event-Name': parsedEventName, Connection: 'close' }
  headers['X-Signature'] = opts.signature !== undefined ? (opts.signature ?? '') : signWebhook(body)
  const res = await fetch(`${apiUrl}/functions/v1/lemon-squeezy-webhook`, { method: 'POST', headers, body })
  const text = await res.text()
  let parsed: unknown = text
  try {
    parsed = text ? JSON.parse(text) : null
  } catch {
    // keep raw text
  }
  return { status: res.status, body: parsed }
}

async function createRealUser(anon: ReturnType<typeof createClient>): Promise<{ id: string; email: string; token: string }> {
  const email = `delete-edge-local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`
  const signUp = await anon.auth.signUp({ email, password: PASSWORD })
  if (signUp.error) throw signUp.error
  let token = signUp.data.session?.access_token ?? null
  let id = signUp.data.user?.id ?? null
  if (!token) {
    const signIn = await anon.auth.signInWithPassword({ email, password: PASSWORD })
    if (signIn.error) throw signIn.error
    token = signIn.data.session.access_token
    id = signIn.data.user.id
  }
  if (!token || !id) throw new Error('could not establish a session for a delete-account-edge-local test user')
  return { id, email, token }
}

/** A FRESH signInWithPassword — the exact call the re-authentication contract depends on, never reusing signUp's own session. */
async function freshReauthToken(anon: ReturnType<typeof createClient>, email: string): Promise<string> {
  const signIn = await anon.auth.signInWithPassword({ email, password: PASSWORD })
  if (signIn.error) throw signIn.error
  return signIn.data.session.access_token
}

function createHousehold(ownerId: string, name = 'Delete Edge Local Test'): string {
  const householdId = randomUUID()
  dbQueryLocal(`insert into public.households (id, created_by, base_currency, name) values ('${householdId}', '${ownerId}', 'RON', '${name}')`)
  dbQueryLocal(`alter table public.household_members disable trigger household_members_bootstrap_check`)
  try {
    dbQueryLocal(`insert into public.household_members (household_id, user_id, role) values ('${householdId}', '${ownerId}', 'owner')`)
  } finally {
    dbQueryLocal(`alter table public.household_members enable trigger household_members_bootstrap_check`)
  }
  return householdId
}

function addMember(householdId: string, userId: string, role: 'admin' | 'member' | 'viewer'): void {
  dbQueryLocal(`alter table public.household_members disable trigger household_members_bootstrap_check`)
  try {
    dbQueryLocal(`insert into public.household_members (household_id, user_id, role) values ('${householdId}', '${userId}', '${role}')`)
  } finally {
    dbQueryLocal(`alter table public.household_members enable trigger household_members_bootstrap_check`)
  }
}

/** A representative spread of household-scoped tables (all sharing the identical `household_id references households on delete cascade` FK shape, per this etapa's own audit — see the migration's header comment) PLUS two of the four auth.users-RESTRICT tables, seeded directly. */
function seedRepresentativeData(householdId: string, ownerId: string): void {
  dbQueryLocal(`
    do $$
    declare
      v_account_id uuid := gen_random_uuid();
      v_category_id uuid := gen_random_uuid();
    begin
      insert into public.accounts (id, household_id, name, type, currency, initial_balance)
      values (v_account_id, '${householdId}', 'Test Cash', 'cash', 'RON', 100);
      insert into public.categories (id, household_id, key, name, kind)
      values (v_category_id, '${householdId}', null, 'Test Category', 'expense');
      insert into public.transactions (id, household_id, account_id, category_id, type, amount, currency, base_amount, base_currency, occurred_at, status)
      values (gen_random_uuid(), '${householdId}', v_account_id, v_category_id, 'expense', 25.00, 'RON', 25.00, 'RON', '2026-01-15', 'cleared');
      insert into public.bank_statement_imports (id, household_id, account_id, currency, format, file_hash, status, imported_by, client_request_id)
      values (gen_random_uuid(), '${householdId}', v_account_id, 'RON', 'manual', 'abcdef1234567890', 'staging', '${ownerId}', gen_random_uuid());
      insert into public.statement_import_profiles (id, household_id, created_by, name, date_format, decimal_separator, sign_convention, delimiter, column_mapping)
      values (gen_random_uuid(), '${householdId}', '${ownerId}', 'Test Profile', 'YYYY-MM-DD', '.', 'signed', ',', '{"date":"Date"}'::jsonb);
      insert into public.savings_goals (id, household_id, title, goal_type, currency, target_amount, funding_mode)
      values (gen_random_uuid(), '${householdId}', 'Test Goal', 'other', 'RON', 1000, 'virtual_reserve');
    end $$;
  `)
}

function tableCounts(householdId: string): Record<string, number> {
  const tables = ['accounts', 'categories', 'transactions', 'bank_statement_imports', 'statement_import_profiles', 'savings_goals', 'household_members', 'billing_customers', 'subscriptions', 'billing_checkout_intents']
  const out: Record<string, number> = {}
  for (const t of tables) {
    const rows = dbQueryLocal(`select count(*) as n from public.${t} where household_id = '${householdId}'`)
    out[t] = Number(rows[0]!.n)
  }
  return out
}

function seedActiveSubscription(householdId: string, status = 'active'): { customerId: string; subscriptionId: string } {
  const customerId = `cust-${randomUUID().slice(0, 8)}`
  const subscriptionId = `sub-${randomUUID().slice(0, 8)}`
  dbQueryLocal(`insert into public.billing_customers (household_id, ls_customer_id) values ('${householdId}', '${customerId}')`)
  dbQueryLocal(`
    insert into public.subscriptions (household_id, ls_customer_id, ls_subscription_id, variant_id, status, provider_updated_at, test_mode)
    values ('${householdId}', '${customerId}', '${subscriptionId}', '${VARIANT_ID}', '${status}', now(), true)
  `)
  return { customerId, subscriptionId }
}

/**
 * Etapa 10C.6b — regression coverage for the Connection: close contract
 * itself, via a mocked global fetch (no Docker/Supabase needed). Captures
 * the REAL options each helper passes to fetch, not a source regex.
 */
describe('callDeleteAccount()/callWebhook() — Connection: close contract (Etapa 10C.6b)', () => {
  const originalFetch = globalThis.fetch

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  function stubFetchOnce(status = 200) {
    const calls: Array<{ url: string; init: RequestInit }> = []
    const mock = vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init })
      return new Response('{}', { status })
    })
    globalThis.fetch = mock as unknown as typeof fetch
    return calls
  }

  it('callDeleteAccount sends Connection: close alongside Content-Type/Authorization, and preserves the body', async () => {
    const calls = stubFetchOnce()
    await callDeleteAccount('http://fake.local', { token: 'a-token', body: { confirmation: 'DELETE' } })
    expect(calls).toHaveLength(1)
    const headers = calls[0]!.init.headers as Record<string, string>
    expect(headers.Connection).toBe('close')
    expect(headers['Content-Type']).toBe('application/json')
    expect(headers.Authorization).toBe('Bearer a-token')
    expect(calls[0]!.init.method).toBe('POST')
    expect(calls[0]!.init.body).toBe(JSON.stringify({ confirmation: 'DELETE' }))
  })

  it('callDeleteAccount: a rejected fetch (simulated socket close) propagates — never swallowed, never retried', async () => {
    const mock = vi.fn(async () => {
      throw new TypeError('fetch failed')
    })
    globalThis.fetch = mock as unknown as typeof fetch
    await expect(callDeleteAccount('http://fake.local', { token: 'x' })).rejects.toThrow('fetch failed')
    expect(mock).toHaveBeenCalledTimes(1) // exactly once — deletion must never be blindly re-sent
  })

  it('callWebhook sends Connection: close alongside Content-Type/X-Event-Name/X-Signature', async () => {
    const calls = stubFetchOnce()
    const body = JSON.stringify({ meta: { event_name: 'subscription_created' } })
    await callWebhook('http://fake.local', body)
    expect(calls).toHaveLength(1)
    const headers = calls[0]!.init.headers as Record<string, string>
    expect(headers.Connection).toBe('close')
    expect(headers['Content-Type']).toBe('application/json')
    expect(headers['X-Event-Name']).toBe('subscription_created')
    expect(typeof headers['X-Signature']).toBe('string')
    expect(calls[0]!.init.body).toBe(body)
  })
})

describe('delete-account / lemon-squeezy-webhook Edge Functions — real local HTTP (Etapa 7C.2b)', () => {
  let cfg: LocalConfig
  let functionsProcess: ChildProcess
  let envFile: { path: string; cleanup: () => void }
  let anon: ReturnType<typeof createClient>
  let admin: ReturnType<typeof createClient>
  const createdUserIds: string[] = []

  beforeAll(async () => {
    cfg = getLocalSupabaseConfig()
    assertLocalOnly(cfg.apiUrl)
    anon = createClient(cfg.apiUrl, cfg.anonKey)
    admin = createClient(cfg.apiUrl, cfg.serviceRoleKey)

    removeStaleContainer()
    envFile = writeTempEnvFile({
      LEMON_SQUEEZY_API_KEY: 'unused-in-this-suite-never-a-real-key',
      LEMON_SQUEEZY_STORE_ID: STORE_ID,
      LEMON_SQUEEZY_PRO_MONTHLY_VARIANT_ID: VARIANT_ID,
      LEMON_SQUEEZY_PRO_ANNUAL_VARIANT_ID: VARIANT_ID,
      LEMON_SQUEEZY_PRO_VARIANT_IDS: VARIANT_ID,
      LEMON_SQUEEZY_EXPECT_TEST_MODE: 'true',
      LEMON_SQUEEZY_WEBHOOK_SECRET: WEBHOOK_SECRET,
      LEMON_SQUEEZY_CHECKOUT_HOST: CHECKOUT_HOST,
      MONEIRO_APP_URL: APP_URL,
      MONEIRO_ALLOWED_ORIGINS: ALLOWED_ORIGIN,
      MONEIRO_DELETION_TOMBSTONE_SECRET: TOMBSTONE_SECRET,
    })
    functionsProcess = await startFunctionsServe(envFile.path, READY_TIMEOUT_MS)

    // Warmup: an unauthenticated call always 401s, real fast, safe to poll.
    const deadline = Date.now() + READY_TIMEOUT_MS
    for (;;) {
      const res = await callDeleteAccount(cfg.apiUrl, { token: null }).catch(() => null)
      if (res && res.status === 401) break
      if (Date.now() > deadline) throw new Error('delete-account never became ready in time')
      await new Promise((r) => setTimeout(r, 500))
    }
  }, 60_000)

  afterAll(async () => {
    functionsProcess?.kill()
    removeStaleContainer()
    envFile?.cleanup()
    for (const id of createdUserIds) {
      try {
        await admin.auth.admin.deleteUser(id)
      } catch {
        // best-effort — supabase db reset --local cleans everything anyway
      }
    }
  }, 60_000)

  describe('authorization', () => {
    it('no Authorization header -> 401', async () => {
      const res = await callDeleteAccount(cfg.apiUrl, { token: null })
      expect(res.status).toBe(401)
    })

    it('a garbage bearer token -> 401', async () => {
      const res = await callDeleteAccount(cfg.apiUrl, { token: 'not-a-real-jwt' })
      expect(res.status).toBe(401)
    })
  })

  describe('the full real deletion — every seeded table, profile/household/membership, billing, auth user/session, tombstone, cross-household isolation, and post-deletion webhook safety', () => {
    it('deletes everything for household A, leaves household B fully intact, records tombstones, and makes a late real webhook a safe no-op', async () => {
      const ownerA = await createRealUser(anon)
      const ownerB = await createRealUser(anon)
      createdUserIds.push(ownerA.id, ownerB.id)
      const householdA = createHousehold(ownerA.id, 'Household A (deleted)')
      const householdB = createHousehold(ownerB.id, 'Household B (control)')
      seedRepresentativeData(householdA, ownerA.id)
      seedRepresentativeData(householdB, ownerB.id)
      const { customerId, subscriptionId } = seedActiveSubscription(householdA, 'expired') // expired -> resolves to Free -> eligible

      const beforeA = tableCounts(householdA)
      const beforeB = tableCounts(householdB)
      expect(beforeA.accounts).toBeGreaterThan(0)
      expect(beforeB.accounts).toBeGreaterThan(0)

      // Real, fresh re-authentication — the exact call the AMR contract depends on.
      const freshToken = await freshReauthToken(anon, ownerA.email)
      const res = await callDeleteAccount(cfg.apiUrl, { token: freshToken })
      expect(res.status, JSON.stringify(res.body)).toBe(200)

      // Household A: every seeded table, membership, and billing row is gone.
      const afterA = tableCounts(householdA)
      for (const [table, count] of Object.entries(afterA)) {
        expect(count, `table ${table} still has rows for the deleted household`).toBe(0)
      }
      const householdRowA = dbQueryLocal(`select count(*) as n from public.households where id = '${householdA}'`)
      expect(Number(householdRowA[0]!.n)).toBe(0)
      const profileRowA = dbQueryLocal(`select count(*) as n from public.profiles where id = '${ownerA.id}'`)
      expect(Number(profileRowA[0]!.n)).toBe(0)

      // auth.users and auth.sessions are both really gone.
      const authUserRow = dbQueryLocal(`select count(*) as n from auth.users where id = '${ownerA.id}'`)
      expect(Number(authUserRow[0]!.n)).toBe(0)
      const sessionsRow = dbQueryLocal(`select count(*) as n from auth.sessions where user_id = '${ownerA.id}'`)
      expect(Number(sessionsRow[0]!.n)).toBe(0)

      // getUser() with the (now-orphaned) token no longer recognizes this user.
      const postDeleteUser = await anon.auth.getUser(freshToken)
      expect(postDeleteUser.error).not.toBeNull()

      // A retry sign-in can never recreate the household (the account itself is gone).
      const retrySignIn = await anon.auth.signInWithPassword({ email: ownerA.email, password: PASSWORD })
      expect(retrySignIn.error).not.toBeNull()

      // Household B: completely untouched, exact same counts as before.
      const afterB = tableCounts(householdB)
      expect(afterB).toEqual(beforeB)
      const householdRowB = dbQueryLocal(`select count(*) as n from public.households where id = '${householdB}'`)
      expect(Number(householdRowB[0]!.n)).toBe(1)

      // Tombstones exist for A's real customer/subscription ids (HMAC — never the raw id — computed independently here for comparison).
      const customerHmac = createHmac('sha256', TOMBSTONE_SECRET).update(customerId, 'utf8').digest('hex')
      const subHmac = createHmac('sha256', TOMBSTONE_SECRET).update(subscriptionId, 'utf8').digest('hex')
      const tombstoneRows = dbQueryLocal(
        `select resource_type, resource_id_hmac from public.account_deletion_tombstones where resource_id_hmac in ('${customerHmac}', '${subHmac}')`,
      )
      expect(tombstoneRows).toHaveLength(2)
      expect(tombstoneRows.some((r) => r.resource_type === 'ls_customer')).toBe(true)
      expect(tombstoneRows.some((r) => r.resource_type === 'ls_subscription')).toBe(true)

      // A REAL, correctly-signed webhook for the now-deleted subscription is a safe no-op — never a 500/retry.
      const lateWebhookBody = JSON.stringify({
        meta: { event_name: 'subscription_updated', custom_data: null, test_mode: true },
        data: {
          type: 'subscriptions',
          id: subscriptionId,
          attributes: {
            store_id: Number(STORE_ID),
            customer_id: customerId,
            variant_id: Number(VARIANT_ID),
            status: 'active',
            pause: null,
            renews_at: null,
            ends_at: null,
            trial_ends_at: null,
            updated_at: new Date().toISOString(),
            test_mode: true,
          },
        },
      })
      const webhookRes = await callWebhook(cfg.apiUrl, lateWebhookBody)
      expect(webhookRes.status, JSON.stringify(webhookRes.body)).toBe(200)
      expect((webhookRes.body as { outcome: string }).outcome).toBe('ignored_deleted_subject')

      // Etapa 7C.2b.1 — the ledger stays completely empty for this subject:
      // proof the tombstone lookup runs before any claim, never leaving the
      // raw provider resource_id or the request's own signature persisted.
      const ledgerBySignature = dbQueryLocal(
        `select count(*) as n from public.subscription_webhook_events where ls_signature = '${signWebhook(lateWebhookBody)}'`,
      )
      expect(Number(ledgerBySignature[0]!.n)).toBe(0)
      const ledgerByResourceId = dbQueryLocal(
        `select count(*) as n from public.subscription_webhook_events where resource_id = '${subscriptionId}'`,
      )
      expect(Number(ledgerByResourceId[0]!.n)).toBe(0)

      // A duplicate delivery of the identical tombstoned event independently
      // repeats the same 200/ignored_deleted_subject outcome — never
      // 'duplicate' (nothing was ever claimed the first time) — and the
      // ledger is still empty afterward.
      const dupeRes = await callWebhook(cfg.apiUrl, lateWebhookBody)
      expect(dupeRes.status, JSON.stringify(dupeRes.body)).toBe(200)
      expect((dupeRes.body as { outcome: string }).outcome).toBe('ignored_deleted_subject')
      const ledgerAfterDupe = dbQueryLocal(
        `select count(*) as n from public.subscription_webhook_events where resource_id = '${subscriptionId}'`,
      )
      expect(Number(ledgerAfterDupe[0]!.n)).toBe(0)

      // Signature verification is NEVER weakened by the tombstone — a badly-signed request for the same (tombstoned) subject still 401s.
      const badSigRes = await callWebhook(cfg.apiUrl, lateWebhookBody, { signature: 'a'.repeat(64) })
      expect(badSigRes.status).toBe(401)
    }, 300_000)
  })

  describe('Etapa 7C.2b.1 — expired tombstone is not treated as active', () => {
    it('an expired tombstone row for a still-real subscription does not short-circuit — normal processing (and existing idempotency) still applies', async () => {
      const owner = await createRealUser(anon)
      createdUserIds.push(owner.id)
      const householdId = createHousehold(owner.id)
      const { customerId, subscriptionId } = seedActiveSubscription(householdId, 'active')

      // Directly seed an ALREADY-EXPIRED tombstone for this real, still-live
      // subscription — expires_at in the past, inserted straight into the
      // table (no household/user was ever actually deleted).
      const subHmac = createHmac('sha256', TOMBSTONE_SECRET).update(subscriptionId, 'utf8').digest('hex')
      dbQueryLocal(
        `insert into public.account_deletion_tombstones (resource_type, resource_id_hmac, test_mode, expires_at) values ('ls_subscription', '${subHmac}', true, now() - interval '1 day')`,
      )

      const body = JSON.stringify({
        meta: { event_name: 'subscription_updated', custom_data: null, test_mode: true },
        data: {
          type: 'subscriptions',
          id: subscriptionId,
          attributes: {
            store_id: Number(STORE_ID),
            customer_id: customerId,
            variant_id: Number(VARIANT_ID),
            status: 'active',
            pause: null,
            renews_at: null,
            ends_at: null,
            trial_ends_at: null,
            updated_at: new Date().toISOString(),
            test_mode: true,
          },
        },
      })
      const res = await callWebhook(cfg.apiUrl, body)
      expect(res.status, JSON.stringify(res.body)).toBe(200)
      expect((res.body as { outcome: string }).outcome).toBe('applied')

      // A real ledger row was claimed — the expired tombstone never
      // short-circuited it.
      const ledgerRow = dbQueryLocal(
        `select count(*) as n from public.subscription_webhook_events where resource_id = '${subscriptionId}'`,
      )
      expect(Number(ledgerRow[0]!.n)).toBe(1)

      dbQueryLocal(`delete from public.households where id = '${householdId}'`)
    }, 150_000)
  })

  describe('billing blocks', () => {
    it('an active subscription blocks deletion with 409 active_subscription, zero mutation', async () => {
      const owner = await createRealUser(anon)
      createdUserIds.push(owner.id)
      const householdId = createHousehold(owner.id)
      seedActiveSubscription(householdId, 'active')
      const before = tableCounts(householdId)

      const freshToken = await freshReauthToken(anon, owner.email)
      const res = await callDeleteAccount(cfg.apiUrl, { token: freshToken })
      expect(res.status).toBe(409)
      expect((res.body as { error: string }).error).toBe('active_subscription')

      const after = tableCounts(householdId)
      expect(after).toEqual(before)
      const stillExists = dbQueryLocal(`select count(*) as n from public.households where id = '${householdId}'`)
      expect(Number(stillExists[0]!.n)).toBe(1)
    }, 150_000)

    it('cancelled-but-in-grace-period blocks deletion with 409 grace_period', async () => {
      const owner = await createRealUser(anon)
      createdUserIds.push(owner.id)
      const householdId = createHousehold(owner.id)
      const customerId = `cust-${randomUUID().slice(0, 8)}`
      const subscriptionId = `sub-${randomUUID().slice(0, 8)}`
      dbQueryLocal(`insert into public.billing_customers (household_id, ls_customer_id) values ('${householdId}', '${customerId}')`)
      dbQueryLocal(`
        insert into public.subscriptions (household_id, ls_customer_id, ls_subscription_id, variant_id, status, ends_at, provider_updated_at, test_mode)
        values ('${householdId}', '${customerId}', '${subscriptionId}', '${VARIANT_ID}', 'cancelled', now() + interval '10 days', now(), true)
      `)

      const freshToken = await freshReauthToken(anon, owner.email)
      const res = await callDeleteAccount(cfg.apiUrl, { token: freshToken })
      expect(res.status).toBe(409)
      expect((res.body as { error: string }).error).toBe('grace_period')
    }, 150_000)
  })

  describe('household composition blocks', () => {
    it('a household with two members blocks the owner\'s deletion with 409 multiple_members', async () => {
      const owner = await createRealUser(anon)
      const other = await createRealUser(anon)
      createdUserIds.push(owner.id, other.id)
      const householdId = createHousehold(owner.id)
      addMember(householdId, other.id, 'member')

      const freshToken = await freshReauthToken(anon, owner.email)
      const res = await callDeleteAccount(cfg.apiUrl, { token: freshToken })
      expect(res.status).toBe(409)
      expect((res.body as { error: string }).error).toBe('multiple_members')

      const stillExists = dbQueryLocal(`select count(*) as n from public.households where id = '${householdId}'`)
      expect(Number(stillExists[0]!.n)).toBe(1)
    }, 150_000)

    it('a non-owner member gets 403 not_owner, household untouched', async () => {
      const owner = await createRealUser(anon)
      const member = await createRealUser(anon)
      createdUserIds.push(owner.id, member.id)
      const householdId = createHousehold(owner.id)
      addMember(householdId, member.id, 'member')

      const freshToken = await freshReauthToken(anon, member.email)
      const res = await callDeleteAccount(cfg.apiUrl, { token: freshToken })
      expect(res.status).toBe(403)
      expect((res.body as { error: string }).error).toBe('not_owner')

      const stillExists = dbQueryLocal(`select count(*) as n from public.households where id = '${householdId}'`)
      expect(Number(stillExists[0]!.n)).toBe(1)
    }, 150_000)
  })

  describe('confirmation body', () => {
    it('a wrong confirmation value -> 400, zero mutation', async () => {
      const owner = await createRealUser(anon)
      createdUserIds.push(owner.id)
      const householdId = createHousehold(owner.id)

      const freshToken = await freshReauthToken(anon, owner.email)
      const res = await callDeleteAccount(cfg.apiUrl, { token: freshToken, body: { confirmation: 'delete' } })
      expect(res.status).toBe(400)

      const stillExists = dbQueryLocal(`select count(*) as n from public.households where id = '${householdId}'`)
      expect(Number(stillExists[0]!.n)).toBe(1)

      // cleanup this one manually since it was never actually deleted
      dbQueryLocal(`delete from public.households where id = '${householdId}'`)
    }, 150_000)
  })

  describe('concurrency', () => {
    it('two simultaneous real requests for the same eligible household converge to exactly one clean deletion, never a partial/duplicate state', async () => {
      const owner = await createRealUser(anon)
      createdUserIds.push(owner.id)
      const householdId = createHousehold(owner.id)
      seedRepresentativeData(householdId, owner.id)

      const freshToken = await freshReauthToken(anon, owner.email)
      const [res1, res2] = await Promise.all([
        callDeleteAccount(cfg.apiUrl, { token: freshToken }),
        callDeleteAccount(cfg.apiUrl, { token: freshToken }),
      ])

      // Exactly one of the two actually performed the deletion (200); the
      // other either also sees 200 (idempotent — Phase 1 already gone, so it
      // proceeded straight to the also-idempotent Phase 2) or a clean
      // rejection — NEVER a 500, and NEVER two independent successful
      // household deletions (structurally impossible: the second's own
      // Phase 1 recheck would find the household already gone).
      const statuses = [res1.status, res2.status].sort()
      expect(statuses.every((s) => s === 200 || s === 401 || s === 403)).toBe(true)
      expect(statuses).toContain(200)

      const finalHouseholdCount = dbQueryLocal(`select count(*) as n from public.households where id = '${householdId}'`)
      expect(Number(finalHouseholdCount[0]!.n)).toBe(0)
      const finalUserCount = dbQueryLocal(`select count(*) as n from auth.users where id = '${owner.id}'`)
      expect(Number(finalUserCount[0]!.n)).toBe(0)
    }, 150_000)
  })

  describe('Etapa 7C.2b.1 — durable marker retry, never inferred from membership absence', () => {
    it('no membership and no marker -> 409 inconsistent_deletion_state, fail-closed, zero mutation', async () => {
      const owner = await createRealUser(anon)
      createdUserIds.push(owner.id)
      // Deliberately no household/membership created for this user at all.

      const freshToken = await freshReauthToken(anon, owner.email)
      const res = await callDeleteAccount(cfg.apiUrl, { token: freshToken })
      expect(res.status).toBe(409)
      expect((res.body as { error: string }).error).toBe('inconsistent_deletion_state')

      const authUserRow = dbQueryLocal(`select count(*) as n from auth.users where id = '${owner.id}'`)
      expect(Number(authUserRow[0]!.n)).toBe(1)
      const markerRow = dbQueryLocal(`select count(*) as n from public.account_deletion_operations where user_id = '${owner.id}'`)
      expect(Number(markerRow[0]!.n)).toBe(0)
    }, 150_000)

    it('a retry after Phase 1 already committed (marker present, membership already gone) skips Phase 1 entirely and completes only Phase 2', async () => {
      const owner = await createRealUser(anon)
      createdUserIds.push(owner.id)
      const householdId = createHousehold(owner.id)
      seedRepresentativeData(householdId, owner.id)

      // Simulate a real prior request whose Phase 1 committed but which
      // crashed/failed before ever reaching Phase 2 (deleteAuthUser was
      // never called) — by calling the exact same RPC the endpoint itself
      // calls, directly, once, as service_role. A real, legitimate Phase 1.
      const { error: rpcError } = await admin.rpc('finalize_account_deletion', {
        p_household_id: householdId,
        p_user_id: owner.id,
        p_tombstones: [],
      })
      expect(rpcError).toBeNull()

      const householdGone = dbQueryLocal(`select count(*) as n from public.households where id = '${householdId}'`)
      expect(Number(householdGone[0]!.n)).toBe(0)
      const markerBefore = dbQueryLocal(`select count(*) as n from public.account_deletion_operations where user_id = '${owner.id}'`)
      expect(Number(markerBefore[0]!.n)).toBe(1)

      // The Auth user is still fully alive — a genuine retry request, with
      // its own fresh re-authentication (never reusing signUp's session).
      const freshToken = await freshReauthToken(anon, owner.email)
      const res = await callDeleteAccount(cfg.apiUrl, { token: freshToken })
      expect(res.status, JSON.stringify(res.body)).toBe(200)

      const authUserRow = dbQueryLocal(`select count(*) as n from auth.users where id = '${owner.id}'`)
      expect(Number(authUserRow[0]!.n)).toBe(0)
      // The marker is gone too — not by explicit deletion, but automatically
      // via `user_id references auth.users(id) on delete cascade`.
      const markerAfter = dbQueryLocal(`select count(*) as n from public.account_deletion_operations where user_id = '${owner.id}'`)
      expect(Number(markerAfter[0]!.n)).toBe(0)
    }, 150_000)

    it('two simultaneous retries against the same pre-existing marker converge safely — never a corrupted double-attempt', async () => {
      const owner = await createRealUser(anon)
      createdUserIds.push(owner.id)
      const householdId = createHousehold(owner.id)

      const { error: rpcError } = await admin.rpc('finalize_account_deletion', {
        p_household_id: householdId,
        p_user_id: owner.id,
        p_tombstones: [],
      })
      expect(rpcError).toBeNull()

      const freshToken = await freshReauthToken(anon, owner.email)
      const [res1, res2] = await Promise.all([
        callDeleteAccount(cfg.apiUrl, { token: freshToken }),
        callDeleteAccount(cfg.apiUrl, { token: freshToken }),
      ])
      // Whichever request's deleteAuthUser() lands first destroys
      // auth.sessions for the other (CASCADE from auth.users, or the
      // 404-tolerant idempotent retry) — 200 or a clean 401 reauth
      // rejection are the only acceptable outcomes, never a 500.
      const statuses = [res1.status, res2.status].sort()
      expect(statuses.every((s) => s === 200 || s === 401)).toBe(true)
      expect(statuses).toContain(200)

      const authUserRow = dbQueryLocal(`select count(*) as n from auth.users where id = '${owner.id}'`)
      expect(Number(authUserRow[0]!.n)).toBe(0)
      const markerRow = dbQueryLocal(`select count(*) as n from public.account_deletion_operations where user_id = '${owner.id}'`)
      expect(Number(markerRow[0]!.n)).toBe(0)
    }, 150_000)
  })
})
