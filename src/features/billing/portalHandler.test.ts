import { describe, expect, it, vi } from 'vitest'
import { handlePortalLink } from './portalHandler'
import type { HouseholdRole, PortalConfig, PortalHandlerDeps, ProviderResponse } from './portalHandler'

/**
 * Etapa 6B.2 — unit tests for the pure portal-link request handler. Every
 * id/key/url here is synthetic; `deps.getSubscription` is a plain vi.fn() —
 * the entrypoint's own implementation is the only place a real `fetch()`
 * ever happens.
 */

const HOUSEHOLD_ID = '11111111-2222-3333-4444-555555555555'
const OTHER_HOUSEHOLD_ID = '99999999-8888-7777-6666-555555555555'
const USER_ID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
const LS_SUBSCRIPTION_ID = 'ls-sub-42'
const STORE_ID = '5000'
const CHECKOUT_HOST = 'moneiro-test.lemonsqueezy.com'
const PORTAL_URL = `https://${CHECKOUT_HOST}/billing/portal/xyz`

function baseConfig(overrides: Partial<PortalConfig> = {}): PortalConfig {
  return {
    apiKey: 'ls-api-key-synthetic-test',
    apiBase: 'https://fake-lemonsqueezy.test/v1',
    storeId: STORE_ID,
    expectTestMode: true,
    checkoutHost: CHECKOUT_HOST,
    ...overrides,
  }
}

function validProviderResponse(attrOverrides: Record<string, unknown> = {}): ProviderResponse {
  return {
    status: 200,
    contentType: 'application/vnd.api+json',
    json: {
      data: {
        type: 'subscriptions',
        id: LS_SUBSCRIPTION_ID,
        attributes: {
          customer_id: 777,
          store_id: Number(STORE_ID),
          test_mode: true,
          urls: { customer_portal: PORTAL_URL },
          ...attrOverrides,
        },
      },
    },
  }
}

function stubDeps(overrides: Partial<PortalHandlerDeps> = {}): PortalHandlerDeps & { calls: Record<string, ReturnType<typeof vi.fn>> } {
  const defaults = {
    getUser: vi.fn().mockResolvedValue({ id: USER_ID, email: 'owner@example.test' }),
    getHouseholdRole: vi.fn().mockResolvedValue('owner' satisfies HouseholdRole),
    getSubscriptionId: vi.fn().mockResolvedValue(LS_SUBSCRIPTION_ID),
    getSubscription: vi.fn().mockResolvedValue(validProviderResponse()),
  }
  // calls must reflect the FINAL (possibly overridden) functions.
  const deps = { ...defaults, ...overrides }
  return { ...deps, calls: deps } as never
}

function validBody(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({ householdId: HOUSEHOLD_ID, ...overrides })
}

describe('handlePortalLink — auth', () => {
  it('rejects a missing Authorization header', async () => {
    const deps = stubDeps()
    const result = await handlePortalLink(null, validBody(), baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 401, reason: 'missing_token' })
    expect(deps.calls.getUser).not.toHaveBeenCalled()
  })

  it('rejects a token Supabase Auth does not recognize', async () => {
    const deps = stubDeps({ getUser: vi.fn().mockResolvedValue(null) })
    const result = await handlePortalLink('Bearer bad', validBody(), baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 401, reason: 'invalid_token' })
  })
})

describe('handlePortalLink — body validation', () => {
  it('rejects invalid JSON', async () => {
    const deps = stubDeps()
    const result = await handlePortalLink('Bearer t', '{not json', baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 400, reason: 'invalid_json' })
  })

  it('rejects a missing householdId', async () => {
    const deps = stubDeps()
    const result = await handlePortalLink('Bearer t', JSON.stringify({}), baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 400, reason: 'invalid_body' })
  })

  it('rejects a householdId that is not a valid UUID', async () => {
    const deps = stubDeps()
    const result = await handlePortalLink('Bearer t', validBody({ householdId: 'not-a-uuid' }), baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 400, reason: 'invalid_body' })
  })

  it('a client-supplied subscriptionId/customerId/url in the body has zero effect — the subscription id always comes from the database', async () => {
    const deps = stubDeps()
    const body = validBody({ subscriptionId: 'evil-sub', customerId: 'evil-cust', url: 'https://evil.example.test' })
    await handlePortalLink('Bearer t', body, baseConfig(), deps)
    expect(deps.calls.getSubscriptionId).toHaveBeenCalledWith(HOUSEHOLD_ID)
    expect(deps.calls.getSubscription).toHaveBeenCalledWith(LS_SUBSCRIPTION_ID) // never 'evil-sub'
  })
})

describe('handlePortalLink — owner-only', () => {
  it.each(['admin', 'member', 'viewer'] as const)('rejects a caller with role=%s', async (role) => {
    const deps = stubDeps({ getHouseholdRole: vi.fn().mockResolvedValue(role) })
    const result = await handlePortalLink('Bearer t', validBody(), baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 403, reason: 'not_owner' })
    expect(deps.calls.getSubscriptionId).not.toHaveBeenCalled()
  })

  it('rejects a caller who is not a member of the household at all (identical to a non-owner response)', async () => {
    const deps = stubDeps({ getHouseholdRole: vi.fn().mockResolvedValue(null) })
    const result = await handlePortalLink('Bearer t', validBody({ householdId: OTHER_HOUSEHOLD_ID }), baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 403, reason: 'not_owner' })
  })

  it('a genuine owner proceeds to a database lookup for exactly their own household', async () => {
    const deps = stubDeps()
    await handlePortalLink('Bearer t', validBody(), baseConfig(), deps)
    expect(deps.calls.getSubscriptionId).toHaveBeenCalledWith(HOUSEHOLD_ID)
  })
})

describe('handlePortalLink — no subscription', () => {
  it('returns a safe 404 business error when the household has no subscription on record, never calling Lemon Squeezy', async () => {
    const deps = stubDeps({ getSubscriptionId: vi.fn().mockResolvedValue(null) })
    const result = await handlePortalLink('Bearer t', validBody(), baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 404, reason: 'no_subscription' })
    expect(deps.calls.getSubscription).not.toHaveBeenCalled()
  })
})

describe('handlePortalLink — config validation (fail closed)', () => {
  it.each([
    ['missing apiKey', { apiKey: undefined }],
    ['missing storeId', { storeId: undefined }],
    ['undefined expectTestMode', { expectTestMode: undefined }],
    ['missing checkoutHost', { checkoutHost: undefined }],
  ])('fails closed with 500 config_invalid when %s', async (_label, override) => {
    const deps = stubDeps()
    const result = await handlePortalLink('Bearer t', validBody(), baseConfig(override), deps)
    expect(result).toEqual({ httpStatus: 500, reason: 'config_invalid' })
    expect(deps.calls.getUser).not.toHaveBeenCalled()
  })
})

describe('handlePortalLink — happy path', () => {
  it('returns exactly the url on a fully valid response — no other field', async () => {
    const deps = stubDeps()
    const result = await handlePortalLink('Bearer t', validBody(), baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 200, url: PORTAL_URL })
    expect(deps.calls.getSubscription).toHaveBeenCalledTimes(1) // no retry needed on success
  })
})

describe('handlePortalLink — provider response validation (each triggers 500 provider_error)', () => {
  it.each([
    ['wrong subscription id', { id: 'ls-sub-DIFFERENT' }],
    ['mismatched store_id', { store_id: 999999 }],
    ['mismatched test_mode', { test_mode: false }],
    ['missing customer_id', { customer_id: undefined }],
    ['null customer_portal', { urls: { customer_portal: null } }],
    ['missing urls object entirely', { urls: undefined }],
    ['non-https portal url', { urls: { customer_portal: `http://${CHECKOUT_HOST}/billing/portal/xyz` } }],
    ['wrong portal host', { urls: { customer_portal: 'https://evil.example.test/billing/portal/xyz' } }],
    ['portal url with embedded credentials', { urls: { customer_portal: `https://user:pass@${CHECKOUT_HOST}/billing/portal/xyz` } }],
  ])('rejects (%s) after the one allowed retry', async (_label, attrOverride) => {
    const attrs =
      'id' in attrOverride
        ? undefined
        : { customer_id: 777, store_id: Number(STORE_ID), test_mode: true, urls: { customer_portal: PORTAL_URL }, ...attrOverride }
    const json =
      'id' in attrOverride
        ? { data: { type: 'subscriptions', id: (attrOverride as { id: string }).id, attributes: { customer_id: 777, store_id: Number(STORE_ID), test_mode: true, urls: { customer_portal: PORTAL_URL } } } }
        : { data: { type: 'subscriptions', id: LS_SUBSCRIPTION_ID, attributes: attrs } }
    const resp: ProviderResponse = { status: 200, contentType: 'application/vnd.api+json', json }
    const deps = stubDeps({ getSubscription: vi.fn().mockResolvedValue(resp) })
    const result = await handlePortalLink('Bearer t', validBody(), baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 500, reason: 'provider_error' })
  })

  it('a 4xx (definitive rejection) is never retried', async () => {
    const deps = stubDeps({ getSubscription: vi.fn().mockResolvedValue({ status: 404, contentType: 'application/vnd.api+json', json: {} }) })
    const result = await handlePortalLink('Bearer t', validBody(), baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 500, reason: 'provider_error' })
    expect(deps.calls.getSubscription).toHaveBeenCalledTimes(1)
  })
})

describe('handlePortalLink — transient failure gets exactly one retry, never more', () => {
  it('a 5xx is retried once; a second failure gives up with provider_error', async () => {
    const getSubscription = vi.fn().mockResolvedValue({ status: 503, contentType: 'application/vnd.api+json', json: {} })
    const deps = stubDeps({ getSubscription })
    const result = await handlePortalLink('Bearer t', validBody(), baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 500, reason: 'provider_error' })
    expect(getSubscription).toHaveBeenCalledTimes(2)
  })

  it('a 5xx followed by a valid response on retry succeeds', async () => {
    const getSubscription = vi
      .fn()
      .mockResolvedValueOnce({ status: 503, contentType: 'application/vnd.api+json', json: {} })
      .mockResolvedValueOnce(validProviderResponse())
    const deps = stubDeps({ getSubscription })
    const result = await handlePortalLink('Bearer t', validBody(), baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 200, url: PORTAL_URL })
    expect(getSubscription).toHaveBeenCalledTimes(2)
  })

  it('a thrown network/timeout error is retried exactly once, then gives up', async () => {
    const getSubscription = vi.fn().mockRejectedValue(new Error('timeout'))
    const deps = stubDeps({ getSubscription })
    const result = await handlePortalLink('Bearer t', validBody(), baseConfig(), deps)
    expect(result).toEqual({ httpStatus: 500, reason: 'provider_error' })
    expect(getSubscription).toHaveBeenCalledTimes(2)
  })
})

describe('handlePortalLink — the portal url is never logged', () => {
  it('no console.* call happens anywhere during a full successful run', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const deps = stubDeps()
      await handlePortalLink('Bearer t', validBody(), baseConfig(), deps)
      expect(logSpy).not.toHaveBeenCalled()
      expect(errorSpy).not.toHaveBeenCalled()
      expect(warnSpy).not.toHaveBeenCalled()
    } finally {
      logSpy.mockRestore()
      errorSpy.mockRestore()
      warnSpy.mockRestore()
    }
  })
})

describe('handlePortalLink — the Lemon Squeezy API key never appears in any result', () => {
  it('no PortalResult ever contains the api key', async () => {
    const deps = stubDeps()
    const result = await handlePortalLink('Bearer t', validBody(), baseConfig(), deps)
    expect(JSON.stringify(result)).not.toContain('ls-api-key-synthetic-test')
  })
})
