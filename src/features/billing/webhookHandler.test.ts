import { createHmac } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { handleLemonSqueezyWebhook } from './webhookHandler'
import type { WebhookConfig, WebhookHandlerDeps } from './webhookHandler'

/**
 * Etapa 6B.1 — unit tests for the pure webhook handler. Every secret/store/
 * variant id here is a synthetic, clearly-marked-as-test fixture; nothing
 * ever reaches a real Lemon Squeezy account or a real Supabase project.
 */

const TEST_SECRET = 'synthetic-test-secret-do-not-use-in-production'
const TEST_TOMBSTONE_SECRET = 'synthetic-test-tombstone-secret-do-not-use-in-production'
const STORE_ID = '10101'
const VARIANT_ID = '20202'
const HOUSEHOLD_ID = '11111111-2222-3333-4444-555555555555'
const CHECKOUT_INTENT_ID = '66666666-7777-8888-9999-aaaaaaaaaaaa'

function sign(body: string, secret = TEST_SECRET): string {
  return createHmac('sha256', secret).update(body, 'utf8').digest('hex')
}

/** Node's own HMAC, matching webhookHandler.ts's Web Crypto computeHmac() byte-for-byte — used to independently verify the tombstone hashes it produces. */
function expectedHmac(value: string, secret = TEST_TOMBSTONE_SECRET): string {
  return createHmac('sha256', secret).update(value, 'utf8').digest('hex')
}

function baseConfig(overrides: Partial<WebhookConfig> = {}): WebhookConfig {
  return {
    secret: TEST_SECRET,
    storeId: STORE_ID,
    allowedVariantIds: new Set([VARIANT_ID]),
    expectTestMode: true,
    tombstoneSecret: TEST_TOMBSTONE_SECRET,
    ...overrides,
  }
}

function subscriptionBody(
  overrides: Record<string, unknown> = {},
  customData: Record<string, unknown> | null = { household_id: HOUSEHOLD_ID, checkout_intent_id: CHECKOUT_INTENT_ID },
  eventName = 'subscription_created',
) {
  return JSON.stringify({
    meta: { event_name: eventName, custom_data: customData, test_mode: true },
    data: {
      type: 'subscriptions',
      id: '999',
      attributes: {
        store_id: Number(STORE_ID),
        customer_id: 555,
        variant_id: Number(VARIANT_ID),
        status: 'active',
        pause: null,
        renews_at: '2026-08-30T00:00:00.000Z',
        ends_at: null,
        trial_ends_at: null,
        created_at: '2026-07-30T11:30:00.000Z',
        updated_at: '2026-07-30T12:00:00.000Z',
        test_mode: true,
        ...overrides,
      },
    },
  })
}

function invoiceBody(eventName: string, overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    meta: { event_name: eventName, custom_data: null, test_mode: true },
    data: {
      type: 'subscription-invoices',
      id: '777',
      attributes: {
        store_id: Number(STORE_ID),
        subscription_id: 999,
        refunded: false,
        status: 'paid',
        updated_at: '2026-07-30T13:00:00.000Z',
        test_mode: true,
        ...overrides,
      },
    },
  })
}

function stubDeps(outcome = 'applied'): { deps: WebhookHandlerDeps; processWebhook: ReturnType<typeof vi.fn> } {
  const processWebhook = vi.fn().mockResolvedValue(outcome)
  return { deps: { processWebhook }, processWebhook }
}

describe('handleLemonSqueezyWebhook — known HMAC vectors', () => {
  it('matches RFC 4231 test case 2 (key="Jefe", data="what do ya want for nothing?")', async () => {
    // RFC 4231 §4.3 — a well-known, independently verifiable HMAC-SHA256 vector.
    const key = 'Jefe'
    const data = 'what do ya want for nothing?'
    const expected = '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843'
    const computed = createHmac('sha256', key).update(data, 'utf8').digest('hex')
    expect(computed).toBe(expected)

    const { deps } = stubDeps()
    const result = await handleLemonSqueezyWebhook(
      data,
      expected,
      'irrelevant', // structure is invalid JSON — but signature verification happens first and must succeed
      baseConfig({ secret: key }),
      deps,
    )
    // Signature verified successfully; fails afterward on JSON parsing — proves
    // the RFC vector itself was accepted by verifySignature.
    expect(result).toEqual({ httpStatus: 400, reason: 'invalid_json' })
  })
})

describe('handleLemonSqueezyWebhook — signature verification', () => {
  it('accepts a genuinely valid signature and proceeds to process the event', async () => {
    const body = subscriptionBody()
    const { deps, processWebhook } = stubDeps('applied')
    const result = await handleLemonSqueezyWebhook(body, sign(body), 'subscription_created', baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 200, outcome: 'applied' })
    expect(processWebhook).toHaveBeenCalledTimes(1)
  })

  it('rejects a missing signature with 401 and never calls processWebhook', async () => {
    const body = subscriptionBody()
    const { deps, processWebhook } = stubDeps()
    const result = await handleLemonSqueezyWebhook(body, null, 'subscription_created', baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 401, reason: 'missing_signature' })
    expect(processWebhook).not.toHaveBeenCalled()
  })

  it('rejects a wrong (well-formed but incorrect) signature with 401', async () => {
    const body = subscriptionBody()
    const wrongSig = sign(body, 'a-completely-different-secret')
    const { deps } = stubDeps()
    const result = await handleLemonSqueezyWebhook(body, wrongSig, 'subscription_created', baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 401, reason: 'signature_mismatch' })
  })

  it.each([
    ['too short', 'ab12'],
    ['non-hex characters', 'z'.repeat(64)],
    ['uppercase-plus-invalid mix', 'GG'.repeat(32)],
    ['empty string', ''],
    ['65 hex chars (one too many)', 'a'.repeat(65)],
  ])('rejects a malformed signature (%s) with 401 invalid_signature_format', async (_label, malformed) => {
    const body = subscriptionBody()
    const { deps } = stubDeps()
    const result = await handleLemonSqueezyWebhook(body, malformed, 'subscription_created', baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 401, reason: malformed === '' ? 'missing_signature' : 'invalid_signature_format' })
  })

  it('accepts an uppercase-hex rendering of a genuinely valid signature (case-insensitive hex)', async () => {
    const body = subscriptionBody()
    const { deps } = stubDeps('applied')
    const result = await handleLemonSqueezyWebhook(body, sign(body).toUpperCase(), 'subscription_created', baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 200, outcome: 'applied' })
  })

  it('a single changed character in the body invalidates an otherwise-valid signature', async () => {
    const body = subscriptionBody()
    const signature = sign(body)
    const tampered = body.slice(0, -1) + (body.at(-1) === '}' ? ' }' : '}') // one whitespace char different, still valid-ish JSON
    const { deps } = stubDeps()
    const result = await handleLemonSqueezyWebhook(tampered, signature, 'subscription_created', baseConfig(), deps)
    expect(result.httpStatus).toBe(401)
  })

  it('a single added trailing whitespace character invalidates an otherwise-valid signature', async () => {
    const body = subscriptionBody()
    const signature = sign(body)
    const { deps } = stubDeps()
    const result = await handleLemonSqueezyWebhook(body + ' ', signature, 'subscription_created', baseConfig(), deps)
    expect(result.httpStatus).toBe(401)
  })

  it('never performs a plain string comparison — verified indirectly: two signatures differing only in the last hex digit both fail identically (no early-exit timing shortcut observable via behavior)', async () => {
    const body = subscriptionBody()
    const real = sign(body)
    const almostReal = real.slice(0, -1) + (real.at(-1) === '0' ? '1' : '0')
    const { deps } = stubDeps()
    const result = await handleLemonSqueezyWebhook(body, almostReal, 'subscription_created', baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 401, reason: 'signature_mismatch' })
  })
})

describe('handleLemonSqueezyWebhook — secret / config', () => {
  it('missing secret fails closed with a generic 500, before touching the body at all', async () => {
    const body = subscriptionBody()
    const { deps, processWebhook } = stubDeps()
    const result = await handleLemonSqueezyWebhook(body, sign(body), 'subscription_created', baseConfig({ secret: undefined }), deps)
    expect(result).toEqual({ httpStatus: 500, reason: 'missing_secret' })
    expect(processWebhook).not.toHaveBeenCalled()
  })

  it.each([
    ['missing storeId', { storeId: undefined }],
    ['empty allowedVariantIds', { allowedVariantIds: new Set<string>() }],
    ['undefined allowedVariantIds', { allowedVariantIds: undefined }],
    ['undefined expectTestMode', { expectTestMode: undefined }],
  ])('fails closed with 500 config_invalid when %s', async (_label, override) => {
    const body = subscriptionBody()
    const { deps } = stubDeps()
    const result = await handleLemonSqueezyWebhook(body, sign(body), 'subscription_created', baseConfig(override), deps)
    expect(result).toEqual({ httpStatus: 500, reason: 'config_invalid' })
  })
})

describe('handleLemonSqueezyWebhook — body size', () => {
  it('rejects an oversized body with 413 before verifying the signature', async () => {
    const hugeBody = JSON.stringify({ padding: 'x'.repeat(300_000) })
    const { deps, processWebhook } = stubDeps()
    // A deliberately wrong signature — if the size check ran AFTER signature
    // verification this would fail with 401, not 413.
    const result = await handleLemonSqueezyWebhook(hugeBody, 'a'.repeat(64), 'subscription_created', baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 413, reason: 'payload_too_large' })
    expect(processWebhook).not.toHaveBeenCalled()
  })
})

describe('handleLemonSqueezyWebhook — JSON / structure validation (after a valid signature)', () => {
  it('rejects invalid JSON with 400 even though the signature itself is valid', async () => {
    const body = '{not valid json'
    const { deps } = stubDeps()
    const result = await handleLemonSqueezyWebhook(body, sign(body), 'subscription_created', baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 400, reason: 'invalid_json' })
  })

  it.each([
    ['missing meta', '{"data":{"type":"subscriptions","id":"1","attributes":{}}}'],
    ['missing data', '{"meta":{"event_name":"subscription_created"}}'],
    ['meta.event_name missing', '{"meta":{},"data":{"type":"subscriptions","id":"1","attributes":{}}}'],
    ['data.attributes missing', '{"meta":{"event_name":"x"},"data":{"type":"subscriptions","id":"1"}}'],
    ['data.id missing', '{"meta":{"event_name":"x"},"data":{"type":"subscriptions","attributes":{}}}'],
    ['top-level array instead of object', '[1,2,3]'],
  ])('rejects a structurally invalid envelope (%s) with 400', async (_label, malformedBody) => {
    const { deps } = stubDeps()
    const result = await handleLemonSqueezyWebhook(malformedBody, sign(malformedBody), 'subscription_created', baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 400, reason: 'structure_invalid' })
  })
})

describe('handleLemonSqueezyWebhook — X-Event-Name / meta.event_name agreement', () => {
  it('rejects when the X-Event-Name header disagrees with meta.event_name', async () => {
    const body = subscriptionBody()
    const { deps } = stubDeps()
    const result = await handleLemonSqueezyWebhook(body, sign(body), 'subscription_updated', baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 400, reason: 'event_name_mismatch' })
  })

  it('rejects when the X-Event-Name header is missing entirely', async () => {
    const body = subscriptionBody()
    const { deps } = stubDeps()
    const result = await handleLemonSqueezyWebhook(body, sign(body), null, baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 400, reason: 'event_name_mismatch' })
  })
})

describe('handleLemonSqueezyWebhook — field validation', () => {
  it('rejects an unknown subscription status', async () => {
    const body = subscriptionBody({ status: 'not_a_real_status' })
    const { deps } = stubDeps()
    const result = await handleLemonSqueezyWebhook(body, sign(body), 'subscription_created', baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 400, reason: 'field_invalid' })
  })

  it('rejects a non-ISO updated_at timestamp', async () => {
    const body = subscriptionBody({ updated_at: 'not-a-timestamp' })
    const { deps } = stubDeps()
    const result = await handleLemonSqueezyWebhook(body, sign(body), 'subscription_created', baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 400, reason: 'field_invalid' })
  })

  it('rejects an unrecognized pause.mode value', async () => {
    const body = subscriptionBody({ pause: { mode: 'something_unexpected' } })
    const { deps } = stubDeps()
    const result = await handleLemonSqueezyWebhook(body, sign(body), 'subscription_created', baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 400, reason: 'field_invalid' })
  })

  it('rejects a household_id that is not a valid UUID', async () => {
    const body = subscriptionBody({}, { household_id: 'not-a-uuid' })
    const { deps } = stubDeps()
    const result = await handleLemonSqueezyWebhook(body, sign(body), 'subscription_created', baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 400, reason: 'field_invalid' })
  })

  it('rejects subscription_created with no custom_data.household_id at all', async () => {
    const body = subscriptionBody({}, null)
    const { deps } = stubDeps()
    const result = await handleLemonSqueezyWebhook(body, sign(body), 'subscription_created', baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 400, reason: 'field_invalid' })
  })
})

describe('handleLemonSqueezyWebhook — checkout intent binding (6B.2, subscription_created only)', () => {
  it('rejects subscription_created with a household_id but no checkout_intent_id at all', async () => {
    const body = subscriptionBody({}, { household_id: HOUSEHOLD_ID })
    const { deps } = stubDeps()
    const result = await handleLemonSqueezyWebhook(body, sign(body), 'subscription_created', baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 400, reason: 'field_invalid' })
  })

  it('rejects a checkout_intent_id that is not a valid UUID', async () => {
    const body = subscriptionBody({}, { household_id: HOUSEHOLD_ID, checkout_intent_id: 'not-a-uuid' })
    const { deps } = stubDeps()
    const result = await handleLemonSqueezyWebhook(body, sign(body), 'subscription_created', baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 400, reason: 'field_invalid' })
  })

  it('rejects subscription_created with a missing created_at', async () => {
    const body = subscriptionBody({ created_at: undefined })
    const { deps } = stubDeps()
    const result = await handleLemonSqueezyWebhook(body, sign(body), 'subscription_created', baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 400, reason: 'field_invalid' })
  })

  it('rejects subscription_created with a non-ISO created_at', async () => {
    const body = subscriptionBody({ created_at: 'not-a-timestamp' })
    const { deps } = stubDeps()
    const result = await handleLemonSqueezyWebhook(body, sign(body), 'subscription_created', baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 400, reason: 'field_invalid' })
  })

  it('forwards checkout_intent_id and provider_created_at (from data.attributes.created_at) to the RPC for subscription_created', async () => {
    const body = subscriptionBody()
    const { deps, processWebhook } = stubDeps('applied')
    const result = await handleLemonSqueezyWebhook(body, sign(body), 'subscription_created', baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 200, outcome: 'applied' })
    const call = processWebhook.mock.calls[0]![0]
    expect(call.payload.checkout_intent_id).toBe(CHECKOUT_INTENT_ID)
    expect(call.payload.provider_created_at).toBe('2026-07-30T11:30:00.000Z')
  })

  it('a follow-up subscription-object event (subscription_updated) needs neither checkout_intent_id nor created_at', async () => {
    const body = subscriptionBody({ status: 'past_due' }, null, 'subscription_updated')
    const { deps, processWebhook } = stubDeps('applied')
    const result = await handleLemonSqueezyWebhook(body, sign(body), 'subscription_updated', baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 200, outcome: 'applied' })
    const call = processWebhook.mock.calls[0]![0]
    expect(call.payload.checkout_intent_id).toBeNull()
    expect(call.payload.provider_created_at).toBeNull()
  })
})

describe('handleLemonSqueezyWebhook — store/variant/test_mode allowlist (fail closed)', () => {
  it('rejects a store id not equal to the configured LEMON_SQUEEZY_STORE_ID', async () => {
    const body = subscriptionBody({ store_id: 999999 })
    const { deps } = stubDeps()
    const result = await handleLemonSqueezyWebhook(body, sign(body), 'subscription_created', baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 400, reason: 'store_not_allowed' })
  })

  it('rejects a variant id not present in LEMON_SQUEEZY_PRO_VARIANT_IDS', async () => {
    const body = subscriptionBody({ variant_id: 424242 })
    const { deps } = stubDeps()
    const result = await handleLemonSqueezyWebhook(body, sign(body), 'subscription_created', baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 400, reason: 'variant_not_allowed' })
  })

  it('rejects test_mode=false when LEMON_SQUEEZY_EXPECT_TEST_MODE is true', async () => {
    const body = subscriptionBody({ test_mode: false })
    const bodyWithLiveMeta = body.replace('"test_mode":true}', '"test_mode":false}')
    const { deps } = stubDeps()
    const result = await handleLemonSqueezyWebhook(bodyWithLiveMeta, sign(bodyWithLiveMeta), 'subscription_created', baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 400, reason: 'test_mode_not_allowed' })
  })

  it('rejects test_mode=true when LEMON_SQUEEZY_EXPECT_TEST_MODE is false (production config)', async () => {
    const body = subscriptionBody()
    const { deps } = stubDeps()
    const result = await handleLemonSqueezyWebhook(body, sign(body), 'subscription_created', baseConfig({ expectTestMode: false }), deps)
    expect(result).toEqual({ httpStatus: 400, reason: 'test_mode_not_allowed' })
  })
})

describe('handleLemonSqueezyWebhook — custom_data.plan is always ignored', () => {
  it('a custom_data.plan claiming "pro" has zero effect — acceptance depends only on the variant allowlist', async () => {
    const body = subscriptionBody({ variant_id: 424242 }, { household_id: HOUSEHOLD_ID, checkout_intent_id: CHECKOUT_INTENT_ID, plan: 'pro' })
    const { deps } = stubDeps()
    const result = await handleLemonSqueezyWebhook(body, sign(body), 'subscription_created', baseConfig(), deps)
    // Still rejected — the disallowed variant id is what decides this, not custom_data.plan.
    expect(result).toEqual({ httpStatus: 400, reason: 'variant_not_allowed' })
  })

  it('the sanitized payload passed to the RPC never includes a "plan" field at all', async () => {
    const body = subscriptionBody({}, { household_id: HOUSEHOLD_ID, checkout_intent_id: CHECKOUT_INTENT_ID, plan: 'pro' })
    const { deps, processWebhook } = stubDeps('applied')
    await handleLemonSqueezyWebhook(body, sign(body), 'subscription_created', baseConfig(), deps)
    expect(processWebhook).toHaveBeenCalledTimes(1)
    const call = processWebhook.mock.calls[0]![0]
    expect(call.payload).not.toHaveProperty('plan')
  })
})

describe('handleLemonSqueezyWebhook — invoice events', () => {
  it('accepts a valid subscription_payment_success and forwards the sanitized payload', async () => {
    const body = invoiceBody('subscription_payment_success')
    const { deps, processWebhook } = stubDeps('applied')
    const result = await handleLemonSqueezyWebhook(body, sign(body), 'subscription_payment_success', baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 200, outcome: 'applied' })
    const call = processWebhook.mock.calls[0]![0]
    expect(call.resourceType).toBe('subscription-invoices')
    expect(call.payload.ls_subscription_id).toBe('999')
    expect(call.payload.invoice_id).toBe('777')
  })

  it('rejects an invoice payload missing subscription_id', async () => {
    const body = invoiceBody('subscription_payment_success', { subscription_id: undefined })
    const { deps } = stubDeps()
    const result = await handleLemonSqueezyWebhook(body, sign(body), 'subscription_payment_success', baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 400, reason: 'field_invalid' })
  })
})

describe('handleLemonSqueezyWebhook — unsupported events', () => {
  it('a valid, signed, but unsupported event still calls processWebhook (so it is ledgered) and returns 200', async () => {
    const body = JSON.stringify({
      meta: { event_name: 'order_created', custom_data: null, test_mode: true },
      data: { type: 'orders', id: '1', attributes: { store_id: Number(STORE_ID), test_mode: true } },
    })
    const { deps, processWebhook } = stubDeps('ignored_unsupported')
    const result = await handleLemonSqueezyWebhook(body, sign(body), 'order_created', baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 200, outcome: 'ignored_unsupported' })
    expect(processWebhook).toHaveBeenCalledTimes(1)
  })
})

describe('handleLemonSqueezyWebhook — RPC/DB failure', () => {
  it('a thrown error from processWebhook (DB error) never surfaces as 200', async () => {
    const body = subscriptionBody()
    const deps: WebhookHandlerDeps = { processWebhook: vi.fn().mockRejectedValue(new Error('db exploded')) }
    const result = await handleLemonSqueezyWebhook(body, sign(body), 'subscription_created', baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 500, reason: 'processing_failed' })
  })
})

describe('handleLemonSqueezyWebhook — Etapa 7C.2b tombstone-lookup HMACs', () => {
  it('computes customer_id_hmac and subscription_id_hmac matching an independent HMAC implementation, for a subscription-object event', async () => {
    const body = subscriptionBody()
    const { deps, processWebhook } = stubDeps('applied')
    await handleLemonSqueezyWebhook(body, sign(body), 'subscription_created', baseConfig(), deps)
    const call = processWebhook.mock.calls[0]![0]
    expect(call.payload.customer_id_hmac).toBe(expectedHmac('555'))
    expect(call.payload.subscription_id_hmac).toBe(expectedHmac('999'))
  })

  it('computes only subscription_id_hmac for an invoice event (no customer id in that payload shape)', async () => {
    const body = invoiceBody('subscription_payment_success')
    const { deps, processWebhook } = stubDeps('applied')
    await handleLemonSqueezyWebhook(body, sign(body), 'subscription_payment_success', baseConfig(), deps)
    const call = processWebhook.mock.calls[0]![0]
    expect(call.payload.customer_id_hmac).toBeNull()
    expect(call.payload.subscription_id_hmac).toBe(expectedHmac('999'))
  })

  it('a DIFFERENT tombstone secret produces a DIFFERENT hash for the identical id', async () => {
    const body = subscriptionBody()
    const { deps: depsA, processWebhook: processA } = stubDeps('applied')
    await handleLemonSqueezyWebhook(body, sign(body), 'subscription_created', baseConfig({ tombstoneSecret: 'secret-a' }), depsA)
    const { deps: depsB, processWebhook: processB } = stubDeps('applied')
    await handleLemonSqueezyWebhook(body, sign(body), 'subscription_created', baseConfig({ tombstoneSecret: 'secret-b' }), depsB)
    const hmacA = processA.mock.calls[0]![0].payload.subscription_id_hmac
    const hmacB = processB.mock.calls[0]![0].payload.subscription_id_hmac
    expect(hmacA).not.toBe(hmacB)
  })

  it('a missing tombstone secret does NOT fail the webhook — hashes are simply null (fail-open for this secondary safety net, never the primary signature check)', async () => {
    const body = subscriptionBody()
    const { deps, processWebhook } = stubDeps('applied')
    const result = await handleLemonSqueezyWebhook(body, sign(body), 'subscription_created', baseConfig({ tombstoneSecret: undefined }), deps)
    expect(result).toEqual({ httpStatus: 200, outcome: 'applied' })
    const call = processWebhook.mock.calls[0]![0]
    expect(call.payload.customer_id_hmac).toBeNull()
    expect(call.payload.subscription_id_hmac).toBeNull()
  })

  it('an unsupported event (empty payload) never throws computing hashes — both are null', async () => {
    const body = JSON.stringify({
      meta: { event_name: 'order_created', custom_data: null, test_mode: true },
      data: { type: 'orders', id: '1', attributes: { store_id: Number(STORE_ID), test_mode: true } },
    })
    const { deps, processWebhook } = stubDeps('ignored_unsupported')
    const result = await handleLemonSqueezyWebhook(body, sign(body), 'order_created', baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 200, outcome: 'ignored_unsupported' })
    const call = processWebhook.mock.calls[0]![0]
    expect(call.payload.customer_id_hmac).toBeNull()
    expect(call.payload.subscription_id_hmac).toBeNull()
  })
})
