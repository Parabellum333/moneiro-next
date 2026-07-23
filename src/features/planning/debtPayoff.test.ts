import { describe, expect, it } from 'vitest'
import { estimatePayoff, orderDebts } from './debtPayoff'

describe('estimatePayoff', () => {
  it('handles a debt that is already paid off', () => {
    const r = estimatePayoff({ owed: '0', apr: '19.99', monthlyPayment: '100' })
    expect(r.paysOff).toBe(true)
    expect(r.months).toBe(0)
    expect(r.reason).toBe('already_paid_off')
  })

  it('APR = 0 → months = ceil(balance / payment), no interest', () => {
    const r = estimatePayoff({ owed: '1000', apr: '0', monthlyPayment: '300' })
    expect(r.paysOff).toBe(true)
    expect(r.months).toBe(4) // 300*4 = 1200 >= 1000
    expect(r.totalInterest).toBe('0.0000')
  })

  it('refuses when the payment cannot cover the interest', () => {
    // 1000 at 24% APR accrues 20/month; a 10/month payment never clears it.
    const r = estimatePayoff({ owed: '1000', apr: '24', monthlyPayment: '10' })
    expect(r.paysOff).toBe(false)
    expect(r.months).toBeNull()
    expect(r.reason).toBe('payment_below_interest')
  })

  it('rejects a non-positive payment', () => {
    const r = estimatePayoff({ owed: '500', apr: '10', monthlyPayment: '0' })
    expect(r.paysOff).toBe(false)
    expect(r.reason).toBe('invalid_payment')
  })

  it('computes a normal amortization with interest', () => {
    const r = estimatePayoff({ owed: '1000', apr: '12', monthlyPayment: '100' })
    // 1% monthly interest; pays off in a bounded number of months with interest.
    expect(r.paysOff).toBe(true)
    expect(r.months).toBeGreaterThan(10)
    expect(r.months).toBeLessThan(12)
    expect(Number(r.totalInterest)).toBeGreaterThan(0)
    // Result is an exact decimal string (4 places), never a float artifact.
    expect(r.totalInterest).toMatch(/^\d+\.\d{4}$/)
    expect(r.assumptions).toContain('planning.debt.assumptionNotAdvice')
  })
})

describe('orderDebts', () => {
  const debts = [
    { id: 'b', owed: '5000', apr: '10' },
    { id: 'a', owed: '1000', apr: '25' },
    { id: 'c', owed: '3000', apr: '18' },
  ]

  it('snowball orders by smallest balance first (deterministic)', () => {
    expect(orderDebts(debts, 'snowball').map((d) => d.id)).toEqual(['a', 'c', 'b'])
  })

  it('avalanche orders by highest APR first (deterministic)', () => {
    expect(orderDebts(debts, 'avalanche').map((d) => d.id)).toEqual(['a', 'c', 'b'])
  })

  it('breaks ties by id so ordering is stable', () => {
    const tied = [
      { id: 'y', owed: '1000', apr: '10' },
      { id: 'x', owed: '1000', apr: '10' },
    ]
    expect(orderDebts(tied, 'snowball').map((d) => d.id)).toEqual(['x', 'y'])
    expect(orderDebts(tied, 'avalanche').map((d) => d.id)).toEqual(['x', 'y'])
  })
})
