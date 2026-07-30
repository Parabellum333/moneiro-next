import { describe, expect, it } from 'vitest'
import { ENTITLEMENT_FEATURES, parseEntitlementLimitError } from './entitlementError'

function pgError(details: unknown, overrides: Partial<{ code: unknown; message: unknown }> = {}) {
  return {
    code: 'MN001',
    message: 'entitlement_limit_exceeded',
    details: typeof details === 'string' ? details : JSON.stringify(details),
    hint: null,
    ...overrides,
  }
}

describe('parseEntitlementLimitError', () => {
  it.each(ENTITLEMENT_FEATURES)('recognizes a valid active_count payload for feature=%s', (feature) => {
    const error = pgError({
      feature,
      plan: 'free',
      limit_type: 'active_count',
      limit: 3,
      current: 3,
      period: null,
    })
    expect(parseEntitlementLimitError(error)).toEqual({
      feature,
      plan: 'free',
      limitType: 'active_count',
      limit: 3,
      current: 3,
      period: null,
    })
  })

  it.each(ENTITLEMENT_FEATURES)('recognizes a valid monthly_quota payload for feature=%s', (feature) => {
    const error = pgError({
      feature,
      plan: 'free',
      limit_type: 'monthly_quota',
      limit: 5,
      current: 5,
      period: '2026-07',
    })
    expect(parseEntitlementLimitError(error)).toEqual({
      feature,
      plan: 'free',
      limitType: 'monthly_quota',
      limit: 5,
      current: 5,
      period: '2026-07',
    })
  })

  it('returns null for a malformed details payload (not JSON)', () => {
    expect(parseEntitlementLimitError(pgError('not json {{'))).toBeNull()
  })

  it('returns null when details is missing entirely', () => {
    expect(parseEntitlementLimitError({ code: 'MN001', message: 'entitlement_limit_exceeded' })).toBeNull()
  })

  it('returns null when details is an empty string', () => {
    expect(parseEntitlementLimitError({ code: 'MN001', message: 'entitlement_limit_exceeded', details: '' })).toBeNull()
  })

  it('returns null when details is valid JSON but not an object (array)', () => {
    expect(parseEntitlementLimitError(pgError(['not', 'an', 'object']))).toBeNull()
  })

  it('returns null when feature is not one of the known 6', () => {
    expect(
      parseEntitlementLimitError(
        pgError({ feature: 'not_a_real_feature', plan: 'free', limit_type: 'active_count', limit: 1, current: 1, period: null }),
      ),
    ).toBeNull()
  })

  it('returns null when limit_type is invalid', () => {
    expect(
      parseEntitlementLimitError(
        pgError({ feature: 'accounts', plan: 'free', limit_type: 'not_a_type', limit: 1, current: 1, period: null }),
      ),
    ).toBeNull()
  })

  it('returns null when limit is not a finite number', () => {
    expect(
      parseEntitlementLimitError(
        pgError({ feature: 'accounts', plan: 'free', limit_type: 'active_count', limit: 'three', current: 1, period: null }),
      ),
    ).toBeNull()
    expect(
      parseEntitlementLimitError(
        pgError({ feature: 'accounts', plan: 'free', limit_type: 'active_count', limit: Number.NaN, current: 1, period: null }),
      ),
    ).toBeNull()
  })

  it('returns null when current is not a finite number', () => {
    expect(
      parseEntitlementLimitError(
        pgError({ feature: 'accounts', plan: 'free', limit_type: 'active_count', limit: 1, current: null, period: null }),
      ),
    ).toBeNull()
  })

  it('returns null when plan is missing or empty', () => {
    expect(
      parseEntitlementLimitError(
        pgError({ feature: 'accounts', plan: '', limit_type: 'active_count', limit: 1, current: 1, period: null }),
      ),
    ).toBeNull()
  })

  it('normalizes a missing/empty period to null', () => {
    const parsed = parseEntitlementLimitError(
      pgError({ feature: 'accounts', plan: 'free', limit_type: 'active_count', limit: 1, current: 1, period: '' }),
    )
    expect(parsed?.period).toBeNull()
  })

  it('never confuses another Postgres/PostgREST error for the entitlement limit', () => {
    expect(parseEntitlementLimitError({ code: '23505', message: 'duplicate key value violates unique constraint' })).toBeNull()
    expect(parseEntitlementLimitError({ code: '42501', message: 'permission denied for table accounts' })).toBeNull()
    expect(parseEntitlementLimitError({ code: 'PGRST116', message: 'The result contains 0 rows' })).toBeNull()
  })

  it('never matches on message alone or code alone', () => {
    expect(parseEntitlementLimitError({ code: 'MN001', message: 'some other message' })).toBeNull()
    expect(parseEntitlementLimitError({ code: 'OTHER', message: 'entitlement_limit_exceeded' })).toBeNull()
  })

  it('returns null for non-entitlement errors: plain Error, network failure, null, undefined', () => {
    expect(parseEntitlementLimitError(new Error('Failed to fetch'))).toBeNull()
    expect(parseEntitlementLimitError(null)).toBeNull()
    expect(parseEntitlementLimitError(undefined)).toBeNull()
    expect(parseEntitlementLimitError('a string')).toBeNull()
    expect(parseEntitlementLimitError(42)).toBeNull()
  })

  it('never surfaces the raw details string on a successful parse (only individually-typed fields)', () => {
    const rawDetails = JSON.stringify({ feature: 'accounts', plan: 'free', limit_type: 'active_count', limit: 3, current: 3, period: null })
    const parsed = parseEntitlementLimitError({ code: 'MN001', message: 'entitlement_limit_exceeded', details: rawDetails })
    expect(parsed).not.toBeNull()
    expect(JSON.stringify(parsed)).not.toContain('"details"')
    expect(Object.keys(parsed as object).sort()).toEqual(['current', 'feature', 'limit', 'limitType', 'period', 'plan'].sort())
  })
})
