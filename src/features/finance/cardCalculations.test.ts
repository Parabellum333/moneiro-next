import { describe, expect, it } from 'vitest'
import { cardUtilization, estimateMinPayment } from './cardCalculations'

describe('cardUtilization', () => {
  it('computes used, available and utilization percent', () => {
    const u = cardUtilization({ owed: '1500', limit: '5000' })
    expect(u.used).toBe('1500.0000')
    expect(u.available).toBe('3500.0000')
    expect(u.percent).toBe(30)
    expect(u.overLimit).toBe(false)
  })

  it('flags an over-limit balance with negative available credit', () => {
    const u = cardUtilization({ owed: '6000', limit: '5000' })
    expect(u.available).toBe('-1000.0000')
    expect(u.percent).toBe(120)
    expect(u.overLimit).toBe(true)
  })

  it('returns no percent when the limit is unknown', () => {
    const u = cardUtilization({ owed: '500', limit: null })
    expect(u.percent).toBeNull()
    expect(u.overLimit).toBe(false)
  })
})

describe('estimateMinPayment', () => {
  it('uses the fixed amount for the fixed mode', () => {
    expect(
      estimateMinPayment({ owed: '1000', mode: 'fixed', fixed: '150', percent: null, floor: null }),
    ).toBe('150.0000')
  })

  it('applies a percentage of the balance', () => {
    expect(
      estimateMinPayment({ owed: '1000', mode: 'percent', fixed: null, percent: '2.5', floor: null }),
    ).toBe('25.0000')
  })

  it('takes the max of percent and floor', () => {
    expect(
      estimateMinPayment({
        owed: '1000',
        mode: 'percent_or_floor',
        fixed: null,
        percent: '2',
        floor: '100',
      }),
    ).toBe('100.0000') // max(20, 100)
    expect(
      estimateMinPayment({
        owed: '10000',
        mode: 'percent_or_floor',
        fixed: null,
        percent: '2',
        floor: '100',
      }),
    ).toBe('200.0000') // max(200, 100)
  })

  it('never requires more than the balance', () => {
    expect(
      estimateMinPayment({ owed: '50', mode: 'fixed', fixed: '150', percent: null, floor: null }),
    ).toBe('50.0000')
  })

  it('is zero when nothing is owed', () => {
    expect(
      estimateMinPayment({ owed: '0', mode: 'percent', fixed: null, percent: '5', floor: null }),
    ).toBe('0.0000')
  })
})
