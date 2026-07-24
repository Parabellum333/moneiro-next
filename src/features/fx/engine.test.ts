import { describe, expect, it } from 'vitest'
import { addDays, daysBetween, isFutureDate, isValidIsoDate } from './dates'
import { chooseReferenceSource, ecbCovers, nbmCovers, providerFilterFor } from './sources'
import { buildConversion, compareReferenceToBank, identityConversion } from './engine'
import type { ResolvedRate } from './engine'

describe('fx dates', () => {
  it('validates ISO dates', () => {
    expect(isValidIsoDate('2026-07-24')).toBe(true)
    expect(isValidIsoDate('2026-02-29')).toBe(false) // not a leap year
    expect(isValidIsoDate('2026-13-01')).toBe(false)
    expect(isValidIsoDate('2026-7-4')).toBe(false)
  })
  it('does day math without a Date object', () => {
    expect(daysBetween('2026-07-24', '2026-07-20')).toBe(4)
    expect(addDays('2026-07-24', -3)).toBe('2026-07-21')
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01')
    expect(isFutureDate('2026-07-25', '2026-07-24')).toBe(true)
    expect(isFutureDate('2026-07-24', '2026-07-24')).toBe(false)
  })
})

describe('fx source selection', () => {
  it('prefers NBM for MD residency when the pair involves MDL', () => {
    expect(chooseReferenceSource('MDL', 'EUR', 'MD').source).toBe('NBM')
    expect(nbmCovers('EUR', 'MDL')).toBe(true)
  })
  it('uses ECB where covered, blend otherwise', () => {
    expect(chooseReferenceSource('EUR', 'USD', 'OTHER').source).toBe('ECB')
    expect(ecbCovers('EUR', 'USD')).toBe(true)
    expect(chooseReferenceSource('EUR', 'MDL', 'OTHER').source).toBe('FRANKFURTER_BLEND')
    // MD residency but no MDL in the pair → falls back to ECB coverage.
    expect(chooseReferenceSource('EUR', 'USD', 'MD').source).toBe('ECB')
  })
  it('maps sources to the right Frankfurter provider filter', () => {
    expect(providerFilterFor('ECB')).toBe('ECB')
    expect(providerFilterFor('NBM')).toBe('NBM')
    expect(providerFilterFor('FRANKFURTER_BLEND')).toBeNull()
  })
})

const ecbRate = (over: Partial<ResolvedRate> = {}): ResolvedRate => ({
  rate: '1.1392',
  origin: 'ECB',
  provider: 'frankfurter:ECB',
  effectiveDate: '2026-07-24',
  rateKind: 'official_reference',
  fxRateId: 'fx-1',
  ...over,
})

describe('fx engine — conversion + provenance', () => {
  it('short-circuits identical currencies to rate 1 / IDENTITY', () => {
    const c = identityConversion('50', 'USD', '2026-07-24')
    expect(c.rate).toBe('1')
    expect(c.converted).toBe('50')
    expect(c.origin).toBe('IDENTITY')
    expect(c.isReference).toBe(false)
  })

  it('builds a reference conversion with inverse and full provenance', () => {
    const c = buildConversion('100', 'eur', 'usd', '2026-07-24', ecbRate())
    expect(c.base).toBe('EUR')
    expect(c.quote).toBe('USD')
    expect(c.converted).toBe('113.92')
    expect(c.inverseRate).toBe('0.8778089888')
    expect(c.isReference).toBe(true)
    expect(c.staleDays).toBe(0)
    expect(c.warnings).toEqual([])
    expect(c.provenance).toMatchObject({ origin: 'ECB', fxRateId: 'fx-1', effectiveDate: '2026-07-24', rateKind: 'official_reference' })
  })

  it('reports the real effective date and stale days for a weekend/holiday backfill', () => {
    const c = buildConversion('100', 'EUR', 'USD', '2026-07-27', ecbRate({ effectiveDate: '2026-07-24' }))
    expect(c.effectiveDate).toBe('2026-07-24')
    expect(c.staleDays).toBe(3)
    expect(c.warnings).not.toContain('stale_rate') // a weekend gap is not stale
  })

  it('flags a rate older than the stale threshold', () => {
    const c = buildConversion('100', 'EUR', 'USD', '2026-07-30', ecbRate({ effectiveDate: '2026-07-24' }))
    expect(c.staleDays).toBe(6)
    expect(c.warnings).toContain('stale_rate')
  })

  it('carries resolution warnings (e.g. previous_rate_used)', () => {
    const c = buildConversion('100', 'EUR', 'USD', '2026-07-24', ecbRate({ warnings: ['previous_rate_used'] }))
    expect(c.warnings).toContain('previous_rate_used')
  })

  it('treats BANK_ACTUAL and LEGACY_UNKNOWN as non-reference (never "stale")', () => {
    const bank = buildConversion('100', 'EUR', 'USD', '2026-07-30', {
      rate: '1.15',
      origin: 'BANK_ACTUAL',
      effectiveDate: '2026-07-01',
    })
    expect(bank.isReference).toBe(false)
    expect(bank.warnings).not.toContain('stale_rate')

    const legacy = buildConversion('100', 'EUR', 'USD', '2020-01-01', { rate: '1.1', origin: 'LEGACY_UNKNOWN', effectiveDate: '2020-01-01' })
    expect(legacy.origin).toBe('LEGACY_UNKNOWN')
    expect(legacy.isReference).toBe(false)
  })

  it('compares a reference rate with a BANK_ACTUAL rate without judging either', () => {
    expect(compareReferenceToBank('1.00', '1.05').differs).toBe(true)
    expect(compareReferenceToBank('1.00', '1.002').differs).toBe(false)
    expect(compareReferenceToBank('1.00', '0.95').differencePercent).toBe('-5')
  })
})
