import { describe, expect, it } from 'vitest'
import { backfillDates, buildProviderUrl, parseFrankfurterRate } from './provider'

const config = { baseUrl: 'https://api.frankfurter.dev/v1' }

describe('fx provider — URL building (no PII)', () => {
  it('adds the providers filter for ECB/NBM and none for blend', () => {
    expect(buildProviderUrl('EUR', 'USD', '2026-07-24', 'ECB', config)).toBe(
      'https://api.frankfurter.dev/v1/2026-07-24?base=EUR&symbols=USD&providers=ECB',
    )
    expect(buildProviderUrl('MDL', 'EUR', '2026-07-24', 'NBM', config)).toContain('providers=NBM')
    expect(buildProviderUrl('EUR', 'USD', '2026-07-24', 'FRANKFURTER_BLEND', config)).not.toContain('providers')
  })

  it('carries only the pair and date — never user/household/amount/merchant', () => {
    const url = buildProviderUrl('EUR', 'USD', '2026-07-24', 'ECB', config)
    for (const forbidden of ['user', 'household', 'amount', 'merchant', 'transaction', 'receipt', 'sub']) {
      expect(url.toLowerCase()).not.toContain(forbidden)
    }
  })
})

describe('fx provider — lossless rate parsing', () => {
  it('extracts the exact lexical rate and effective date', () => {
    const body = '{"amount":1.0,"base":"EUR","date":"2026-07-23","rates":{"USD":1.1392}}'
    expect(parseFrankfurterRate(body, 'USD')).toEqual({ rate: '1.1392', effectiveDate: '2026-07-23' })
  })
  it('preserves long decimals exactly (no Number rounding)', () => {
    const body = '{"base":"EUR","date":"2026-07-23","rates":{"JPY":163.123456789}}'
    expect(parseFrankfurterRate(body, 'JPY')?.rate).toBe('163.123456789')
  })
  it('returns null when the pair is absent', () => {
    expect(parseFrankfurterRate('{"date":"2026-07-23","rates":{"USD":1.1}}', 'MDL')).toBeNull()
  })
})

describe('fx provider — backfill window', () => {
  it('lists the date and up to 7 earlier days', () => {
    const days = backfillDates('2026-07-24', 7)
    expect(days[0]).toBe('2026-07-24')
    expect(days).toHaveLength(8)
    expect(days.at(-1)).toBe('2026-07-17')
  })
})
