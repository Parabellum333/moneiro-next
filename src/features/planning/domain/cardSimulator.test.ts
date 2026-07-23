import { describe, expect, it } from 'vitest'
import { cardHigherPaymentEffect, simulateCardPayoff } from './cardSimulator'
import type { CardPayoffInput } from './cardSimulator'

const base: CardPayoffInput = {
  owed: '5000',
  apr: '24',
  monthlyPayment: '300',
  periodicFee: null,
  currencyDecimals: 2,
}

describe('simulateCardPayoff', () => {
  it('pays off a card when the payment beats the monthly cost', () => {
    const r = simulateCardPayoff(base)
    expect(r.paysOff).toBe(true)
    expect(r.months!).toBeGreaterThan(0)
    expect(Number(r.totalInterest)).toBeGreaterThan(0)
    expect(r.reason).toBe('ok')
  })

  it('never pays off when the payment is at or below interest + fee', () => {
    const r = simulateCardPayoff({ ...base, monthlyPayment: '100' }) // 24%/12 of 5000 = 100
    expect(r.paysOff).toBe(false)
    expect(r.reason).toBe('payment_below_cost')
  })

  it('counts the periodic fee as part of the monthly cost', () => {
    // 90 < interest(100)+fee(20): below cost even though 90 < 100 already; use a
    // payment that only clears interest but not the fee.
    const r = simulateCardPayoff({ ...base, monthlyPayment: '110', periodicFee: '20' })
    expect(r.paysOff).toBe(false)
    expect(r.reason).toBe('payment_below_cost')
  })

  it('handles a 0% card as a plain division with no interest', () => {
    const r = simulateCardPayoff({ ...base, owed: '1200', apr: '0', monthlyPayment: '100' })
    expect(r.paysOff).toBe(true)
    expect(r.months).toBe(12)
    expect(r.totalInterest).toBe('0.0000')
  })

  it('shows the effect of a higher monthly payment', () => {
    const e = cardHigherPaymentEffect(base, '600')
    expect(e.comparable).toBe(true)
    expect(e.monthsSaved!).toBeGreaterThan(0)
    expect(Number(e.interestSaved)).toBeGreaterThan(0)
  })
})
