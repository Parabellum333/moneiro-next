import { describe, expect, it } from 'vitest'
import { daysBetween, estimateInterest } from './interestEstimate'

describe('estimateInterest', () => {
  it('is zero for a 0% APR', () => {
    expect(estimateInterest({ principal: '10000', apr: '0', days: 30, basis: 'actual_365' }).interest).toBe(
      '0.0000',
    )
  })

  it('computes actual/365 interest exactly', () => {
    // 10000 × 12% × 30/365 = 98.6301...
    expect(estimateInterest({ principal: '10000', apr: '12', days: 30, basis: 'actual_365' }).interest).toBe(
      '98.6301',
    )
  })

  it('computes actual/360 interest exactly', () => {
    // 10000 × 12% × 30/360 = 100.0000
    expect(estimateInterest({ principal: '10000', apr: '12', days: 30, basis: 'actual_360' }).interest).toBe(
      '100.0000',
    )
  })

  it('is zero across zero days', () => {
    expect(estimateInterest({ principal: '10000', apr: '12', days: 0, basis: 'actual_365' }).interest).toBe(
      '0.0000',
    )
  })

  it('always states it is an estimate and not advice', () => {
    const r = estimateInterest({ principal: '5000', apr: '9', days: 31, basis: 'actual_365' })
    expect(r.assumptions).toContain('planning.debtPay.assumptionEstimate')
    expect(r.assumptions).toContain('finance.calc.assumptionNotAdvice')
  })
})

describe('daysBetween', () => {
  it('counts whole days across a month', () => {
    expect(daysBetween('2026-07-01', '2026-07-31')).toBe(30)
    expect(daysBetween('2026-01-31', '2026-03-01')).toBe(29) // Jan31->Feb28->Mar1 (2026 not leap)
  })

  it('is zero for the same day and negative going backward', () => {
    expect(daysBetween('2026-07-10', '2026-07-10')).toBe(0)
    expect(daysBetween('2026-07-10', '2026-07-05')).toBe(-5)
  })
})
