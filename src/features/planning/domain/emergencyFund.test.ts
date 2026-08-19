import { describe, expect, it } from 'vitest'
import { computeEmergencyFund } from './emergencyFund'
import type { EmergencyFundInput } from './emergencyFund'

/**
 * Gate 9b-e-d-b: this module no longer receives a list of transactions, so the
 * cases that used to live here — non-essential categories excluded, pending
 * split out, a null `base_amount` counted but never summed — are now proved
 * against real PostgreSQL in
 * `supabase/tests/emergency_fund_essential_spend.test.sql`, where they belong:
 * they are properties of the aggregate, and no mock can settle whether the
 * database really sees every row.
 *
 * What remains here is the formula, and it is tested for exactness.
 */
function base(over: Partial<EmergencyFundInput>): EmergencyFundInput {
  return {
    clearedTotal: '0',
    pendingTotal: '0',
    unconvertedCount: 0,
    monthsOfHistory: 3,
    monthsTarget: 6,
    currentAmount: '0',
    currencyDecimals: 2,
    ...over,
  }
}

describe('computeEmergencyFund', () => {
  it('averages the cleared total over the window months', () => {
    const r = computeEmergencyFund(base({ clearedTotal: '3600', monthsOfHistory: 3, monthsTarget: 6 }))
    expect(r.monthlyEssential).toBe('1200.0000') // 3600 / 3
    expect(r.target).toBe('7200.0000') // 1200 × 6
    expect(r.insufficientHistory).toBe(false)
  })

  it('divides by the window it was actually given, not a constant', () => {
    const three = computeEmergencyFund(base({ clearedTotal: '3600', monthsOfHistory: 3 }))
    const six = computeEmergencyFund(base({ clearedTotal: '3600', monthsOfHistory: 6 }))
    expect(three.monthlyEssential).toBe('1200.0000')
    expect(six.monthlyEssential).toBe('600.0000')
  })

  it('reports the pending total separately and never in the average', () => {
    const r = computeEmergencyFund(base({ clearedTotal: '900', pendingTotal: '1500', monthsOfHistory: 3 }))
    expect(r.monthlyEssential).toBe('300.0000') // only the cleared 900
    expect(r.pendingExcluded).toBe('1500.0000')
  })

  it('passes the unconverted count through without letting it touch a total', () => {
    const r = computeEmergencyFund(base({ clearedTotal: '900', unconvertedCount: 7, monthsOfHistory: 3 }))
    expect(r.monthlyEssential).toBe('300.0000')
    expect(r.unconvertedCount).toBe(7)
  })

  it('flags insufficient history when nothing cleared', () => {
    const r = computeEmergencyFund(base({ clearedTotal: '0', monthsOfHistory: 3 }))
    expect(r.insufficientHistory).toBe(true)
    expect(r.monthlyEssential).toBe('0.0000')
    expect(r.target).toBe('0.0000')
  })

  it('does not flag insufficient history merely because the window is long', () => {
    const r = computeEmergencyFund(base({ clearedTotal: '0.0001', monthsOfHistory: 12 }))
    expect(r.insufficientHistory).toBe(false)
  })

  it('uses a manual monthly value when provided', () => {
    const r = computeEmergencyFund(base({ clearedTotal: '900', manualMonthlyEssential: '2000', monthsTarget: 3 }))
    expect(r.usedManual).toBe(true)
    expect(r.monthlyEssential).toBe('2000.0000')
    expect(r.target).toBe('6000.0000') // 2000 × 3
  })

  it('treats a blank manual value as absent', () => {
    const r = computeEmergencyFund(base({ clearedTotal: '3600', manualMonthlyEssential: '   ' }))
    expect(r.usedManual).toBe(false)
    expect(r.monthlyEssential).toBe('1200.0000')
  })

  it('computes the deficit and months of cover', () => {
    const r = computeEmergencyFund(base({
      manualMonthlyEssential: '1000', monthsTarget: 6, currentAmount: '2500',
    }))
    expect(r.target).toBe('6000.0000')
    expect(r.deficit).toBe('3500.0000') // 6000 − 2500
    expect(r.monthsCovered).toBe('2.5000') // 2500 / 1000
  })

  it('clamps the deficit to zero once the target is met', () => {
    const r = computeEmergencyFund(base({
      manualMonthlyEssential: '1000', monthsTarget: 3, currentAmount: '5000',
    }))
    expect(r.deficit).toBe('0.0000')
  })

  it('reports zero months of cover rather than dividing by zero', () => {
    const r = computeEmergencyFund(base({ clearedTotal: '0', currentAmount: '5000' }))
    expect(r.monthsCovered).toBe('0.0000')
  })

  it('stays exact on a total no double could hold', () => {
    // 12345678901234.5678 / 3 — a value that loses digits the moment it is
    // parsed as a float. The whole pipeline is BigInt, so it does not.
    const r = computeEmergencyFund(base({
      clearedTotal: '12345678901234.5678', monthsOfHistory: 3, monthsTarget: 1, currencyDecimals: 4,
    }))
    expect(r.monthlyEssential).toBe('4115226300411.5226')
    expect(r.target).toBe('4115226300411.5226')
  })

  it('rounds the monthly average to the currency scale, half up', () => {
    // 100 / 3 = 33.333… -> 33.33 at 2 decimals.
    const r = computeEmergencyFund(base({ clearedTotal: '100', monthsOfHistory: 3, currencyDecimals: 2 }))
    expect(r.monthlyEssential).toBe('33.3300')
    // 200 / 3 = 66.666… -> 66.67 at 2 decimals.
    const up = computeEmergencyFund(base({ clearedTotal: '200', monthsOfHistory: 3, currencyDecimals: 2 }))
    expect(up.monthlyEssential).toBe('66.6700')
  })

  it('honours a zero-decimal currency', () => {
    const r = computeEmergencyFund(base({ clearedTotal: '1000', monthsOfHistory: 3, currencyDecimals: 0 }))
    expect(r.monthlyEssential).toBe('333.0000')
  })

  it('never returns a negative unconverted count', () => {
    const r = computeEmergencyFund(base({ unconvertedCount: -5 }))
    expect(r.unconvertedCount).toBe(0)
  })
})
