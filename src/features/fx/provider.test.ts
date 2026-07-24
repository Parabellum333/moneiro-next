import { describe, expect, it } from 'vitest'
import { backfillDates, buildProviderUrl, parseFrankfurterRate } from './provider'

const config = { baseUrl: 'https://api.frankfurter.dev/v2' }

describe('fx provider — v2 URL building (no PII)', () => {
  it('uses the v2 /rate/{base}/{quote} path with a date and the providers filter', () => {
    expect(buildProviderUrl('EUR', 'USD', '2026-07-24', 'ECB', config)).toBe(
      'https://api.frankfurter.dev/v2/rate/EUR/USD?date=2026-07-24&providers=ECB',
    )
    expect(buildProviderUrl('USD', 'MDL', '2026-07-24', 'NBM', config)).toBe(
      'https://api.frankfurter.dev/v2/rate/USD/MDL?date=2026-07-24&providers=NBM',
    )
    // Blend carries no providers filter.
    const blend = buildProviderUrl('EUR', 'USD', '2026-07-24', 'FRANKFURTER_BLEND', config)
    expect(blend).toBe('https://api.frankfurter.dev/v2/rate/EUR/USD?date=2026-07-24')
    expect(blend).not.toContain('providers')
  })

  it('never uses a v1 endpoint (no /symbols, no bare-date path, no /v1)', () => {
    const url = buildProviderUrl('EUR', 'USD', '2026-07-24', 'ECB', config)
    expect(url).not.toContain('/v1')
    expect(url).not.toContain('symbols')
    expect(url).toContain('/v2/rate/')
  })

  it('carries only the pair and date — never user/household/amount/merchant', () => {
    const url = buildProviderUrl('EUR', 'USD', '2026-07-24', 'ECB', config)
    for (const forbidden of ['user', 'household', 'amount', 'merchant', 'transaction', 'receipt', 'sub']) {
      expect(url.toLowerCase()).not.toContain(forbidden)
    }
  })
})

describe('fx provider — v2 lossless rate parsing', () => {
  it('extracts the exact lexical rate and effective date from a v2 body', () => {
    const body = '{"date":"2024-01-15","base":"USD","quote":"MDL","rate":17.7315}'
    expect(parseFrankfurterRate(body, 'MDL')).toEqual({ rate: '17.7315', effectiveDate: '2024-01-15' })
  })
  it('preserves long decimals and integers exactly (no Number rounding)', () => {
    expect(parseFrankfurterRate('{"date":"2026-07-23","base":"USD","quote":"JPY","rate":163.123456789}', 'JPY')?.rate).toBe('163.123456789')
    // IDR is quoted as an integer.
    expect(parseFrankfurterRate('{"date":"2026-07-24","base":"USD","quote":"IDR","rate":17929}', 'IDR')?.rate).toBe('17929')
  })
  it('reports the provider effective date for a weekend backfill (Sat → Fri)', () => {
    const body = '{"date":"2024-01-12","base":"USD","quote":"MDL","rate":17.755}'
    expect(parseFrankfurterRate(body, 'MDL')?.effectiveDate).toBe('2024-01-12')
  })
  it('returns null for a v2 error body (404 not found / 422 invalid currency)', () => {
    expect(parseFrankfurterRate('{"status":404,"message":"not found"}', 'MDL')).toBeNull()
    expect(parseFrankfurterRate('{"status":422,"message":"invalid currency: XXX"}', 'XXX')).toBeNull()
  })
  it('returns null on a pair/quote mismatch or a non-positive rate', () => {
    expect(parseFrankfurterRate('{"date":"2026-07-24","base":"USD","quote":"ILS","rate":3.05}', 'MDL')).toBeNull()
    expect(parseFrankfurterRate('{"date":"2026-07-24","base":"USD","quote":"MDL","rate":0}', 'MDL')).toBeNull()
    expect(parseFrankfurterRate('{"date":"2026-07-24","base":"USD","quote":"MDL","rate":-1.2}', 'MDL')).toBeNull()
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
