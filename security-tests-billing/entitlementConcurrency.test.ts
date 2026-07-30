import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createClient } from '@supabase/supabase-js'
import type { SupabaseClient } from '@supabase/supabase-js'
import { assertLocalOnly, dbQueryLocal, getLocalSupabaseConfig } from '../security-tests-fx/localSupabase'
import type { LocalConfig } from '../security-tests-fx/localSupabase'

/**
 * Etapa 6A.3a — real concurrency proof for the accounts-active-limit
 * enforcement trigger (enforce_accounts_active_limit(), 20260730094607).
 * The pgTAP suite (supabase/tests/billing_enforcement.test.sql) proves the
 * limit and every status-mapping/downgrade rule sequentially, in a single
 * session — this suite launches genuinely independent, concurrent HTTP
 * requests against the real local PostgREST, so the
 * pg_advisory_xact_lock inside the trigger is exercised under real
 * concurrent connections, not simulated, matching the precedent already set
 * for FX rate limiting (security-tests-fx/fxConcurrency.test.ts, 5S.7c.1b).
 *
 * Uses a real signed-up local user's own session (not service_role): `accounts`
 * carries no service_role grant (only `authenticated` does — the same
 * table-vs-RLS grant model documented throughout this schema), and the
 * concurrent requests should exercise the exact path a real client uses,
 * RLS included.
 *
 * Local-only: assertLocalOnly() runs before any request; no key or token is
 * ever logged or written to a file.
 */

const BURST_SIZE = 10
const FREE_ACCOUNTS_LIMIT = 3
const SEEDED_ACTIVE = FREE_ACCOUNTS_LIMIT - 1 // exactly one Free slot remains

describe('accounts-active-limit — real concurrent requests (6A.3a)', () => {
  let cfg: LocalConfig
  let admin: SupabaseClient
  let user: SupabaseClient
  let householdId: string
  let userId: string

  beforeAll(async () => {
    cfg = getLocalSupabaseConfig()
    assertLocalOnly(cfg.apiUrl) // local-only guard — before any request or key use

    admin = createClient(cfg.apiUrl, cfg.serviceRoleKey)

    const email = `billing-concurrency-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`
    const password = 'BillingConcurrencyTest-1!'
    const anon = createClient(cfg.apiUrl, cfg.anonKey)
    const signUp = await anon.auth.signUp({ email, password })
    if (signUp.error) throw signUp.error
    let token = signUp.data.session?.access_token ?? null
    let id = signUp.data.user?.id ?? null
    if (!token) {
      const signIn = await anon.auth.signInWithPassword({ email, password })
      if (signIn.error) throw signIn.error
      token = signIn.data.session.access_token
      id = signIn.data.user.id
    }
    if (!token || !id) throw new Error('could not establish a session for the billing-concurrency test user')
    userId = id
    user = createClient(cfg.apiUrl, cfg.anonKey, { global: { headers: { Authorization: `Bearer ${token}` } } })

    const { data: hh, error: hhErr } = await user
      .from('households')
      .insert({ created_by: userId, base_currency: 'RON' })
      .select('id')
      .single()
    if (hhErr || !hh) throw hhErr ?? new Error('could not create household')
    householdId = hh.id as string

    const { error: memberErr } = await user
      .from('household_members')
      .insert({ household_id: householdId, user_id: userId, role: 'owner' })
    if (memberErr) throw memberErr

    // Household starts on Free (no subscription row at all) with exactly
    // SEEDED_ACTIVE active accounts, leaving exactly one Free slot.
    const seed = Array.from({ length: SEEDED_ACTIVE }, (_, i) => ({
      household_id: householdId,
      name: `Seed${i}`,
      type: 'cash',
      currency: 'RON',
    }))
    const { error: seedErr } = await user.from('accounts').insert(seed)
    if (seedErr) throw seedErr
  }, 30_000)

  afterAll(async () => {
    if (userId) {
      try {
        await admin.auth.admin.deleteUser(userId)
      } catch {
        // best-effort — the final `supabase db reset --local` cleans everything anyway
      }
    }
  }, 20_000)

  it(`${BURST_SIZE} concurrent inserts racing for the last Free account slot resolve to exactly 1 success, never more than the limit`, async () => {
    const before = dbQueryLocal(
      `select count(*)::int as c from public.accounts where household_id = '${householdId}' and is_archived = false`,
    )
    expect((before[0]?.c as number | undefined) ?? -1).toBe(SEEDED_ACTIVE) // sanity: exactly one slot free

    const calls = Array.from({ length: BURST_SIZE }, (_, i) =>
      user.from('accounts').insert({ household_id: householdId, name: `Race${i}`, type: 'cash', currency: 'RON' }),
    )
    const results = await Promise.all(calls)

    const succeeded = results.filter((r) => !r.error).length
    const failed = results.filter((r) => r.error).length
    expect(succeeded).toBe(1) // exactly one of the concurrent racers won the last slot
    expect(failed).toBe(BURST_SIZE - 1)
    for (const r of results) {
      if (r.error) expect(r.error.message).toBe('entitlement_limit_exceeded') // the one stable, non-localized error
    }

    const after = dbQueryLocal(
      `select count(*)::int as c from public.accounts where household_id = '${householdId}' and is_archived = false`,
    )
    expect((after[0]?.c as number | undefined) ?? -1).toBe(FREE_ACCOUNTS_LIMIT) // never overshoots under real concurrency
  })
})
