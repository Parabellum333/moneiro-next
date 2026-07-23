import { describe, expect, it } from 'vitest'
import { generateSchedule } from './amortizationEngine'
import type { ScheduleInput } from './amortizationEngine'
import { sumAmounts, toMinorUnits } from '@/features/finance/money'

function base(over: Partial<ScheduleInput>): ScheduleInput {
  return {
    principal: '12000',
    ratePeriods: [{ effectiveFrom: '2026-01-01', annualRate: '12' }],
    method: 'annuity',
    frequency: 'monthly',
    installments: 12,
    startDate: '2026-01-15',
    firstPaymentDate: '2026-02-15',
    calcMethod: 'nominal_periodic',
    dayCountBasis: 'actual_365',
    balloonAmount: null,
    interestOnlyInstallments: 0,
    periodicFee: null,
    currencyDecimals: 2,
    ...over,
  }
}

/** The schedule must fully repay the principal and end at exactly zero. */
function principalRepaid(rows: { principal: string; balloon: string }[]): string {
  return sumAmounts(rows.flatMap((r) => [r.principal, r.balloon]))
}

describe('generateSchedule — invariants', () => {
  it('APR 0 splits principal evenly with no interest', () => {
    const r = generateSchedule(base({ ratePeriods: [{ effectiveFrom: '2026-01-01', annualRate: '0' }], principal: '1200' }))
    expect(r.rows).toHaveLength(12)
    expect(r.rows.every((x) => x.interest === '0.0000')).toBe(true)
    expect(r.rows[0]!.principal).toBe('100.0000')
    expect(r.totalInterest).toBe('0.0000')
    expect(principalRepaid(r.rows)).toBe('1200.0000')
    expect(r.rows.at(-1)!.closingBalance).toBe('0.0000')
  })

  it('annuity repays exactly with positive interest and a zero final balance', () => {
    const r = generateSchedule(base({}))
    expect(r.rows).toHaveLength(12)
    expect(toMinorUnits(r.totalInterest) > 0n).toBe(true)
    expect(principalRepaid(r.rows)).toBe('12000.0000')
    expect(r.rows.at(-1)!.closingBalance).toBe('0.0000')
  })

  it('equal principal keeps principal constant and interest falling', () => {
    const r = generateSchedule(base({ method: 'equal_principal', principal: '1200' }))
    expect(r.rows[0]!.principal).toBe('100.0000')
    expect(toMinorUnits(r.rows[0]!.interest) > toMinorUnits(r.rows[1]!.interest)).toBe(true)
    expect(principalRepaid(r.rows)).toBe('1200.0000')
    expect(r.rows.at(-1)!.closingBalance).toBe('0.0000')
  })

  it('interest-only pays interest each period and the principal at the end', () => {
    const r = generateSchedule(base({ method: 'interest_only', principal: '1000' }))
    expect(r.rows.slice(0, 11).every((x) => x.principal === '0.0000')).toBe(true)
    expect(r.rows.at(-1)!.principal).toBe('1000.0000')
    expect(r.rows.at(-1)!.closingBalance).toBe('0.0000')
  })

  it('balloon ends at zero with the balloon paid in the final instalment', () => {
    const r = generateSchedule(base({ method: 'balloon', principal: '10000', balloonAmount: '4000' }))
    expect(toMinorUnits(r.rows.at(-1)!.balloon) === 4000_0000n).toBe(true)
    expect(principalRepaid(r.rows)).toBe('10000.0000')
    expect(r.rows.at(-1)!.closingBalance).toBe('0.0000')
  })

  it('manual uses the lender payment and flags a payment below interest', () => {
    const ok = generateSchedule(base({ method: 'manual', principal: '10000', manualPayment: '1000', installments: 2000 }))
    expect(ok.paymentBelowInterest).toBe(false)
    expect(ok.rows.at(-1)!.closingBalance).toBe('0.0000')

    const bad = generateSchedule(base({ method: 'manual', principal: '10000', ratePeriods: [{ effectiveFrom: '2026-01-01', annualRate: '24' }], manualPayment: '150', installments: 2000 }))
    expect(bad.paymentBelowInterest).toBe(true)
  })

  it('applies a variable rate across two periods', () => {
    const r = generateSchedule(
      base({
        ratePeriods: [
          { effectiveFrom: '2026-01-01', annualRate: '6' },
          { effectiveFrom: '2026-07-01', annualRate: '12' },
        ],
      }),
    )
    expect(r.rows[0]!.annualRate).toBe('6')
    expect(r.rows.at(-1)!.annualRate).toBe('12')
    expect(principalRepaid(r.rows)).toBe('12000.0000')
    expect(r.rows.at(-1)!.closingBalance).toBe('0.0000')
  })
})

describe('generateSchedule — dates', () => {
  it('anchors monthly dates to the first-payment day (31 -> Feb -> Mar 31)', () => {
    const r = generateSchedule(base({ firstPaymentDate: '2026-01-31', startDate: '2026-01-01', installments: 3 }))
    expect(r.rows.map((x) => x.date)).toEqual(['2026-01-31', '2026-02-28', '2026-03-31'])
  })

  it('handles a leap February', () => {
    const r = generateSchedule(base({ firstPaymentDate: '2024-01-31', startDate: '2024-01-01', installments: 2 }))
    expect(r.rows[1]!.date).toBe('2024-02-29')
  })

  it('steps weekly and biweekly by days', () => {
    const w = generateSchedule(base({ frequency: 'weekly', firstPaymentDate: '2026-02-06', installments: 3 }))
    expect(w.rows.map((x) => x.date)).toEqual(['2026-02-06', '2026-02-13', '2026-02-20'])
    const b = generateSchedule(base({ frequency: 'biweekly', firstPaymentDate: '2026-02-06', installments: 3 }))
    expect(b.rows.map((x) => x.date)).toEqual(['2026-02-06', '2026-02-20', '2026-03-06'])
  })
})

describe('generateSchedule — currency decimals', () => {
  it('rounds instalments to 0, 2 and 3 decimals', () => {
    const jpy = generateSchedule(base({ currencyDecimals: 0, principal: '100000' }))
    expect(jpy.rows[0]!.interest.endsWith('.0000')).toBe(true)
    expect(toMinorUnits(jpy.rows[0]!.interest) % 1_0000n).toBe(0n) // whole units

    const bhd = generateSchedule(base({ currencyDecimals: 3, principal: '10000' }))
    // 3-decimal rounding: the 4th decimal is always zero.
    expect(toMinorUnits(bhd.rows[0]!.interest) % 10n).toBe(0n)
  })
})
