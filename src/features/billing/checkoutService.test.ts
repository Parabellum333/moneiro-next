import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FunctionsHttpError } from '@supabase/supabase-js'
import { createCheckout, getPortalLink } from './checkoutService'

/**
 * Etapa 6B.3a — unit tests for the frontend checkout-create/portal-link
 * client. `getSupabaseClient().functions.invoke` is the only I/O boundary —
 * mocked here so these never reach a real network or Supabase project.
 */

const mockInvoke = vi.fn()
vi.mock('@/lib/supabase/client', () => ({
  getSupabaseClient: () => ({ functions: { invoke: mockInvoke } }),
}))

/** A minimal fake matching only what readErrorReason() actually calls — `.context.json()` — never a real Response. */
function httpError(body: unknown): FunctionsHttpError {
  return new FunctionsHttpError({ json: async () => body })
}

function malformedHttpError(): FunctionsHttpError {
  return new FunctionsHttpError({ json: async () => { throw new Error('not json') } })
}

beforeEach(() => {
  mockInvoke.mockReset()
})

describe('createCheckout', () => {
  it('sends exactly householdId/billingPeriod to checkout-create, nothing else', async () => {
    mockInvoke.mockResolvedValue({ data: { url: 'https://pay.moneiro.app/checkout/buy/abc', expiresAt: '2026-08-01T00:00:00Z', reused: false }, error: null })
    const result = await createCheckout('hh-1', 'monthly')
    expect(mockInvoke).toHaveBeenCalledWith('checkout-create', { body: { householdId: 'hh-1', billingPeriod: 'monthly' } })
    expect(mockInvoke).toHaveBeenCalledTimes(1)
    expect(result).toEqual({ status: 'ok', url: 'https://pay.moneiro.app/checkout/buy/abc', expiresAt: '2026-08-01T00:00:00Z', reused: false })
  })

  it.each(['not_owner', 'existing_subscription', 'checkout_in_progress', 'period_conflict', 'unauthorized'] as const)(
    'maps a "%s" error body to the matching reason',
    async (reason) => {
      mockInvoke.mockResolvedValue({ data: null, error: httpError({ error: reason }) })
      const result = await createCheckout('hh-1', 'monthly')
      expect(result).toEqual({ status: 'error', reason })
    },
  )

  it('falls back to "generic" for an error reason the handler never sends', async () => {
    mockInvoke.mockResolvedValue({ data: null, error: httpError({ error: 'internal_error' }) })
    const result = await createCheckout('hh-1', 'monthly')
    expect(result).toEqual({ status: 'error', reason: 'generic' })
  })

  it('falls back to "generic" for a non-JSON error body', async () => {
    mockInvoke.mockResolvedValue({ data: null, error: malformedHttpError() })
    const result = await createCheckout('hh-1', 'monthly')
    expect(result).toEqual({ status: 'error', reason: 'generic' })
  })

  it('falls back to "generic" for a network/relay failure (not a FunctionsHttpError at all)', async () => {
    mockInvoke.mockResolvedValue({ data: null, error: new Error('network down') })
    const result = await createCheckout('hh-1', 'monthly')
    expect(result).toEqual({ status: 'error', reason: 'generic' })
  })

  it('resolves the annual variant request the same way', async () => {
    mockInvoke.mockResolvedValue({ data: { url: 'https://pay.moneiro.app/checkout/buy/xyz', expiresAt: '2026-08-01T00:00:00Z', reused: true }, error: null })
    await createCheckout('hh-1', 'annual')
    expect(mockInvoke).toHaveBeenCalledWith('checkout-create', { body: { householdId: 'hh-1', billingPeriod: 'annual' } })
  })
})

describe('getPortalLink', () => {
  it('sends exactly householdId to portal-link, nothing else', async () => {
    mockInvoke.mockResolvedValue({ data: { url: 'https://pay.moneiro.app/billing/portal/xyz' }, error: null })
    const result = await getPortalLink('hh-1')
    expect(mockInvoke).toHaveBeenCalledWith('portal-link', { body: { householdId: 'hh-1' } })
    expect(mockInvoke).toHaveBeenCalledTimes(1)
    expect(result).toEqual({ status: 'ok', url: 'https://pay.moneiro.app/billing/portal/xyz' })
  })

  it.each(['not_owner', 'no_subscription', 'unauthorized'] as const)('maps a "%s" error body to the matching reason', async (reason) => {
    mockInvoke.mockResolvedValue({ data: null, error: httpError({ error: reason }) })
    const result = await getPortalLink('hh-1')
    expect(result).toEqual({ status: 'error', reason })
  })

  it('falls back to "generic" for an error reason the handler never sends', async () => {
    mockInvoke.mockResolvedValue({ data: null, error: httpError({ error: 'internal_error' }) })
    const result = await getPortalLink('hh-1')
    expect(result).toEqual({ status: 'error', reason: 'generic' })
  })

  it('falls back to "generic" for a non-JSON error body', async () => {
    mockInvoke.mockResolvedValue({ data: null, error: malformedHttpError() })
    const result = await getPortalLink('hh-1')
    expect(result).toEqual({ status: 'error', reason: 'generic' })
  })
})
