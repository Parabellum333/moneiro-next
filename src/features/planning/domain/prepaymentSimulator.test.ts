import { describe, expect, it } from 'vitest'
import { simulatePrepayment } from './prepaymentSimulator'
import type { ScheduleInput } from './amortizationEngine'
import { toMinorUnits } from '@/features/finance/money'

const base: ScheduleInput = {
  principal: '12000',
  ratePeriods: [{ effectiveFrom: '2026-01-01', annualRate: '12' }],
  method: 'annuity',
  frequency: 'monthly',
  installments: 24,
  startDate: '2026-01-15',
  firstPaymentDate: '2026-02-15',
  calcMethod: 'nominal_periodic',
  dayCountBasis: 'actual_365',
  balloonAmount: null,
  interestOnlyInstallments: 0,
  periodicFee: null,
  currencyDecimals: 2,
}

describe('simulatePrepayment', () => {
  it('reduces the term with a recurring extra and saves interest', () => {
    const r = simulatePrepayment(base, {
      mode: 'reduce_term',
      extra: '200',
      recurring: true,
      penaltyType: 'none',
      penaltyValue: null,
    })
    expect(r.installmentsSaved).toBeGreaterThan(0)
    expect(toMinorUnits(r.interestSaved) > 0n).toBe(true)
    expect(r.newInstallments).toBeLessThan(r.baseInstallments)
  })

  it('reduces the payment when keeping the term after a one-time extra', () => {
    const r = simulatePrepayment(base, {
      mode: 'reduce_payment',
      extra: '2000',
      recurring: false,
      penaltyType: 'none',
      penaltyValue: null,
    })
    expect(r.newInstallments).toBe(r.baseInstallments) // same term
    expect(toMinorUnits(r.newPayment) < toMinorUnits(r.basePayment)).toBe(true)
    expect(toMinorUnits(r.interestSaved) > 0n).toBe(true)
  })

  it('subtracts a percentage prepayment penalty from the saving', () => {
    const r = simulatePrepayment(base, {
      mode: 'reduce_term',
      extra: '2000',
      recurring: false,
      penaltyType: 'percent',
      penaltyValue: '1', // 1% of 2000 = 20
    })
    expect(r.penalty).toBe('20.0000')
    // net = interestSaved − penalty
    expect(toMinorUnits(r.netSaving)).toBe(toMinorUnits(r.interestSaved) - 200000n)
  })

  it('subtracts a fixed prepayment penalty from the saving', () => {
    const r = simulatePrepayment(base, {
      mode: 'reduce_term',
      extra: '2000',
      recurring: false,
      penaltyType: 'fixed',
      penaltyValue: '150', // a flat 150 regardless of the extra
    })
    expect(r.penalty).toBe('150.0000')
    // net = interestSaved − penalty (150.0000 = 1_500_000 minor units)
    expect(toMinorUnits(r.netSaving)).toBe(toMinorUnits(r.interestSaved) - 1_500_000n)
  })
})
