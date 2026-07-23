import { describe, expect, it } from 'vitest'
import {
  addMonthsISO,
  estimateExtraPaymentEffect,
  estimateInstallment,
  estimateMaturityDate,
} from './loanCalculations'

describe('estimateInstallment', () => {
  it('splits a 0% loan exactly and charges no interest', () => {
    const r = estimateInstallment({ principal: '1200', apr: '0', termMonths: 12 })
    expect(r.reason).toBe('ok')
    expect(r.payment).toBe('100.0000')
    expect(r.totalPaid).toBe('1200.0000')
    expect(r.totalInterest).toBe('0.0000')
    expect(r.months).toBe(12)
  })

  it('amortizes an interest-bearing loan (payment above the even split)', () => {
    // 10000 @ 12% APR over 12 months ≈ 888.49/month.
    const r = estimateInstallment({ principal: '10000', apr: '12', termMonths: 12 })
    expect(r.reason).toBe('ok')
    expect(Number(r.payment)).toBeGreaterThan(888)
    expect(Number(r.payment)).toBeLessThan(889)
    // Total paid equals payment * months and interest is positive.
    expect(r.totalPaid).toBe((Number(r.payment) * 12).toFixed(4))
    expect(Number(r.totalInterest)).toBeGreaterThan(0)
  })

  it('rejects invalid input (non-positive principal or term)', () => {
    expect(estimateInstallment({ principal: '0', apr: '5', termMonths: 12 }).reason).toBe(
      'invalid_input',
    )
    expect(estimateInstallment({ principal: '1000', apr: '5', termMonths: 0 }).reason).toBe(
      'invalid_input',
    )
  })

  it('states its assumptions and never claims to be advice', () => {
    const r = estimateInstallment({ principal: '1000', apr: '5', termMonths: 24 })
    expect(r.assumptions).toContain('finance.calc.assumptionNotAdvice')
  })
})

describe('addMonthsISO / estimateMaturityDate', () => {
  it('adds months and rolls over the year', () => {
    expect(addMonthsISO('2026-01-15', 13)).toBe('2027-02-15')
  })

  it('clamps to the last day of a shorter month', () => {
    expect(addMonthsISO('2026-01-31', 1)).toBe('2026-02-28')
    expect(addMonthsISO('2024-01-31', 1)).toBe('2024-02-29') // leap year
  })

  it('derives the maturity date from start + term', () => {
    expect(estimateMaturityDate('2026-03-01', 36)).toBe('2029-03-01')
    expect(estimateMaturityDate(null, 36)).toBeNull()
    expect(estimateMaturityDate('2026-03-01', null)).toBeNull()
  })
})

describe('estimateExtraPaymentEffect', () => {
  it('saves months and interest when paying extra', () => {
    const e = estimateExtraPaymentEffect({
      owed: '1000',
      apr: '24',
      monthlyPayment: '100',
      extra: '50',
    })
    expect(e.comparable).toBe(true)
    expect(e.monthsSaved!).toBeGreaterThan(0)
    expect(Number(e.interestSaved)).toBeGreaterThan(0)
  })

  it('is not comparable when the base payment never clears the debt', () => {
    const e = estimateExtraPaymentEffect({
      owed: '1000',
      apr: '24',
      monthlyPayment: '5', // below monthly interest
      extra: '1',
    })
    expect(e.comparable).toBe(false)
  })
})
