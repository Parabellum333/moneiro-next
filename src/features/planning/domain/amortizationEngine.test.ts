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

describe('generateSchedule — daily_actual (actual/365 & actual/360)', () => {
  // A single interest-only instalment isolates one interest accrual over an
  // exact interval, so expected values are exact, not approximate.
  function oneAccrual(over: Partial<ScheduleInput>) {
    return generateSchedule(
      base({
        method: 'interest_only',
        installments: 1,
        principal: '1000',
        ratePeriods: [{ effectiveFrom: '2025-01-01', annualRate: '10' }],
        startDate: '2025-01-01',
        firstPaymentDate: '2026-01-01', // exactly 365 days (2025 is not a leap year)
        calcMethod: 'daily_actual',
        ...over,
      }),
    )
  }

  it('actual/365 over a 365-day year at 10% on 1000 accrues exactly 100.00', () => {
    const r = oneAccrual({ dayCountBasis: 'actual_365' })
    expect(r.rows[0]!.interest).toBe('100.0000')
    expect(r.totalInterest).toBe('100.0000')
  })

  it('actual/360 over the same 365 days accrues exactly 101.39 (365/360 more)', () => {
    const r = oneAccrual({ dayCountBasis: 'actual_360' })
    expect(r.rows[0]!.interest).toBe('101.3900')
  })

  it('actual/360 interest is deterministically greater than actual/365', () => {
    const a365 = oneAccrual({ dayCountBasis: 'actual_365' })
    const a360 = oneAccrual({ dayCountBasis: 'actual_360' })
    expect(toMinorUnits(a360.rows[0]!.interest) > toMinorUnits(a365.rows[0]!.interest)).toBe(true)
  })

  it('APR 0 accrues nothing on either basis', () => {
    for (const basis of ['actual_365', 'actual_360'] as const) {
      const r = generateSchedule(
        base({
          method: 'interest_only',
          installments: 3,
          principal: '1000',
          ratePeriods: [{ effectiveFrom: '2025-01-01', annualRate: '0' }],
          startDate: '2025-12-01',
          firstPaymentDate: '2026-01-01',
          calcMethod: 'daily_actual',
          dayCountBasis: basis,
        }),
      )
      expect(r.rows.every((x) => x.interest === '0.0000')).toBe(true)
      expect(r.totalInterest).toBe('0.0000')
    }
  })

  it('accrues per exact day count for 31, 28 and 30-day months (100000 @ 12%, actual/365)', () => {
    const r = generateSchedule(
      base({
        method: 'interest_only',
        installments: 4,
        principal: '100000',
        ratePeriods: [{ effectiveFrom: '2026-01-01', annualRate: '12' }],
        startDate: '2026-01-01',
        firstPaymentDate: '2026-02-01',
        calcMethod: 'daily_actual',
        dayCountBasis: 'actual_365',
      }),
    )
    // Jan 31, Feb(2026) 28, Mar 31, Apr 30.
    expect(r.rows.map((x) => x.interest)).toEqual([
      '1019.1800', // 31 days
      '920.5500', //  28 days
      '1019.1800', // 31 days
      '986.3000', //  30 days
    ])
  })

  it('accrues 29 days for February of a leap year (more than a 28-day February)', () => {
    const r = generateSchedule(
      base({
        method: 'interest_only',
        installments: 2,
        principal: '100000',
        ratePeriods: [{ effectiveFrom: '2024-01-01', annualRate: '12' }],
        startDate: '2024-01-01',
        firstPaymentDate: '2024-02-01',
        calcMethod: 'daily_actual',
        dayCountBasis: 'actual_365',
      }),
    )
    expect(r.rows[1]!.date).toBe('2024-03-01')
    expect(r.rows[1]!.interest).toBe('953.4200') // 29 days
    expect(toMinorUnits(r.rows[1]!.interest) > toMinorUnits('920.5500')).toBe(true)
  })

  it('accrues correctly across a year-end boundary', () => {
    const r = generateSchedule(
      base({
        method: 'interest_only',
        installments: 1,
        principal: '100000',
        ratePeriods: [{ effectiveFrom: '2025-01-01', annualRate: '12' }],
        startDate: '2025-12-01',
        firstPaymentDate: '2026-01-01',
        calcMethod: 'daily_actual',
        dayCountBasis: 'actual_365',
      }),
    )
    expect(r.rows[0]!.date).toBe('2026-01-01')
    expect(r.rows[0]!.interest).toBe('1019.1800') // December = 31 days
  })

  it('rounds the accrual to the contract currency (0, 2 and 3 decimals)', () => {
    const at = (currencyDecimals: number) =>
      oneAccrual({ dayCountBasis: 'actual_360', currencyDecimals }).rows[0]!.interest
    expect(at(0)).toBe('101.0000')
    expect(at(2)).toBe('101.3900')
    expect(at(3)).toBe('101.3890')
  })
})

describe('generateSchedule — variable rate applies only to future periods', () => {
  function twelveMonth(periods: { effectiveFrom: string; annualRate: string }[]) {
    return generateSchedule(
      base({
        method: 'annuity',
        principal: '12000',
        installments: 12,
        startDate: '2026-01-15',
        firstPaymentDate: '2026-02-15',
        ratePeriods: periods,
      }),
    )
  }

  it('applies the old rate before the change date and the new rate on/after it', () => {
    const r = twelveMonth([
      { effectiveFrom: '2026-01-01', annualRate: '6' },
      { effectiveFrom: '2026-07-01', annualRate: '12' },
    ])
    for (const row of r.rows) {
      const expected = row.date < '2026-07-01' ? '6' : '12'
      expect(row.annualRate).toBe(expected)
    }
    // Instalments 1..5 (Feb–Jun) are before the change; 6..12 after.
    expect(r.rows[4]!.annualRate).toBe('6')
    expect(r.rows[5]!.annualRate).toBe('12')
  })

  it('leaves the pre-change instalments identical to a constant old-rate schedule', () => {
    const variable = twelveMonth([
      { effectiveFrom: '2026-01-01', annualRate: '6' },
      { effectiveFrom: '2026-07-01', annualRate: '12' },
    ])
    const constant = twelveMonth([{ effectiveFrom: '2026-01-01', annualRate: '6' }])
    // Rows before the change (indices 0..4) are untouched by the future rate.
    for (let i = 0; i <= 4; i += 1) {
      expect(variable.rows[i]!.interest).toBe(constant.rows[i]!.interest)
      expect(variable.rows[i]!.principal).toBe(constant.rows[i]!.principal)
      expect(variable.rows[i]!.openingBalance).toBe(constant.rows[i]!.openingBalance)
    }
    // A higher future rate raises total interest without changing the past.
    expect(toMinorUnits(variable.totalInterest) > toMinorUnits(constant.totalInterest)).toBe(true)
  })

  it('applies several rate periods deterministically', () => {
    const periods = [
      { effectiveFrom: '2026-01-01', annualRate: '6' },
      { effectiveFrom: '2026-05-01', annualRate: '9' },
      { effectiveFrom: '2026-09-01', annualRate: '12' },
    ]
    const a = twelveMonth(periods)
    const b = twelveMonth(periods)
    expect(JSON.stringify(a.rows)).toBe(JSON.stringify(b.rows))
    expect(a.rows.at(-1)!.closingBalance).toBe('0.0000')
    // Each row carries the rate effective on its due date.
    expect(a.rows.find((x) => x.date >= '2026-09-01')!.annualRate).toBe('12')
  })
})
