import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createClient } from '@supabase/supabase-js'
import type { SupabaseClient } from '@supabase/supabase-js'
import { assertLocalOnly, dbQueryLocal, getLocalSupabaseConfig } from './localSupabase'
import type { LocalConfig } from './localSupabase'

/**
 * Security Gate 5S.7c.1b — real concurrency proof for consume_fx_provider_quota().
 * The 5S.7c.1a audit found the existing pgTAP "burst-atomicity" test
 * (supabase/tests/fx_provider_rate_limit.test.sql) is a single-session,
 * sequential PL/pgSQL loop — a real proof of the accounting logic, but not of
 * concurrency. This suite launches genuinely independent, concurrent HTTP
 * requests against the real local PostgREST (`admin.rpc(...)` under
 * `Promise.all`, service_role key, local-only), so `INSERT ... ON CONFLICT`
 * + `SELECT ... FOR UPDATE` inside the function are exercised under real
 * concurrent connections, not simulated.
 *
 * Local-only: assertLocalOnly() runs before any request; the service_role
 * key never leaves this process (never logged, never written to a file).
 */

const BURST_SIZE = 80
const EXPECTED_ALLOWED = 60
const EXPECTED_DENIED = BURST_SIZE - EXPECTED_ALLOWED

interface QuotaRow {
  allowed: boolean
  remaining: number
  retry_after_seconds: number
}

async function burst(admin: SupabaseClient, userId: string, n: number): Promise<QuotaRow[]> {
  const calls = Array.from({ length: n }, () => admin.rpc('consume_fx_provider_quota', { p_user_id: userId }))
  const settled = await Promise.all(calls)
  return settled.map((r, i) => {
    if (r.error) throw new Error(`consume_fx_provider_quota call #${i} failed: ${r.error.message}`)
    const row = (r.data as QuotaRow[])[0]
    if (!row) throw new Error(`consume_fx_provider_quota call #${i} returned no row`)
    return row
  })
}

function requestCount(userId: string): number {
  const rows = dbQueryLocal(`select request_count from public.fx_provider_rate_limits where user_id = '${userId}'`)
  return (rows[0]?.request_count as number | undefined) ?? 0
}

function rowCountFor(userId: string): number {
  const rows = dbQueryLocal(`select count(*)::int as c from public.fx_provider_rate_limits where user_id = '${userId}'`)
  return (rows[0]?.c as number | undefined) ?? 0
}

describe('consume_fx_provider_quota — real concurrent requests (5S.7c.1b)', () => {
  let cfg: LocalConfig
  let admin: SupabaseClient
  let userA: string
  let userB: string

  beforeAll(async () => {
    cfg = getLocalSupabaseConfig()
    assertLocalOnly(cfg.apiUrl) // local-only guard — before any request or key use

    admin = createClient(cfg.apiUrl, cfg.serviceRoleKey)

    const makeUser = async (label: string) => {
      const email = `fx-concurrency-${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`
      const { data, error } = await admin.auth.admin.createUser({ email, password: 'FxConcurrencyTest-1!', email_confirm: true })
      if (error || !data.user) throw error ?? new Error(`could not create user ${label}`)
      return data.user.id
    }
    userA = await makeUser('a')
    userB = await makeUser('b')
  }, 30_000)

  afterAll(async () => {
    for (const id of [userA, userB]) {
      if (!id) continue
      try {
        await admin.auth.admin.deleteUser(id)
      } catch {
        // best-effort — the final `supabase db reset --local` cleans everything anyway
      }
    }
  }, 20_000)

  it(`user A: ${BURST_SIZE} concurrent requests from a clean quota row resolve to exactly ${EXPECTED_ALLOWED} allowed / ${EXPECTED_DENIED} denied, request_count = ${EXPECTED_ALLOWED}, one row`, async () => {
    expect(rowCountFor(userA)).toBe(0) // sanity: genuinely no prior row

    const results = await burst(admin, userA, BURST_SIZE)
    const allowed = results.filter((r) => r.allowed).length
    const denied = results.filter((r) => !r.allowed).length

    expect(allowed).toBe(EXPECTED_ALLOWED)
    expect(denied).toBe(EXPECTED_DENIED)
    expect(requestCount(userA)).toBe(EXPECTED_ALLOWED) // never overshoots under real concurrency
    expect(rowCountFor(userA)).toBe(1) // max one row per user, even after 80 concurrent upserts
  })

  it(`user B (independent, on a separately clean quota row): the same burst is deterministic — exactly ${EXPECTED_ALLOWED} allowed / ${EXPECTED_DENIED} denied`, async () => {
    // A separate user starting from zero rows is the functionally relevant
    // "clean slate" for this atomicity property (quota state is fully scoped
    // per user_id, with zero cross-user interaction) — the same starting
    // condition a full `db reset --local` would produce for this user. This
    // repeats the exact same real-concurrency experiment against a fresh
    // row to prove the result isn't a one-off.
    expect(rowCountFor(userB)).toBe(0)

    const results = await burst(admin, userB, BURST_SIZE)
    const allowed = results.filter((r) => r.allowed).length
    const denied = results.filter((r) => !r.allowed).length

    expect(allowed).toBe(EXPECTED_ALLOWED)
    expect(denied).toBe(EXPECTED_DENIED)
    expect(requestCount(userB)).toBe(EXPECTED_ALLOWED)
    expect(rowCountFor(userB)).toBe(1)
  })

  it("user A's quota is completely unaffected by user B's concurrent burst", () => {
    // Both bursts above already ran; verify A's final state was never
    // touched by B's 80 concurrent requests against a different user_id.
    expect(requestCount(userA)).toBe(EXPECTED_ALLOWED)
    expect(rowCountFor(userA)).toBe(1)
  })
})
