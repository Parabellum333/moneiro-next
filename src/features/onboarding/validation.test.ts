import { describe, expect, it } from 'vitest'
import { profileStepSchema, regionStepSchema } from './validation'

describe('onboarding validation', () => {
  it('allows an empty display name but caps it at 80 characters', () => {
    expect(profileStepSchema.safeParse({ displayName: '' }).success).toBe(true)
    expect(profileStepSchema.safeParse({ displayName: 'Ana' }).success).toBe(true)
    expect(
      profileStepSchema.safeParse({ displayName: 'a'.repeat(81) }).success,
    ).toBe(false)
  })

  // Premium 1.0 Gate 2 — the exact boundary (Gate 1's test only proved 81
  // fails; this proves 80 itself still passes).
  it('accepts a display name at exactly the 80-character boundary', () => {
    expect(profileStepSchema.safeParse({ displayName: 'a'.repeat(80) }).success).toBe(true)
  })

  it('trims surrounding whitespace before applying the max-length check', () => {
    // 80 significant characters plus padding still passes — .trim() runs
    // before .max(80) in the schema's own chain.
    expect(
      profileStepSchema.safeParse({ displayName: `  ${'a'.repeat(80)}  ` }).success,
    ).toBe(true)
  })

  it('requires valid region codes', () => {
    const ok = regionStepSchema.safeParse({
      countryCode: 'RO',
      fiscalResidenceCountryCode: 'RO',
      locale: 'ro-RO',
      baseCurrency: 'RON',
      timezone: 'Europe/Bucharest',
    })
    expect(ok.success).toBe(true)

    // lowercase / wrong-length codes are rejected (DB constraints mirror this).
    expect(
      regionStepSchema.safeParse({
        countryCode: 'ro',
        fiscalResidenceCountryCode: 'RO',
        locale: 'ro-RO',
        baseCurrency: 'RON',
        timezone: 'Europe/Bucharest',
      }).success,
    ).toBe(false)

    expect(
      regionStepSchema.safeParse({
        countryCode: 'RO',
        fiscalResidenceCountryCode: 'RO',
        locale: 'ro-RO',
        baseCurrency: 'RONX',
        timezone: 'Europe/Bucharest',
      }).success,
    ).toBe(false)
  })

  // Premium 1.0 Gate 2 — documents the REAL (existing) boundaries of each
  // region field, without strengthening or relaxing the schema.
  const validRegion = {
    countryCode: 'RO',
    fiscalResidenceCountryCode: 'RO',
    locale: 'ro-RO',
    baseCurrency: 'RON',
    timezone: 'Europe/Bucharest',
  }

  it('rejects a lowercase currency code', () => {
    expect(regionStepSchema.safeParse({ ...validRegion, baseCurrency: 'ron' }).success).toBe(false)
  })

  it('rejects a 2-letter currency code (wrong length, not just case)', () => {
    expect(regionStepSchema.safeParse({ ...validRegion, baseCurrency: 'RO' }).success).toBe(false)
  })

  it('does NOT validate the currency against a real ISO-4217 list — any 3 uppercase letters pass (existing, intentional: format-only check)', () => {
    expect(regionStepSchema.safeParse({ ...validRegion, baseCurrency: 'ZZZ' }).success).toBe(true)
  })

  it('rejects an empty timezone (min 1 character)', () => {
    expect(regionStepSchema.safeParse({ ...validRegion, timezone: '' }).success).toBe(false)
  })

  it('does NOT validate the timezone against the IANA registry — any non-empty string passes; the runtime todayISO() fallback chain (docs/date-time-contract.md) is the actual safety net for a bad stored value, not this schema', () => {
    expect(regionStepSchema.safeParse({ ...validRegion, timezone: 'Not/AZone' }).success).toBe(true)
  })

  it('rejects a locale shorter than 2 characters', () => {
    expect(regionStepSchema.safeParse({ ...validRegion, locale: 'r' }).success).toBe(false)
  })

  it('requires fiscalResidenceCountryCode independently — a valid countryCode does not excuse an invalid fiscal residence', () => {
    expect(regionStepSchema.safeParse({ ...validRegion, fiscalResidenceCountryCode: 'xx' }).success).toBe(false)
  })

  it('rejects a payload missing required region fields entirely', () => {
    expect(regionStepSchema.safeParse({}).success).toBe(false)
  })

  it('silently strips unknown extra fields rather than rejecting the whole payload (default z.object() behavior, not .strict())', () => {
    const result = regionStepSchema.safeParse({ ...validRegion, extraField: 'nope' })
    expect(result.success).toBe(true)
    if (result.success) expect(result.data).not.toHaveProperty('extraField')
  })
})
