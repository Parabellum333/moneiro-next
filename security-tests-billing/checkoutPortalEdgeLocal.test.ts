import type { ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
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
 * Etapa 6B.2 — real local HTTP coverage of the DEPLOYED checkout-create and
 * portal-link Edge Functions (supabase/functions/checkout-create/index.ts,
 * supabase/functions/portal-link/index.ts), served locally via
 * `npx supabase functions serve`, mirroring 5S.7c.1b's fxEdgeLocal.test.ts
 * and 6B.1's webhookEdgeLocal.test.ts.
 *
 * ZERO real Lemon Squeezy calls, by construction of every scenario chosen
 * below — never a fabricated exception. The only path that would ever make
 * checkout-create attempt a real `fetch()` to Lemon Squeezy is a household
 * with no existing checkout intent and no blocking subscription (the
 * 'claimed_creating' outcome) — every scenario here instead seeds a real
 * 'ready' intent (proving the genuine 'reuse_ready' 200 round trip through
 * the whole deployed function with NO provider call), a real 'creating'
 * lease (wait_in_progress), or a real non-terminal subscription
 * (existing_subscription) — all of which the handler resolves and returns
 * from before ever reaching deps.postCheckout. Likewise portal-link is only
 * ever exercised against a household with NO subscription row (404, resolved
 * before deps.getSubscription is ever called) — a household WITH a
 * subscription would make the handler attempt a real GET, so that path is
 * intentionally left to portalHandler.test.ts's mocked-fetch coverage only.
 * assertLocalOnly() runs before any request.
 */

const READY_TIMEOUT_MS = 30_000
const STORE_ID = '61061'
const MONTHLY_VARIANT_ID = '71071'
const ANNUAL_VARIANT_ID = '71072'
const CHECKOUT_HOST = 'moneiro-edge-local-test.lemonsqueezy.com'
const APP_URL = 'https://app.moneiro-edge-local-test.example'
const ALLOWED_ORIGIN = 'https://app.moneiro-edge-local-test.example'
const DISALLOWED_ORIGIN = 'https://evil.example.test'
const PASSWORD = 'CheckoutPortalEdgeLocalTest-1!'

interface HttpResponse {
  status: number
  headers: Headers
  body: unknown
}

async function call(apiUrl: string, fn: 'checkout-create' | 'portal-link', opts: { method?: string; token?: string | null; origin?: string; body?: unknown } = {}): Promise<HttpResponse> {
  // Etapa 10C.6a/b — the local Edge Runtime/Kong occasionally closes a
  // pooled keep-alive connection at the exact moment Undici reuses it,
  // surfacing as a client-side `UND_ERR_SOCKET: other side closed`
  // (confirmed by direct local reproduction: eliminated entirely by
  // forcing a fresh connection per request). Never a retry — a socket
  // close doesn't prove the server didn't already process the request,
  // so retrying a real mutation here could double it. This header only
  // ever touches local test transport, never production.
  const headers: Record<string, string> = { Connection: 'close' }
  if (opts.token !== null) headers.Authorization = `Bearer ${opts.token ?? ''}`
  if (opts.origin) headers.Origin = opts.origin
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json'
  const res = await fetch(`${apiUrl}/functions/v1/${fn}`, {
    method: opts.method ?? 'POST',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  })
  const text = await res.text()
  let parsed: unknown = text
  try {
    parsed = text ? JSON.parse(text) : null
  } catch {
    // keep raw text
  }
  return { status: res.status, headers: res.headers, body: parsed }
}

async function createRealUser(admin: ReturnType<typeof createClient>, anon: ReturnType<typeof createClient>): Promise<{ id: string; token: string }> {
  const email = `checkout-edge-local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`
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
  if (!token || !id) throw new Error('could not establish a session for a checkout-edge-local test user')
  return { id, token }
}

/**
 * Creates a fresh household owned by ownerId, via direct SQL, AND seeds
 * ownerId's own 'owner' row in household_members — unlike webhookEdgeLocal.
 * test.ts's own createHousehold (which never needs household_members at all,
 * since the webhook resolves household purely from the payload/subscription
 * tables), checkout-create/portal-link's entire authorization model is
 * "resolve the caller's role from household_members server-side" — without
 * this row, every owner-only check below would (correctly) reject the
 * "owner" as a non-member. household_members_bootstrap_check only allows a
 * self, owner-role insert from an authenticated session, so it is disabled
 * around this direct-SQL seed, exactly like the pgTAP fixtures and addMember()
 * below do.
 */
function createHousehold(ownerId: string): string {
  const householdId = randomUUID()
  dbQueryLocal(`insert into public.households (id, created_by, base_currency) values ('${householdId}', '${ownerId}', 'RON')`)
  dbQueryLocal(`alter table public.household_members disable trigger household_members_bootstrap_check`)
  try {
    dbQueryLocal(`insert into public.household_members (household_id, user_id, role) values ('${householdId}', '${ownerId}', 'owner')`)
  } finally {
    dbQueryLocal(`alter table public.household_members enable trigger household_members_bootstrap_check`)
  }
  return householdId
}

/**
 * household_members_bootstrap_check only allows a self, owner-role insert
 * from an authenticated session — disabled around this direct-SQL seed,
 * exactly like the pgTAP fixtures do. `supabase db query` runs each `-f`
 * file as a single prepared statement (multiple ;-separated commands in one
 * call fail with "cannot insert multiple commands into a prepared
 * statement"), so this needs three separate dbQueryLocal calls, not one.
 */
function addMember(householdId: string, userId: string, role: 'admin' | 'member' | 'viewer'): void {
  dbQueryLocal(`alter table public.household_members disable trigger household_members_bootstrap_check`)
  try {
    dbQueryLocal(`insert into public.household_members (household_id, user_id, role) values ('${householdId}', '${userId}', '${role}')`)
  } finally {
    dbQueryLocal(`alter table public.household_members enable trigger household_members_bootstrap_check`)
  }
}

function seedReadyIntent(householdId: string, userId: string, billingPeriod: 'monthly' | 'annual', variantId: string): { url: string; expiresAt: string } {
  const intentId = randomUUID()
  const url = `https://${CHECKOUT_HOST}/checkout/buy/${intentId}`
  const expiresAt = new Date(Date.now() + 25 * 60 * 1000).toISOString()
  dbQueryLocal(`
    insert into public.billing_checkout_intents
      (id, household_id, requested_by, billing_period, ls_variant_id, status, ls_checkout_id, checkout_url, checkout_expires_at)
    values
      ('${intentId}', '${householdId}', '${userId}', '${billingPeriod}', '${variantId}', 'ready', 'ls-checkout-${intentId}', '${url}', '${expiresAt}')
  `)
  return { url, expiresAt }
}

function seedCreatingLease(householdId: string, userId: string): void {
  const intentId = randomUUID()
  dbQueryLocal(`
    insert into public.billing_checkout_intents
      (id, household_id, requested_by, billing_period, ls_variant_id, status, lease_expires_at)
    values
      ('${intentId}', '${householdId}', '${userId}', 'monthly', '${MONTHLY_VARIANT_ID}', 'creating', now() + interval '20 seconds')
  `)
}

function seedNonTerminalSubscription(householdId: string): void {
  const custId = `cust-${randomUUID().slice(0, 8)}`
  dbQueryLocal(`insert into public.billing_customers (household_id, ls_customer_id) values ('${householdId}', '${custId}')`)
  dbQueryLocal(`
    insert into public.subscriptions (household_id, ls_customer_id, ls_subscription_id, variant_id, status, provider_updated_at)
    values ('${householdId}', '${custId}', 'ls-sub-${randomUUID().slice(0, 8)}', '${MONTHLY_VARIANT_ID}', 'active', now())
  `)
}

/**
 * Etapa 10C.6b — regression coverage for the Connection: close contract
 * itself, via a mocked global fetch (no Docker/Supabase needed — these
 * tests never touch the network). Captures the REAL options call() passes
 * to fetch, rather than regexing the source.
 */
describe('call() — Connection: close contract (Etapa 10C.6b)', () => {
  const originalFetch = globalThis.fetch

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  function stubFetchOnce(status = 200) {
    const calls: Array<{ url: string; init: RequestInit }> = []
    const mock = vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init })
      return new Response('', { status })
    })
    globalThis.fetch = mock as unknown as typeof fetch
    return calls
  }

  it('sends Connection: close alongside the expected Authorization/Content-Type/Origin headers', async () => {
    const calls = stubFetchOnce()
    await call('http://fake.local', 'checkout-create', {
      token: 'a-token',
      origin: 'https://app.example.test',
      body: { householdId: 'x', billingPeriod: 'monthly' },
    })
    expect(calls).toHaveLength(1)
    const headers = calls[0]!.init.headers as Record<string, string>
    expect(headers.Connection).toBe('close')
    expect(headers.Authorization).toBe('Bearer a-token')
    expect(headers.Origin).toBe('https://app.example.test')
    expect(headers['Content-Type']).toBe('application/json')
  })

  it('preserves the exact method and omits the body when none is given', async () => {
    const calls = stubFetchOnce()
    await call('http://fake.local', 'checkout-create', { method: 'GET', token: 'x' })
    expect(calls[0]!.init.method).toBe('GET')
    expect(calls[0]!.init.body).toBeUndefined()
  })

  it('preserves the exact JSON body when one is given', async () => {
    const calls = stubFetchOnce()
    await call('http://fake.local', 'portal-link', { token: 'x', body: { householdId: 'abc' } })
    expect(calls[0]!.init.body).toBe(JSON.stringify({ householdId: 'abc' }))
  })

  it('a rejected fetch (simulated socket close) propagates as a real failure — never swallowed', async () => {
    const mock = vi.fn(async () => {
      throw new TypeError('fetch failed')
    })
    globalThis.fetch = mock as unknown as typeof fetch
    await expect(call('http://fake.local', 'checkout-create', { token: 'x', body: {} })).rejects.toThrow('fetch failed')
    expect(mock).toHaveBeenCalledTimes(1) // exactly once — no retry, even for this mutating endpoint
  })
})

describe('checkout-create / portal-link Edge Functions — real local HTTP (6B.2)', () => {
  let cfg: LocalConfig
  let functionsProcess: ChildProcess
  let envFile: { path: string; cleanup: () => void }
  let owner: { id: string; token: string }
  let member: { id: string; token: string }
  let householdId: string
  const createdUserIds: string[] = []

  beforeAll(async () => {
    cfg = getLocalSupabaseConfig()
    assertLocalOnly(cfg.apiUrl)

    const admin = createClient(cfg.apiUrl, cfg.serviceRoleKey)
    const anon = createClient(cfg.apiUrl, cfg.anonKey)
    owner = await createRealUser(admin, anon)
    member = await createRealUser(admin, anon)
    createdUserIds.push(owner.id, member.id)

    householdId = createHousehold(owner.id)
    addMember(householdId, member.id, 'member')

    removeStaleContainer()
    envFile = writeTempEnvFile({
      LEMON_SQUEEZY_API_KEY: 'unused-in-this-suite-never-a-real-key',
      LEMON_SQUEEZY_STORE_ID: STORE_ID,
      LEMON_SQUEEZY_PRO_MONTHLY_VARIANT_ID: MONTHLY_VARIANT_ID,
      LEMON_SQUEEZY_PRO_ANNUAL_VARIANT_ID: ANNUAL_VARIANT_ID,
      LEMON_SQUEEZY_PRO_VARIANT_IDS: `${MONTHLY_VARIANT_ID},${ANNUAL_VARIANT_ID}`,
      LEMON_SQUEEZY_EXPECT_TEST_MODE: 'true',
      MONEIRO_APP_URL: APP_URL,
      MONEIRO_ALLOWED_ORIGINS: ALLOWED_ORIGIN,
      LEMON_SQUEEZY_CHECKOUT_HOST: CHECKOUT_HOST,
    })
    functionsProcess = await startFunctionsServe(envFile.path, READY_TIMEOUT_MS)

    // Warmup: a real owner call with an invalid body (400) never reaches
    // reserve_checkout_intent, let alone Lemon Squeezy — safe to poll.
    const deadline = Date.now() + READY_TIMEOUT_MS
    for (;;) {
      const res = await call(cfg.apiUrl, 'checkout-create', { token: owner.token, body: {} }).catch(() => null)
      if (res && (res.status === 200 || res.status === 400)) break
      if (Date.now() > deadline) throw new Error('checkout-create never became ready in time')
      await new Promise((r) => setTimeout(r, 500))
    }
  }, 60_000)

  afterAll(async () => {
    functionsProcess?.kill()
    removeStaleContainer()
    envFile?.cleanup()
    const admin = createClient(cfg.apiUrl, cfg.serviceRoleKey)
    for (const id of createdUserIds) {
      try {
        await admin.auth.admin.deleteUser(id)
      } catch {
        // best-effort — `supabase db reset --local` cleans everything anyway
      }
    }
  }, 20_000)

  describe('checkout-create', () => {
    it('1. OPTIONS from an approved origin gets a genuine CORS-allow response from our own handler', async () => {
      const res = await call(cfg.apiUrl, 'checkout-create', { method: 'OPTIONS', origin: ALLOWED_ORIGIN, token: null })
      expect(res.status).toBe(204)
      // The local Supabase CLI's own Kong gateway unconditionally forces
      // Access-Control-Allow-Origin to '*' on every /functions/v1/* response
      // (verified directly against this exact stack: our own function
      // correctly omits every CORS header for a disallowed origin, yet Kong
      // still injects a bare '*' Origin value on top) — a local-dev-stack
      // artifact upstream of our code, not something an Edge Function can
      // observe or override. checkoutEdgeFunctionParity.test.ts is the
      // authoritative, environment-independent guarantee that our own source
      // never hardcodes '*' and always echoes back only an allowlisted
      // originHeader. What IS reliably observable here — Kong never touches
      // these two headers in either direction — is that our own allow
      // branch actually ran: Allow-Methods/Allow-Headers are only ever set
      // together, and only for an approved origin (see test 2).
      expect(res.headers.get('Access-Control-Allow-Methods')).toBe('POST, OPTIONS')
      expect(res.headers.get('Access-Control-Allow-Headers')).toContain('authorization')
    })

    it('2. OPTIONS from a non-approved origin gets no per-origin CORS-allow headers from our own handler', async () => {
      const res = await call(cfg.apiUrl, 'checkout-create', { method: 'OPTIONS', origin: DISALLOWED_ORIGIN, token: null })
      expect(res.status).toBe(204)
      expect(res.headers.get('Access-Control-Allow-Methods')).toBeNull()
      expect(res.headers.get('Access-Control-Allow-Headers')).toBeNull()
    })

    it('3. GET (with a genuinely valid owner session, so the platform-level verify_jwt gate is not what answers) is rejected with 405 by our own method check', async () => {
      const res = await call(cfg.apiUrl, 'checkout-create', { method: 'GET', token: owner.token })
      expect(res.status).toBe(405)
    })

    it('4. no Authorization header -> 401', async () => {
      const res = await call(cfg.apiUrl, 'checkout-create', { token: null, body: { householdId, billingPeriod: 'monthly' } })
      expect(res.status).toBe(401)
    })

    it('5. a garbage bearer token -> 401', async () => {
      const res = await call(cfg.apiUrl, 'checkout-create', { token: 'not-a-real-jwt', body: { householdId, billingPeriod: 'monthly' } })
      expect(res.status).toBe(401)
    })

    it('6. a real member (non-owner) of the household -> 403, never touching the checkout_intents table', async () => {
      const before = dbQueryLocal(`select count(*)::int as c from public.billing_checkout_intents where household_id = '${householdId}'`)[0]?.c
      const res = await call(cfg.apiUrl, 'checkout-create', { token: member.token, body: { householdId, billingPeriod: 'monthly' } })
      expect(res.status).toBe(403)
      const after = dbQueryLocal(`select count(*)::int as c from public.billing_checkout_intents where household_id = '${householdId}'`)[0]?.c
      expect(after).toBe(before)
    })

    it('7. a real owner but an invalid body (missing billingPeriod) -> 400', async () => {
      const res = await call(cfg.apiUrl, 'checkout-create', { token: owner.token, body: { householdId } })
      expect(res.status).toBe(400)
    })

    it('8. a household with a real non-terminal subscription -> 409 existing_subscription, zero checkout intents created', async () => {
      const blockedHouseholdId = createHousehold(owner.id)
      seedNonTerminalSubscription(blockedHouseholdId)
      const res = await call(cfg.apiUrl, 'checkout-create', { token: owner.token, body: { householdId: blockedHouseholdId, billingPeriod: 'monthly' } })
      expect(res.status).toBe(409)
      expect(res.body).toEqual({ error: 'existing_subscription' })
      const count = dbQueryLocal(`select count(*)::int as c from public.billing_checkout_intents where household_id = '${blockedHouseholdId}'`)[0]?.c
      expect(count).toBe(0)
    })

    it('9. a household with a live, unexpired creating lease -> 409 checkout_in_progress', async () => {
      const inProgressHouseholdId = createHousehold(owner.id)
      seedCreatingLease(inProgressHouseholdId, owner.id)
      const res = await call(cfg.apiUrl, 'checkout-create', { token: owner.token, body: { householdId: inProgressHouseholdId, billingPeriod: 'monthly' } })
      expect(res.status).toBe(409)
      expect(res.body).toEqual({ error: 'checkout_in_progress' })
    })

    it('10. a household with an existing matching ready intent -> 200 reused=true, url/expiresAt are exactly the seeded row — zero Lemon Squeezy calls', async () => {
      const reuseHouseholdId = createHousehold(owner.id)
      const seeded = seedReadyIntent(reuseHouseholdId, owner.id, 'monthly', MONTHLY_VARIANT_ID)
      const res = await call(cfg.apiUrl, 'checkout-create', { token: owner.token, body: { householdId: reuseHouseholdId, billingPeriod: 'monthly' } })
      expect(res.status).toBe(200)
      expect(res.body).toEqual({ url: seeded.url, expiresAt: seeded.expiresAt, reused: true })
    })

    it('11. requesting a DIFFERENT period than an existing unexpired ready intent -> 409 period_conflict', async () => {
      const conflictHouseholdId = createHousehold(owner.id)
      seedReadyIntent(conflictHouseholdId, owner.id, 'monthly', MONTHLY_VARIANT_ID)
      const res = await call(cfg.apiUrl, 'checkout-create', { token: owner.token, body: { householdId: conflictHouseholdId, billingPeriod: 'annual' } })
      expect(res.status).toBe(409)
      expect(res.body).toEqual({ error: 'period_conflict' })
    })
  })

  describe('portal-link', () => {
    it('12. OPTIONS from an approved origin gets a genuine CORS-allow response from our own handler', async () => {
      const res = await call(cfg.apiUrl, 'portal-link', { method: 'OPTIONS', origin: ALLOWED_ORIGIN, token: null })
      expect(res.status).toBe(204)
      // See checkout-create's own test 1 for why Access-Control-Allow-Origin
      // itself is not asserted here (the local Kong gateway forces it to
      // '*' regardless of our response) and why Allow-Methods/Allow-Headers
      // are the reliable signal instead.
      expect(res.headers.get('Access-Control-Allow-Methods')).toBe('POST, OPTIONS')
      expect(res.headers.get('Access-Control-Allow-Headers')).toContain('authorization')
    })

    it('13. OPTIONS from a non-approved origin gets no per-origin CORS-allow headers from our own handler', async () => {
      const res = await call(cfg.apiUrl, 'portal-link', { method: 'OPTIONS', origin: DISALLOWED_ORIGIN, token: null })
      expect(res.status).toBe(204)
      expect(res.headers.get('Access-Control-Allow-Methods')).toBeNull()
      expect(res.headers.get('Access-Control-Allow-Headers')).toBeNull()
    })

    it('14. GET (with a genuinely valid owner session, so the platform-level verify_jwt gate is not what answers) is rejected with 405 by our own method check', async () => {
      const res = await call(cfg.apiUrl, 'portal-link', { method: 'GET', token: owner.token })
      expect(res.status).toBe(405)
    })

    it('15. no Authorization header -> 401', async () => {
      const res = await call(cfg.apiUrl, 'portal-link', { token: null, body: { householdId } })
      expect(res.status).toBe(401)
    })

    it('16. a garbage bearer token -> 401', async () => {
      const res = await call(cfg.apiUrl, 'portal-link', { token: 'not-a-real-jwt', body: { householdId } })
      expect(res.status).toBe(401)
    })

    it('17. a real member (non-owner) -> 403', async () => {
      const res = await call(cfg.apiUrl, 'portal-link', { token: member.token, body: { householdId } })
      expect(res.status).toBe(403)
    })

    it('18. a real owner but an invalid body (missing householdId) -> 400', async () => {
      const res = await call(cfg.apiUrl, 'portal-link', { token: owner.token, body: {} })
      expect(res.status).toBe(400)
    })

    it('19. a real owner whose household has no subscription -> 404 no_subscription, never calling Lemon Squeezy', async () => {
      const noSubHouseholdId = createHousehold(owner.id)
      const res = await call(cfg.apiUrl, 'portal-link', { token: owner.token, body: { householdId: noSubHouseholdId } })
      expect(res.status).toBe(404)
      expect(res.body).toEqual({ error: 'no_subscription' })
    })
  })
})
