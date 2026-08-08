import type { ChildProcess } from 'node:child_process'
import { createHmac, randomUUID } from 'node:crypto'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  assertLocalOnly,
  dbQueryLocal,
  generateEphemeralToken,
  getLocalSupabaseConfig,
  removeStaleContainer,
  startFunctionsServe,
  writeTempEnvFile,
} from '../security-tests-fx/localSupabase'
import type { LocalConfig } from '../security-tests-fx/localSupabase'

/**
 * Etapa 6B.1 — real local HTTP coverage of the DEPLOYED lemon-squeezy-
 * webhook Edge Function entrypoint (supabase/functions/lemon-squeezy-webhook/
 * index.ts), served locally via `npx supabase functions serve`, exactly the
 * same infrastructure 5S.7c.1b already proved out for fx-rates
 * (security-tests-fx/fxEdgeLocal.test.ts) — webhookHandler.test.ts only
 * exercises the shared handler with mocked deps; this is the gap that would
 * otherwise leave index.ts itself (env wiring, the real RPC call, the HTTP
 * status mapping) unexercised.
 *
 * Every secret/store id/variant id/household here is a synthetic, ephemeral,
 * clearly-marked-as-test fixture — never a real Lemon Squeezy account, never
 * a remote Supabase project (assertLocalOnly() runs before any request).
 *
 * Every household used for a REAL subscription_created is created fresh, one
 * per test: billing_customers.household_id is a primary key (6A.2) — a
 * household may only ever be linked to ONE Lemon Squeezy customer for its
 * whole lifetime, so two different tests reusing the same household for two
 * independent "first subscription" scenarios would collide on that
 * constraint. This mirrors the real invariant (proven directly in
 * supabase/tests/billing_webhook.test.sql), not a limitation of the suite.
 */

const READY_TIMEOUT_MS = 30_000
const STORE_ID = '55055'
const ALLOWED_VARIANT_ID = '77077'
const DISALLOWED_VARIANT_ID = '99099'

function sign(secret: string, body: string): string {
  return createHmac('sha256', secret).update(body, 'utf8').digest('hex')
}

interface WebhookResponse {
  status: number
  body: unknown
}

async function callWebhook(
  apiUrl: string,
  body: string,
  opts: { signature?: string | null; eventName?: string | null; secret?: string } = {},
): Promise<WebhookResponse> {
  // Etapa 10C.6a/b — Connection: close avoids a confirmed, intermittent
  // `UND_ERR_SOCKET` keep-alive race against the local Edge Runtime/Kong;
  // never a retry (a socket close doesn't prove the webhook wasn't
  // already processed). Local test transport only, never production.
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Connection: 'close' }
  if (opts.signature !== null) headers['X-Signature'] = opts.signature ?? sign(opts.secret ?? '', body)
  if (opts.eventName !== null) headers['X-Event-Name'] = opts.eventName ?? JSON.parse(body).meta.event_name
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

function subscriptionCreatedBody(
  householdId: string,
  opts: { subId?: string; customerId?: string; variantId?: string; testMode?: boolean; checkoutIntentId?: string; createdAt?: string } = {},
) {
  const subId = opts.subId ?? `sub-${randomUUID().slice(0, 8)}`
  // Etapa 6B.2 — every subscription_created now requires custom_data.
  // checkout_intent_id and data.attributes.created_at. Most scenarios below
  // need a REAL 'ready' row (seeded via createReadyCheckoutIntent) for the
  // call to actually reach 'applied'; a few negative-path tests never get
  // far enough to touch the intents table at all and only need a syntactically
  // valid UUID here, so the default falls back to a fresh random one.
  return {
    raw: JSON.stringify({
      meta: {
        event_name: 'subscription_created',
        custom_data: { household_id: householdId, checkout_intent_id: opts.checkoutIntentId ?? randomUUID() },
        test_mode: opts.testMode ?? true,
      },
      data: {
        type: 'subscriptions',
        id: subId,
        attributes: {
          store_id: Number(STORE_ID),
          customer_id: opts.customerId ?? `cust-${randomUUID().slice(0, 8)}`,
          variant_id: Number(opts.variantId ?? ALLOWED_VARIANT_ID),
          status: 'active',
          pause: null,
          renews_at: new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString(),
          ends_at: null,
          trial_ends_at: null,
          created_at: opts.createdAt ?? new Date(Date.now() - 60_000).toISOString(),
          updated_at: new Date().toISOString(),
          test_mode: opts.testMode ?? true,
        },
      },
    }),
    subId,
  }
}

function subscriptionRow(subId: string): { status: string; household_id: string } | undefined {
  const rows = dbQueryLocal(`select status, household_id from public.subscriptions where ls_subscription_id = '${subId}'`)
  return rows[0] as { status: string; household_id: string } | undefined
}

/** Creates one fresh, real household (and its owning auth.users row) directly via the CLI's own --local connection. */
function createHousehold(): { householdId: string; userId: string } {
  const userId = randomUUID()
  const householdId = randomUUID()
  dbQueryLocal(`insert into auth.users (id, email) values ('${userId}', 'webhook-edge-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test')`)
  dbQueryLocal(`insert into public.households (id, created_by, base_currency) values ('${householdId}', '${userId}', 'RON')`)
  return { householdId, userId }
}

/**
 * Seeds a real, directly-inserted 'ready' checkout intent (never through
 * reserve_checkout_intent()/checkout-create — this suite is about the
 * WEBHOOK entrypoint, not checkout creation) so a subscription_created call
 * against it can genuinely reach 'applied'. Mirrors billing_webhook.test.
 * sql's own pg_temp.seed_ready_intent fixture.
 */
function createReadyCheckoutIntent(householdId: string, userId: string, variantId: string = ALLOWED_VARIANT_ID): string {
  const intentId = randomUUID()
  dbQueryLocal(`
    insert into public.billing_checkout_intents
      (id, household_id, requested_by, billing_period, ls_variant_id, status, ls_checkout_id, checkout_url, checkout_expires_at)
    values
      ('${intentId}', '${householdId}', '${userId}', 'monthly', '${variantId}', 'ready', 'ls-checkout-${intentId}',
       'https://millicheckout.example.test/${intentId}', now() + interval '25 minutes')
  `)
  return intentId
}

/**
 * Etapa 10C.6b — regression coverage for the Connection: close contract
 * itself, via a mocked global fetch (no Docker/Supabase needed). Captures
 * the REAL options callWebhook passes to fetch, not a source regex.
 */
describe('callWebhook() — Connection: close contract (Etapa 10C.6b)', () => {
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

  it('sends Connection: close alongside the expected Content-Type/X-Signature/X-Event-Name headers', async () => {
    const calls = stubFetchOnce()
    const body = JSON.stringify({ meta: { event_name: 'subscription_created' } })
    await callWebhook('http://fake.local', body, { secret: 'a-secret' })
    expect(calls).toHaveLength(1)
    const headers = calls[0]!.init.headers as Record<string, string>
    expect(headers.Connection).toBe('close')
    expect(headers['Content-Type']).toBe('application/json')
    expect(headers['X-Signature']).toBe(sign('a-secret', body))
    expect(headers['X-Event-Name']).toBe('subscription_created')
  })

  it('preserves the exact method and body', async () => {
    const calls = stubFetchOnce()
    const body = JSON.stringify({ meta: { event_name: 'order_created' } })
    await callWebhook('http://fake.local', body, { secret: 's' })
    expect(calls[0]!.init.method).toBe('POST')
    expect(calls[0]!.init.body).toBe(body)
  })

  it('a rejected fetch (simulated socket close) propagates as a real failure — never swallowed', async () => {
    const mock = vi.fn(async () => {
      throw new TypeError('fetch failed')
    })
    globalThis.fetch = mock as unknown as typeof fetch
    const body = JSON.stringify({ meta: { event_name: 'subscription_created' } })
    await expect(callWebhook('http://fake.local', body, { secret: 's' })).rejects.toThrow('fetch failed')
    expect(mock).toHaveBeenCalledTimes(1) // exactly once — a webhook delivery is never blindly re-sent
  })
})

describe('lemon-squeezy-webhook Edge Function — real local HTTP (6B.1)', () => {
  let cfg: LocalConfig
  let functionsProcess: ChildProcess
  let envFile: { path: string; cleanup: () => void }
  let secret: string
  /** Shared household for negative-path tests that never reach the RPC (missing/wrong signature, disallowed variant) — safe to share since none of them ever write a row. */
  let sharedHouseholdId: string

  beforeAll(async () => {
    cfg = getLocalSupabaseConfig()
    assertLocalOnly(cfg.apiUrl)

    sharedHouseholdId = createHousehold().householdId
    const warmup = createHousehold()

    removeStaleContainer()
    secret = generateEphemeralToken()
    envFile = writeTempEnvFile({
      LEMON_SQUEEZY_WEBHOOK_SECRET: secret,
      LEMON_SQUEEZY_STORE_ID: STORE_ID,
      LEMON_SQUEEZY_PRO_VARIANT_IDS: ALLOWED_VARIANT_ID,
      LEMON_SQUEEZY_EXPECT_TEST_MODE: 'true',
    })
    functionsProcess = await startFunctionsServe(envFile.path, READY_TIMEOUT_MS)

    // Cold-start warmup: poll with a real, harmless, throwaway call (its own
    // dedicated household — never sharedHouseholdId) until the function
    // genuinely answers (mirrors fxEdgeLocal.test.ts's own warmup). Needs a
    // REAL ready checkout intent — a nonexistent one now makes the RPC raise
    // MN005, which surfaces as 500 (never in the warmup's accepted 200/400
    // set), so the loop would otherwise spin until the deadline every time.
    const warmupIntentId = createReadyCheckoutIntent(warmup.householdId, warmup.userId)
    const deadline = Date.now() + READY_TIMEOUT_MS
    for (;;) {
      const { raw } = subscriptionCreatedBody(warmup.householdId, { subId: `warmup-${Date.now()}`, checkoutIntentId: warmupIntentId })
      const res = await callWebhook(cfg.apiUrl, raw, { secret }).catch(() => null)
      if (res && (res.status === 200 || res.status === 400)) break
      if (Date.now() > deadline) throw new Error('lemon-squeezy-webhook never became ready in time')
      await new Promise((r) => setTimeout(r, 500))
    }
  }, 60_000)

  afterAll(async () => {
    functionsProcess?.kill()
    removeStaleContainer()
    envFile?.cleanup()
  }, 20_000)

  it('1. GET is rejected with 405 (POST only)', async () => {
    const res = await fetch(`${cfg.apiUrl}/functions/v1/lemon-squeezy-webhook`, { method: 'GET', headers: { Connection: 'close' } })
    expect(res.status).toBe(405)
  })

  it('2. a genuinely valid signature is accepted with NO Supabase Authorization header at all', async () => {
    const { householdId, userId } = createHousehold()
    const intentId = createReadyCheckoutIntent(householdId, userId)
    const { raw, subId } = subscriptionCreatedBody(householdId, { checkoutIntentId: intentId })
    const res = await callWebhook(cfg.apiUrl, raw, { secret })
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ outcome: 'applied' })
    expect(subscriptionRow(subId)?.status).toBe('active')
  })

  it('3. a missing signature is rejected with a generic 401, and creates no subscription row', async () => {
    const { raw, subId } = subscriptionCreatedBody(sharedHouseholdId)
    const res = await callWebhook(cfg.apiUrl, raw, { signature: null })
    expect(res.status).toBe(401)
    expect(res.body).toEqual({ error: 'unauthorized' })
    expect(subscriptionRow(subId)).toBeUndefined()
  })

  it('4. a wrong signature is rejected with a generic 401 — the function is never callable without a genuinely valid HMAC', async () => {
    const { raw, subId } = subscriptionCreatedBody(sharedHouseholdId)
    const res = await callWebhook(cfg.apiUrl, raw, { signature: 'f'.repeat(64) })
    expect(res.status).toBe(401)
    expect(res.body).toEqual({ error: 'unauthorized' })
    expect(subscriptionRow(subId)).toBeUndefined()
  })

  it('5. subscription_created for an unknown store/variant is rejected before any DB write', async () => {
    const { raw, subId } = subscriptionCreatedBody(sharedHouseholdId, { variantId: DISALLOWED_VARIANT_ID })
    const res = await callWebhook(cfg.apiUrl, raw, { secret })
    expect(res.status).toBe(400)
    expect(res.body).toEqual({ error: 'variant_not_allowed' })
    expect(subscriptionRow(subId)).toBeUndefined()
  })

  it('6. an exact duplicate delivery (same signature) returns 200 duplicate and produces no second effect', async () => {
    const { householdId, userId } = createHousehold()
    const intentId = createReadyCheckoutIntent(householdId, userId)
    const { raw, subId } = subscriptionCreatedBody(householdId, { checkoutIntentId: intentId })
    const first = await callWebhook(cfg.apiUrl, raw, { secret })
    expect(first.status).toBe(200)
    expect(first.body).toEqual({ outcome: 'applied' })

    const second = await callWebhook(cfg.apiUrl, raw, { secret })
    expect(second.status).toBe(200)
    expect(second.body).toEqual({ outcome: 'duplicate' })

    const count = dbQueryLocal(`select count(*)::int as c from public.subscriptions where ls_subscription_id = '${subId}'`)
    expect((count[0]?.c as number | undefined) ?? -1).toBe(1)
  })

  it('7. at least 10 genuinely concurrent identical requests produce exactly one applied effect', async () => {
    const { householdId, userId } = createHousehold()
    const intentId = createReadyCheckoutIntent(householdId, userId)
    const { raw, subId } = subscriptionCreatedBody(householdId, { checkoutIntentId: intentId })
    const BURST = 12
    const results = await Promise.all(Array.from({ length: BURST }, () => callWebhook(cfg.apiUrl, raw, { secret })))

    for (const r of results) expect(r.status).toBe(200)
    const applied = results.filter((r) => (r.body as { outcome?: string }).outcome === 'applied').length
    const duplicate = results.filter((r) => (r.body as { outcome?: string }).outcome === 'duplicate').length
    expect(applied).toBe(1)
    expect(duplicate).toBe(BURST - 1)

    const count = dbQueryLocal(`select count(*)::int as c from public.subscriptions where ls_subscription_id = '${subId}'`)
    expect((count[0]?.c as number | undefined) ?? -1).toBe(1)
    const ledgerCount = dbQueryLocal(
      `select count(*)::int as c from public.subscription_webhook_events where resource_id = '${subId}'`,
    )
    expect((ledgerCount[0]?.c as number | undefined) ?? -1).toBe(1)
  })

  it('8. a customer/subscription cannot be moved from household A to household B via a second subscription_created', async () => {
    const { householdId: householdA, userId: userA } = createHousehold()
    const { householdId: householdB, userId: userB } = createHousehold()
    const intentA = createReadyCheckoutIntent(householdA, userA)
    const intentB = createReadyCheckoutIntent(householdB, userB)
    const { raw } = subscriptionCreatedBody(householdA, { checkoutIntentId: intentA }) // creates a fresh customer under household A
    const created = JSON.parse(raw) as { data: { attributes: { customer_id: string } } }
    const custId = created.data.attributes.customer_id
    const firstRes = await callWebhook(cfg.apiUrl, raw, { secret })
    expect(firstRes.status).toBe(200) // sanity: A really did claim this customer

    // householdB's own intent is genuinely valid/ready/matching, so the RPC
    // reaches the anti-remap customer check itself, not an intent-binding
    // rejection — proving the underlying billing_customers constraint, not
    // just "the intent didn't validate".
    const remapBody = subscriptionCreatedBody(householdB, { customerId: custId, checkoutIntentId: intentB }).raw
    const res = await callWebhook(cfg.apiUrl, remapBody, { secret })
    expect(res.status).toBe(500) // a real DB constraint violation — never silently accepted
    expect(res.body).toEqual({ error: 'internal_error' })
  })

  it('9. subscription_created for a household that does not exist fails — never 200, no partial data', async () => {
    const ghostHousehold = randomUUID()
    const { raw, subId } = subscriptionCreatedBody(ghostHousehold)
    const res = await callWebhook(cfg.apiUrl, raw, { secret })
    expect(res.status).toBe(500)
    expect(subscriptionRow(subId)).toBeUndefined()
    const ledger = dbQueryLocal(`select count(*)::int as c from public.subscription_webhook_events where resource_id = '${subId}'`)
    expect((ledger[0]?.c as number | undefined) ?? -1).toBe(0)
  })

  it('10. cancelled/paused/past_due/unpaid/expired all produce the already-defined entitlement (spot check: cancelled -> Free once past ends_at)', async () => {
    const { householdId, userId } = createHousehold()
    const intentId = createReadyCheckoutIntent(householdId, userId)
    const { raw, subId } = subscriptionCreatedBody(householdId, { checkoutIntentId: intentId })
    const created = JSON.parse(raw) as { data: { attributes: { customer_id: string } }; meta: { custom_data: { household_id: string } } }
    await callWebhook(cfg.apiUrl, raw, { secret })

    const cancelBody = {
      meta: { event_name: 'subscription_cancelled', custom_data: null, test_mode: true },
      data: {
        type: 'subscriptions',
        id: subId,
        attributes: {
          store_id: Number(STORE_ID),
          customer_id: created.data.attributes.customer_id,
          variant_id: Number(ALLOWED_VARIANT_ID),
          status: 'cancelled',
          pause: null,
          renews_at: null,
          ends_at: new Date(Date.now() - 1000).toISOString(), // already in the past
          trial_ends_at: null,
          updated_at: new Date(Date.now() + 1000).toISOString(),
          test_mode: true,
        },
      },
    }
    const cancelRaw = JSON.stringify(cancelBody)
    const res = await callWebhook(cfg.apiUrl, cancelRaw, { secret })
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ outcome: 'applied' })
    expect(subscriptionRow(subId)?.status).toBe('cancelled')

    const plan = dbQueryLocal(`select plan from public.household_plan_snapshot('${householdId}')`)
    expect(plan[0]?.plan).toBe('free')
  })

  it('11. a valid, signed, but unsupported event returns 200 ignored_unsupported', async () => {
    const raw = JSON.stringify({
      meta: { event_name: 'order_created', custom_data: null, test_mode: true },
      data: { type: 'orders', id: `order-${randomUUID().slice(0, 8)}`, attributes: { store_id: Number(STORE_ID), test_mode: true } },
    })
    const res = await callWebhook(cfg.apiUrl, raw, { secret })
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ outcome: 'ignored_unsupported' })
  })

  it('12. anon cannot call the internal RPC directly over PostgREST', async () => {
    const res = await fetch(`${cfg.apiUrl}/rest/v1/rpc/process_lemon_squeezy_webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: cfg.anonKey, Authorization: `Bearer ${cfg.anonKey}` },
      body: JSON.stringify({
        p_ls_signature: 'x'.repeat(64), p_event_name: 'subscription_created', p_resource_type: 'subscriptions',
        p_resource_id: '1', p_test_mode: true, p_payload: {},
      }),
    })
    expect([401, 404]).toContain(res.status) // PostgREST hides a function with zero grants as 404 or answers 401 for anon
  })

  it('13. the ledger stores no raw body and no PII for any event processed in this suite', async () => {
    const columns = dbQueryLocal(
      `select column_name from information_schema.columns where table_schema = 'public' and table_name = 'subscription_webhook_events' order by column_name`,
    )
    const names = columns.map((r) => r.column_name)
    expect(names).toEqual(['event_name', 'id', 'ls_signature', 'processed_at', 'resource_id', 'resource_type', 'test_mode'])
    for (const forbidden of ['email', 'card', 'body', 'secret', 'portal', 'url']) {
      expect(names.join(',')).not.toContain(forbidden)
    }
  })
})
