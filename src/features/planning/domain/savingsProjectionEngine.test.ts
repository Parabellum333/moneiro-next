import { describe, expect, it } from 'vitest'
import { toMinorUnits } from '@/features/finance/money'
import {
  depositMaturity,
  earlyWithdrawalEstimate,
  effectiveApy,
  goalProjection,
  periodicRate,
  periodsForTerm,
  periodsPerYear,
  projectSavings,
  projectSavingsByDate,
} from './savingsProjectionEngine'
import type { DatedProjectionInput } from './savingsProjectionEngine'
import type { ProjectionInput } from './savingsProjectionEngine'

function base(over: Partial<ProjectionInput>): ProjectionInput {
  return {
    principal: '1000',
    annualRate: '12',
    rateKind: 'APR',
    method: 'compound',
    compounding: 'monthly',
    periods: 12,
    currencyDecimals: 2,
    ...over,
  }
}
const mu = toMinorUnits

describe('periodsPerYear / periodsForTerm', () => {
  it('maps compounding to periods per year', () => {
    expect(periodsPerYear('daily')).toBe(365)
    expect(periodsPerYear('monthly')).toBe(12)
    expect(periodsPerYear('quarterly')).toBe(4)
    expect(periodsPerYear('annually')).toBe(1)
    expect(periodsPerYear('at_maturity')).toBe(1)
  })
  it('maps a term in months to compounding periods', () => {
    expect(periodsForTerm(12, 'monthly')).toBe(12)
    expect(periodsForTerm(12, 'quarterly')).toBe(4)
    expect(periodsForTerm(24, 'annually')).toBe(2)
    expect(periodsForTerm(12, 'daily')).toBe(365)
  })
})

describe('projectSavings — zero / simple (exact)', () => {
  it('APR 0 compounds to nothing (principal only)', () => {
    const r = projectSavings(base({ annualRate: '0' }))
    expect(r.futureValue).toBe('1000.0000')
    expect(r.totalInterest).toBe('0.0000')
  })

  it('APR 0 with end-of-period contributions just sums them', () => {
    const r = projectSavings(base({ annualRate: '0', contributionPerPeriod: '100', contributionTiming: 'end' }))
    expect(r.futureValue).toBe('2200.0000')
    expect(r.totalContributions).toBe('1200.0000')
    expect(r.totalInterest).toBe('0.0000')
  })

  it('simple interest = principal × rate × time', () => {
    const r = projectSavings(base({ method: 'simple', compounding: 'annually', annualRate: '10', periods: 3 }))
    expect(r.totalInterest).toBe('300.0000') // 1000 × 10% × 3
    expect(r.futureValue).toBe('1300.0000')
  })

  it('simple interest accrues on principal only; contributions add flat', () => {
    const r = projectSavings(base({
      method: 'simple', compounding: 'annually', annualRate: '10', periods: 2,
      contributionPerPeriod: '500', contributionTiming: 'end',
    }))
    expect(r.totalInterest).toBe('200.0000') // 1000 × 10% × 2
    expect(r.totalContributions).toBe('1000.0000')
    expect(r.futureValue).toBe('2200.0000')
  })
})

describe('projectSavings — compound', () => {
  it('compounds monthly and beats simple interest', () => {
    const compound = projectSavings(base({}))
    const simple = projectSavings(base({ method: 'simple' }))
    // Monthly compounding of 12% APR over a year ≈ 12.68% effective.
    expect(mu(compound.totalInterest) > 12600_0000n / 100n).toBe(true) // > 126
    expect(mu(compound.totalInterest) < 12700_0000n / 100n).toBe(true) // < 127
    expect(mu(compound.futureValue) > mu(simple.futureValue)).toBe(true)
    // The future value is exactly principal + interest.
    expect(mu(compound.futureValue)).toBe(mu('1000') + mu(compound.totalInterest))
  })

  it('begin-of-period contributions earn more than end-of-period', () => {
    const begin = projectSavings(base({ contributionPerPeriod: '100', contributionTiming: 'begin' }))
    const end = projectSavings(base({ contributionPerPeriod: '100', contributionTiming: 'end' }))
    expect(mu(begin.futureValue) > mu(end.futureValue)).toBe(true)
    expect(begin.totalContributions).toBe('1200.0000')
  })

  it('rounds to the currency decimals (0 and 3)', () => {
    const jpy = projectSavings(base({ currencyDecimals: 0, principal: '100000' }))
    expect(jpy.futureValue.endsWith('.0000')).toBe(true)
    expect(toMinorUnits(jpy.totalInterest) % 1_0000n).toBe(0n) // whole units
    const bhd = projectSavings(base({ currencyDecimals: 3, principal: '10000' }))
    expect(toMinorUnits(bhd.totalInterest) % 10n).toBe(0n) // 3-decimal rounding
  })
})

describe('APR vs APY', () => {
  it('the effective APY of 12% APR compounded monthly is ~12.68%', () => {
    expect(effectiveApy('12', 'APR', 12)).toBe('12.6825')
  })
  it('an APY stays itself', () => {
    expect(effectiveApy('10', 'APY', 12)).toBe('10.0000')
  })
  it('does not treat APR and APY as the same (APR periodic > APY periodic for the same number)', () => {
    // 12% APR monthly = 1% per period; 12% APY monthly < 1% per period.
    const apr = periodicRate('12', 'APR', 12)
    const apy = periodicRate('12', 'APY', 12)
    expect(apr > apy).toBe(true)
  })
  it('APR→APY round-trips to the same periodic rate', () => {
    const apr = periodicRate('12', 'APR', 12)
    const back = periodicRate(effectiveApy('12', 'APR', 12), 'APY', 12)
    const diff = apr > back ? apr - back : back - apr
    expect(diff < 1_000_000n).toBe(true) // within ~1e-6 of the fraction
  })
})

describe('depositMaturity', () => {
  it('at-maturity deposits use simple interest over the term', () => {
    const r = depositMaturity({
      principal: '10000', annualRate: '5', rateKind: 'APR', method: 'compound',
      compounding: 'at_maturity', termMonths: 12, currencyDecimals: 2,
    })
    expect(r.grossInterest).toBe('500.0000') // 10000 × 5% × 1yr
    expect(r.maturityValueGross).toBe('10500.0000')
    expect(r.withholdingTax).toBe('0.0000')
    expect(r.maturityValueNet).toBe('10500.0000')
  })

  it('applies a user withholding-tax rate to the gross interest', () => {
    const r = depositMaturity({
      principal: '10000', annualRate: '5', rateKind: 'APR', method: 'compound',
      compounding: 'at_maturity', termMonths: 12, withholdingTaxRate: '10', currencyDecimals: 2,
    })
    expect(r.grossInterest).toBe('500.0000')
    expect(r.withholdingTax).toBe('50.0000') // 10% of 500
    expect(r.netInterest).toBe('450.0000')
    expect(r.maturityValueNet).toBe('10450.0000')
  })

  it('monthly compounding beats simple over the same term', () => {
    const simple = depositMaturity({
      principal: '10000', annualRate: '6', rateKind: 'APR', method: 'simple',
      compounding: 'at_maturity', termMonths: 12, currencyDecimals: 2,
    })
    const compound = depositMaturity({
      principal: '10000', annualRate: '6', rateKind: 'APR', method: 'compound',
      compounding: 'monthly', termMonths: 12, currencyDecimals: 2,
    })
    expect(simple.grossInterest).toBe('600.0000')
    expect(toMinorUnits(compound.grossInterest) > toMinorUnits(simple.grossInterest)).toBe(true)
  })
})

describe('earlyWithdrawalEstimate', () => {
  it('a fixed penalty is a flat amount', () => {
    const r = earlyWithdrawalEstimate('10000', 'fixed', '100', 2)
    expect(r.penalty).toBe('100.0000')
    expect(r.estimatedValue).toBe('9900.0000')
  })
  it('a percentage penalty applies to the principal', () => {
    const r = earlyWithdrawalEstimate('10000', 'percentage', '2', 2)
    expect(r.penalty).toBe('200.0000')
    expect(r.estimatedValue).toBe('9800.0000')
  })
  it('no penalty leaves the principal', () => {
    const r = earlyWithdrawalEstimate('10000', 'none', null, 2)
    expect(r.penalty).toBe('0.0000')
    expect(r.estimatedValue).toBe('10000.0000')
  })
})

describe('goalProjection', () => {
  const g = (over: Partial<Parameters<typeof goalProjection>[0]> = {}) => ({
    target: '5000', current: '2000', contributionsPerYear: 12, currencyDecimals: 2, ...over,
  })

  it('reports the remaining amount', () => {
    const r = goalProjection(g(), null)
    expect(r.remaining).toBe('3000.0000')
    expect(r.reached).toBe(false)
  })

  it('reports reached when the current amount meets the target', () => {
    const r = goalProjection(g({ current: '5000' }), null)
    expect(r.reached).toBe(true)
    expect(r.remaining).toBe('0.0000')
    expect(r.periodsToReach).toBe(0)
  })

  it('required contribution without interest is remaining / periods', () => {
    const r = goalProjection(g({ contributionPerPeriod: '0' }), 10)
    expect(r.requiredPerPeriod).toBe('300.0000') // 3000 / 10
  })

  it('counts periods to reach with a fixed contribution (no interest)', () => {
    const r = goalProjection(g({ contributionPerPeriod: '300' }), null)
    expect(r.periodsToReachNoInterest).toBe(10) // 3000 / 300
  })

  it('interest reaches the goal no later than contributions alone', () => {
    const r = goalProjection(g({
      contributionPerPeriod: '300', annualRate: '12', rateKind: 'APR', compounding: 'monthly',
    }), null)
    expect(r.periodsToReach).not.toBeNull()
    expect(r.periodsToReach!).toBeLessThanOrEqual(r.periodsToReachNoInterest!)
  })

  it('never reaching (no contribution, no interest) is null', () => {
    const r = goalProjection(g({ contributionPerPeriod: '0' }), null)
    expect(r.periodsToReach).toBeNull()
    expect(r.periodsToReachNoInterest).toBeNull()
  })
})

describe('projectSavingsByDate — contribution frequency independent of compounding', () => {
  function dbase(over: Partial<DatedProjectionInput>): DatedProjectionInput {
    return {
      principal: '0',
      annualRate: '0',
      rateKind: 'APY',
      compounding: 'monthly',
      contributionPerPeriod: '100',
      contributionFrequency: 'weekly',
      contributionTiming: 'end',
      startDate: '2026-01-01',
      endDate: '2026-02-01',
      currencyDecimals: 2,
      ...over,
    }
  }

  it('adds a weekly contribution every 7 days up to the end date (APR 0)', () => {
    // 2026-01-08/15/22/29 — 4 weeks fit before 2026-02-01.
    const r = projectSavingsByDate(dbase({}))
    expect(r.totalContributions).toBe('400.0000')
    expect(r.totalInterest).toBe('0.0000')
    expect(r.futureValue).toBe('400.0000')
  })

  it('adds a biweekly contribution every 14 days', () => {
    const r = projectSavingsByDate(dbase({ contributionFrequency: 'biweekly', endDate: '2026-03-01' }))
    // 01-15, 01-29, 02-12, 02-26 → 4 contributions.
    expect(r.totalContributions).toBe('400.0000')
  })

  it('anchors monthly contributions across a leap February (29/30/31)', () => {
    const r = projectSavingsByDate(dbase({
      contributionFrequency: 'monthly', startDate: '2024-01-31', endDate: '2024-04-30',
    }))
    // 2024-02-29 (leap clamp), 2024-03-31, 2024-04-30 → 3 contributions.
    expect(r.totalContributions).toBe('300.0000')
  })

  it('never adds a contribution after the target date', () => {
    const r = projectSavingsByDate(dbase({
      contributionFrequency: 'monthly', startDate: '2026-01-15', endDate: '2026-04-10',
    }))
    // 02-15, 03-15 fit; 04-15 is after 04-10.
    expect(r.totalContributions).toBe('200.0000')
  })

  it('begin-of-period contributions earn more interest than end-of-period', () => {
    const common = { principal: '0', annualRate: '12', rateKind: 'APR' as const, compounding: 'monthly' as const, contributionPerPeriod: '100', contributionFrequency: 'weekly' as const, startDate: '2026-01-01', endDate: '2026-06-01', currencyDecimals: 2 }
    const begin = projectSavingsByDate({ ...common, contributionTiming: 'begin' })
    const end = projectSavingsByDate({ ...common, contributionTiming: 'end' })
    expect(begin.totalContributions).toBe(end.totalContributions) // same count
    expect(toMinorUnits(begin.futureValue) > toMinorUnits(end.futureValue)).toBe(true)
  })

  it('compounds at its own frequency: daily earns more than monthly (no contributions)', () => {
    const common = { principal: '10000', annualRate: '12', rateKind: 'APR' as const, contributionPerPeriod: '0', contributionFrequency: 'monthly' as const, startDate: '2026-01-01', endDate: '2027-01-01', currencyDecimals: 2 }
    const daily = projectSavingsByDate({ ...common, compounding: 'daily' })
    const monthly = projectSavingsByDate({ ...common, compounding: 'monthly' })
    expect(toMinorUnits(daily.totalInterest) > toMinorUnits(monthly.totalInterest)).toBe(true)
  })

  it('matches the period engine for a no-contribution monthly year', () => {
    const dated = projectSavingsByDate({
      principal: '12000', annualRate: '12', rateKind: 'APR', compounding: 'monthly',
      contributionPerPeriod: '0', contributionFrequency: 'monthly',
      startDate: '2026-01-01', endDate: '2027-01-01', currencyDecimals: 2,
    })
    const period = projectSavings({
      principal: '12000', annualRate: '12', rateKind: 'APR', method: 'compound',
      compounding: 'monthly', periods: 12, currencyDecimals: 2,
    })
    expect(dated.totalInterest).toBe(period.totalInterest)
    expect(dated.futureValue).toBe(period.futureValue)
  })
})
