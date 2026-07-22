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
})
