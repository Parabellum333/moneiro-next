import { describe, expect, it, vi } from 'vitest'
import { handleCheckoutCreate } from './checkoutHandler'
import type { CheckoutConfig, CheckoutHandlerDeps, HouseholdRole, ProviderResponse, ReserveOutcome } from './checkoutHandler'

/**
 * Etapa 6B.2 — unit tests for the pure checkout-create request handler.
 * Every id/key/url here is a synthetic, clearly-marked-as-test fixture;
 * nothing ever reaches a real Lemon Squeezy account or a real Supabase
 * project. `deps.postCheckout` is a plain vi.fn() — the entrypoint's own
 * implementation of it is the only place a real `fetch()` ever happens.
 */

const HOUSEHOLD_ID = '11111111-2222-3333-4444-555555555555'
const OTHER_HOUSEHOLD_ID = '99999999-8888-7777-6666-555555555555'
const USER_ID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
const INTENT_ID = '66666666-7777-8888-9999-aaaaaaaaaaaa'
const STORE_ID = '5000'
const MONTHLY_VARIANT_ID = '6001'
const ANNUAL_VARIANT_ID = '6002'
const CHECKOUT_HOST = 'moneiro-test.lemonsqueezy.com'
const APP_URL = 'https://app.moneiro.test'

function baseConfig(overrides: Partial<CheckoutConfig> = {}): CheckoutConfig {
  return {
    apiKey: 'ls-api-key-synthetic-test',
    apiBase: 'https://fake-lemonsqueezy.test/v1',
    storeId: STORE_ID,
    monthlyVariantId: MONTHLY_VARIANT_ID,
    annualVariantId: ANNUAL_VARIANT_ID,
    allowedVariantIds: new Set([MONTHLY_VARIANT_ID, ANNUAL_VARIANT_ID]),
    expectTestMode: true,
    appUrl: APP_URL,
    checkoutHost: CHECKOUT_HOST,
    ...overrides,
  }
}

function validProviderResponse(overrides: Record<string, unknown> = {}): ProviderResponse {
  return {
    status: 201,
    contentType: 'application/vnd.api+json',
    json: {
      data: {
        type: 'checkouts',
        id: 'checkout-abc123',
        attributes: {
          store_id: Number(STORE_ID),
          variant_id: Number(MONTHLY_VARIANT_ID),
          test_mode: true,
          expires_at: '2026-08-01T00:00:00.000Z',
          url: `https://${CHECKOUT_HOST}/checkout/buy/abc123`,
          ...overrides,
        },
      },
    },
  }
}

function stubDeps(
  overrides: Partial<CheckoutHandlerDeps> = {},
): CheckoutHandlerDeps & { calls: { [K in keyof CheckoutHandlerDeps]: ReturnType<typeof vi.fn> } } {
  const defaults = {
    getUser: vi.fn().mockResolvedValue({ id: USER_ID, email: 'owner@example.test' }),
    getHouseholdRole: vi.fn().mockResolvedValue('owner' satisfies HouseholdRole),
    reserveCheckoutIntent: vi.fn().mockResolvedValue({
      intentId: INTENT_ID,
      outcome: 'claimed_creating',
      checkoutUrl: null,
      checkoutExpiresAt: null,
    } satisfies ReserveOutcome),
    postCheckout: vi.fn().mockResolvedValue(validProviderResponse()),
    finalizeCheckoutIntent: vi.fn().mockResolvedValue(undefined),
    failCheckoutIntent: vi.fn().mockResolvedValue(undefined),
    nowMs: vi.fn().mockReturnValue(Date.parse('2026-07-31T00:00:00.000Z')),
  }
  // calls must reflect the FINAL (possibly overridden) functions — every
  // field here is itself a vi.fn(), so the merged deps object doubles as
  // its own call-record.
  const deps = { ...defaults, ...overrides }
  return { ...deps, calls: deps } as never
}

function validBody(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({ householdId: HOUSEHOLD_ID, billingPeriod: 'monthly', ...overrides })
}

describe('handleCheckoutCreate — auth', () => {
  it('rejects a missing Authorization header', async () => {
    const deps = stubDeps()
    const result = await handleCheckoutCreate(null, validBody(), baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 401, reason: 'missing_token' })
    expect(deps.calls.getUser).not.toHaveBeenCalled()
  })

  it('rejects a malformed Authorization header (not "Bearer <token>")', async () => {
    const deps = stubDeps()
    const result = await handleCheckoutCreate('Basic abc123', validBody(), baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 401, reason: 'missing_token' })
  })

  it('rejects a token Supabase Auth itself does not recognize', async () => {
    const deps = stubDeps({ getUser: vi.fn().mockResolvedValue(null) })
    const result = await handleCheckoutCreate('Bearer bad-token', validBody(), baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 401, reason: 'invalid_token' })
  })
})

describe('handleCheckoutCreate — body validation', () => {
  it('rejects invalid JSON', async () => {
    const deps = stubDeps()
    const result = await handleCheckoutCreate('Bearer t', '{not json', baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 400, reason: 'invalid_json' })
  })

  it('rejects a missing householdId', async () => {
    const deps = stubDeps()
    const result = await handleCheckoutCreate('Bearer t', JSON.stringify({ billingPeriod: 'monthly' }), baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 400, reason: 'invalid_body' })
  })

  it('rejects a householdId that is not a valid UUID', async () => {
    const deps = stubDeps()
    const result = await handleCheckoutCreate('Bearer t', validBody({ householdId: 'not-a-uuid' }), baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 400, reason: 'invalid_body' })
  })

  it('rejects a billingPeriod that is neither monthly nor annual', async () => {
    const deps = stubDeps()
    const result = await handleCheckoutCreate('Bearer t', validBody({ billingPeriod: 'weekly' }), baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 400, reason: 'invalid_body' })
  })

  it('rejects an oversized body', async () => {
    const deps = stubDeps()
    const body = JSON.stringify({ householdId: HOUSEHOLD_ID, billingPeriod: 'monthly', padding: 'x'.repeat(20_000) })
    const result = await handleCheckoutCreate('Bearer t', body, baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 400, reason: 'invalid_body' })
  })
})

describe('handleCheckoutCreate — owner-only', () => {
  it.each(['admin', 'member', 'viewer'] as const)('rejects a caller with role=%s', async (role) => {
    const deps = stubDeps({ getHouseholdRole: vi.fn().mockResolvedValue(role) })
    const result = await handleCheckoutCreate('Bearer t', validBody(), baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 403, reason: 'not_owner' })
    expect(deps.calls.reserveCheckoutIntent).not.toHaveBeenCalled()
  })

  it('rejects a caller who is not a member of the household at all (same response as a non-owner — never reveals existence)', async () => {
    const deps = stubDeps({ getHouseholdRole: vi.fn().mockResolvedValue(null) })
    const result = await handleCheckoutCreate('Bearer t', validBody({ householdId: OTHER_HOUSEHOLD_ID }), baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 403, reason: 'not_owner' })
  })

  it('accepts a genuine owner and proceeds to reserve a checkout intent for exactly that household/user', async () => {
    const deps = stubDeps()
    await handleCheckoutCreate('Bearer t', validBody(), baseConfig(), deps)
    expect(deps.calls.reserveCheckoutIntent).toHaveBeenCalledWith(HOUSEHOLD_ID, USER_ID, 'monthly', MONTHLY_VARIANT_ID)
  })
})

describe('handleCheckoutCreate — client-supplied fields are always ignored', () => {
  it('a client-supplied variantId/storeId/price/redirectUrl/plan has zero effect on the resolved variant or the built request', async () => {
    const deps = stubDeps()
    const body = validBody({
      variantId: 'evil-variant',
      storeId: 'evil-store',
      price: 1,
      redirectUrl: 'https://evil.example.test',
      plan: 'pro',
      email: 'attacker@evil.test',
    })
    await handleCheckoutCreate('Bearer t', body, baseConfig(), deps)
    expect(deps.calls.reserveCheckoutIntent).toHaveBeenCalledWith(HOUSEHOLD_ID, USER_ID, 'monthly', MONTHLY_VARIANT_ID)
    const sent = deps.calls.postCheckout.mock.calls[0]![0]
    expect(sent.data.relationships.variant.data.id).toBe(MONTHLY_VARIANT_ID)
    expect(sent.data.relationships.store.data.id).toBe(STORE_ID)
    expect(sent.data.attributes.checkout_data.email).toBe('owner@example.test') // from the authenticated user, never the body
    expect(sent.data.attributes.product_options.redirect_url).toContain(APP_URL)
    expect(JSON.stringify(sent)).not.toContain('evil')
    expect(JSON.stringify(sent)).not.toContain('custom_price')
  })
})

describe('handleCheckoutCreate — config validation (fail closed)', () => {
  it.each([
    ['missing apiKey', { apiKey: undefined }],
    ['missing storeId', { storeId: undefined }],
    ['missing monthlyVariantId', { monthlyVariantId: undefined }],
    ['missing annualVariantId', { annualVariantId: undefined }],
    ['undefined expectTestMode', { expectTestMode: undefined }],
    ['missing appUrl', { appUrl: undefined }],
    ['missing checkoutHost', { checkoutHost: undefined }],
    ['empty allowedVariantIds', { allowedVariantIds: new Set<string>() }],
  ])('fails closed with 500 config_invalid when %s', async (_label, override) => {
    const deps = stubDeps()
    const result = await handleCheckoutCreate('Bearer t', validBody(), baseConfig(override), deps)
    expect(result).toEqual({ httpStatus: 500, reason: 'config_invalid' })
    expect(deps.calls.getUser).not.toHaveBeenCalled()
  })

  it('fails closed when the monthly/annual variant ids are not themselves members of allowedVariantIds', async () => {
    const deps = stubDeps()
    const result = await handleCheckoutCreate('Bearer t', validBody(), baseConfig({ allowedVariantIds: new Set(['some-other-variant']) }), deps)
    expect(result).toEqual({ httpStatus: 500, reason: 'config_invalid' })
  })
})

describe('handleCheckoutCreate — reserve_checkout_intent outcome routing', () => {
  it('reuse_ready returns the existing url/expiry with reused=true and never calls Lemon Squeezy', async () => {
    const deps = stubDeps({
      reserveCheckoutIntent: vi.fn().mockResolvedValue({
        intentId: INTENT_ID,
        outcome: 'reuse_ready',
        checkoutUrl: 'https://reuse.example.test/checkout',
        checkoutExpiresAt: '2026-08-01T00:20:00.000Z',
      } satisfies ReserveOutcome),
    })
    const result = await handleCheckoutCreate('Bearer t', validBody(), baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 200, url: 'https://reuse.example.test/checkout', expiresAt: '2026-08-01T00:20:00.000Z', reused: true })
    expect(deps.calls.postCheckout).not.toHaveBeenCalled()
  })

  it('wait_in_progress returns 409 checkout_in_progress and never calls Lemon Squeezy', async () => {
    const deps = stubDeps({
      reserveCheckoutIntent: vi.fn().mockResolvedValue({ intentId: INTENT_ID, outcome: 'wait_in_progress', checkoutUrl: null, checkoutExpiresAt: null } satisfies ReserveOutcome),
    })
    const result = await handleCheckoutCreate('Bearer t', validBody(), baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 409, reason: 'checkout_in_progress' })
    expect(deps.calls.postCheckout).not.toHaveBeenCalled()
  })

  it('blocked_existing_subscription returns 409 existing_subscription', async () => {
    const deps = stubDeps({
      reserveCheckoutIntent: vi.fn().mockResolvedValue({ intentId: INTENT_ID, outcome: 'blocked_existing_subscription', checkoutUrl: null, checkoutExpiresAt: null } satisfies ReserveOutcome),
    })
    const result = await handleCheckoutCreate('Bearer t', validBody(), baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 409, reason: 'existing_subscription' })
  })

  it('blocked_period_conflict returns 409 period_conflict', async () => {
    const deps = stubDeps({
      reserveCheckoutIntent: vi.fn().mockResolvedValue({ intentId: INTENT_ID, outcome: 'blocked_period_conflict', checkoutUrl: null, checkoutExpiresAt: null } satisfies ReserveOutcome),
    })
    const result = await handleCheckoutCreate('Bearer t', validBody(), baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 409, reason: 'period_conflict' })
  })
})

describe('handleCheckoutCreate — the exact JSON:API request sent to Lemon Squeezy', () => {
  it('sends exactly the expected shape: relationships, checkout_options.embed=false, test_mode, expires_at, minimal custom_data, exactly one enabled_variant', async () => {
    const deps = stubDeps()
    await handleCheckoutCreate('Bearer t', validBody(), baseConfig(), deps)
    const sent = deps.calls.postCheckout.mock.calls[0]![0]
    expect(sent).toEqual({
      data: {
        type: 'checkouts',
        attributes: {
          checkout_data: { email: 'owner@example.test', custom: { household_id: HOUSEHOLD_ID, checkout_intent_id: INTENT_ID } },
          checkout_options: { embed: false },
          expires_at: new Date(Date.parse('2026-07-31T00:00:00.000Z') + 30 * 60 * 1000).toISOString(),
          test_mode: true,
          product_options: { enabled_variants: [Number(MONTHLY_VARIANT_ID)], redirect_url: `${APP_URL}/app/settings?billing=success#plan` },
        },
        relationships: {
          store: { data: { type: 'stores', id: STORE_ID } },
          variant: { data: { type: 'variants', id: MONTHLY_VARIANT_ID } },
        },
      },
    })
  })

  it('resolves the ANNUAL variant when billingPeriod=annual', async () => {
    const deps = stubDeps({
      postCheckout: vi.fn().mockResolvedValue(validProviderResponse({ variant_id: Number(ANNUAL_VARIANT_ID) })),
    })
    await handleCheckoutCreate('Bearer t', validBody({ billingPeriod: 'annual' }), baseConfig(), deps)
    const sent = deps.calls.postCheckout.mock.calls[0]![0]
    expect(sent.data.relationships.variant.data.id).toBe(ANNUAL_VARIANT_ID)
    expect(sent.data.attributes.product_options.enabled_variants).toEqual([Number(ANNUAL_VARIANT_ID)])
  })

  it('the enabled_variants array never contains more than the one resolved variant', async () => {
    const deps = stubDeps()
    await handleCheckoutCreate('Bearer t', validBody(), baseConfig(), deps)
    const sent = deps.calls.postCheckout.mock.calls[0]![0]
    expect(sent.data.attributes.product_options.enabled_variants).toHaveLength(1)
  })

  it('custom_price is never sent', async () => {
    const deps = stubDeps()
    await handleCheckoutCreate('Bearer t', validBody(), baseConfig(), deps)
    const sent = deps.calls.postCheckout.mock.calls[0]![0]
    expect(sent.data.attributes).not.toHaveProperty('custom_price')
  })
})

describe('handleCheckoutCreate — provider response validation', () => {
  it('accepts a fully valid response and finalizes the intent', async () => {
    const deps = stubDeps()
    const result = await handleCheckoutCreate('Bearer t', validBody(), baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 200, url: `https://${CHECKOUT_HOST}/checkout/buy/abc123`, expiresAt: '2026-08-01T00:00:00.000Z', reused: false })
    expect(deps.calls.finalizeCheckoutIntent).toHaveBeenCalledWith(INTENT_ID, 'checkout-abc123', `https://${CHECKOUT_HOST}/checkout/buy/abc123`, '2026-08-01T00:00:00.000Z')
  })

  it.each([
    ['non-2xx status', { status: 400 }],
    ['non-JSON content type', { contentType: 'text/html' }],
    ['wrong type', { json: { data: { type: 'orders', id: 'x', attributes: {} } } }],
    ['mismatched store_id', { store_id: 999999 }],
    ['mismatched variant_id', { variant_id: 999999 }],
    ['mismatched test_mode', { test_mode: false }],
    ['invalid expires_at', { expires_at: 'not-a-timestamp' }],
    ['non-https url', { url: `http://${CHECKOUT_HOST}/checkout/buy/abc123` }],
    ['wrong host', { url: 'https://evil.example.test/checkout/buy/abc123' }],
    ['url with embedded credentials', { url: `https://user:pass@${CHECKOUT_HOST}/checkout/buy/abc123` }],
  ])('rejects an invalid provider response (%s), fails the intent, never finalizes', async (_label, override) => {
    const overrideResp: Partial<ProviderResponse> =
      'status' in override || 'contentType' in override || 'json' in override
        ? (override as Partial<ProviderResponse>)
        : { json: { data: { type: 'checkouts', id: 'checkout-abc123', attributes: { store_id: Number(STORE_ID), variant_id: Number(MONTHLY_VARIANT_ID), test_mode: true, expires_at: '2026-08-01T00:00:00.000Z', url: `https://${CHECKOUT_HOST}/checkout/buy/abc123`, ...override } } } }
    const resp = { ...validProviderResponse(), ...overrideResp }
    const deps = stubDeps({ postCheckout: vi.fn().mockResolvedValue(resp) })
    const result = await handleCheckoutCreate('Bearer t', validBody(), baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 500, reason: 'provider_error' })
    expect(deps.calls.finalizeCheckoutIntent).not.toHaveBeenCalled()
    expect(deps.calls.failCheckoutIntent).toHaveBeenCalledWith(INTENT_ID, 'provider_response_invalid')
  })

  it('never returns raw request/response fields — only url/expiresAt/reused on success', async () => {
    const deps = stubDeps()
    const result = await handleCheckoutCreate('Bearer t', validBody(), baseConfig(), deps)
    expect(Object.keys(result).sort()).toEqual(['expiresAt', 'httpStatus', 'reused', 'url'])
  })
})

describe('handleCheckoutCreate — transport failure, no retry', () => {
  it('a thrown network/timeout error from postCheckout fails the intent and is called exactly once (no automatic retry)', async () => {
    const deps = stubDeps({ postCheckout: vi.fn().mockRejectedValue(new Error('network down')) })
    const result = await handleCheckoutCreate('Bearer t', validBody(), baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 500, reason: 'provider_error' })
    expect(deps.calls.postCheckout).toHaveBeenCalledTimes(1)
    expect(deps.calls.failCheckoutIntent).toHaveBeenCalledWith(INTENT_ID, 'provider_unreachable')
  })
})

describe('handleCheckoutCreate — DB finalize failure never returns a url', () => {
  it('a successful provider response whose finalize_checkout_intent then fails returns 500 with no url, and the provider is never retried', async () => {
    const deps = stubDeps({ finalizeCheckoutIntent: vi.fn().mockRejectedValue(new Error('db exploded')) })
    const result = await handleCheckoutCreate('Bearer t', validBody(), baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 500, reason: 'finalize_failed' })
    expect(deps.calls.postCheckout).toHaveBeenCalledTimes(1)
    expect(deps.calls.failCheckoutIntent).not.toHaveBeenCalled() // the lease is left to expire naturally, per the gate
  })
})

describe('handleCheckoutCreate — the Lemon Squeezy API key never appears in any result', () => {
  it('no CheckoutResult ever contains the api key, on any path', async () => {
    const paths = [
      stubDeps(),
      stubDeps({ postCheckout: vi.fn().mockRejectedValue(new Error('boom')) }),
      stubDeps({ finalizeCheckoutIntent: vi.fn().mockRejectedValue(new Error('boom')) }),
    ]
    for (const deps of paths) {
      const result = await handleCheckoutCreate('Bearer t', validBody(), baseConfig(), deps)
      expect(JSON.stringify(result)).not.toContain('ls-api-key-synthetic-test')
    }
  })
})
