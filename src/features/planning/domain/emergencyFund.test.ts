import { describe, expect, it } from 'vitest'
import { computeEmergencyFund } from './emergencyFund'
import type { EmergencyFundInput } from './emergencyFund'

function base(over: Partial<EmergencyFundInput>): EmergencyFundInput {
  return {
    essentialCategoryIds: ['groceries', 'housing'],
    expenses: [],
    monthsOfHistory: 3,
    monthsTarget: 6,
    currentAmount: '0',
    currencyDecimals: 2,
    ...over,
  }
}

const cleared = (category_id: string, base_amount: string) => ({ category_id, base_amount, status: 'cleared' as const })
const pending = (category_id: string, base_amount: string) => ({ category_id, base_amount, status: 'pending' as const })

describe('computeEmergencyFund', () => {
  it('averages cleared essential expenses over the window', () => {
    const r = computeEmergencyFund(base({
      expenses: [cleared('groceries', '900'), cleared('housing', '2700')], // 3600 over 3 months
      monthsOfHistory: 3, monthsTarget: 6,
    }))
    expect(r.monthlyEssential).toBe('1200.0000') // 3600 / 3
    expect(r.target).toBe('7200.0000') // 1200 × 6
    expect(r.insufficientHistory).toBe(false)
  })

  it('excludes non-essential categories from the average', () => {
    const r = computeEmergencyFund(base({
      expenses: [cleared('groceries', '900'), cleared('entertainment', '9000')],
      monthsOfHistory: 3,
    }))
    expect(r.monthlyEssential).toBe('300.0000') // only 900 / 3
  })

  it('shows pending essential spend separately (not in the average)', () => {
    const r = computeEmergencyFund(base({
      expenses: [cleared('groceries', '900'), pending('housing', '1500')],
      monthsOfHistory: 3,
    }))
    expect(r.monthlyEssential).toBe('300.0000') // only the 900 cleared
    expect(r.pendingExcluded).toBe('1500.0000')
  })

  it('flags unconverted (null base) essential expenses without summing them', () => {
    const r = computeEmergencyFund(base({
      expenses: [cleared('groceries', '900'), { category_id: 'housing', base_amount: null, status: 'cleared' }],
      monthsOfHistory: 3,
    }))
    expect(r.monthlyEssential).toBe('300.0000') // only the convertible 900
    expect(r.unconvertedCount).toBe(1)
  })

  it('flags insufficient history when there is no cleared essential spend', () => {
    const r = computeEmergencyFund(base({ expenses: [], monthsOfHistory: 3 }))
    expect(r.insufficientHistory).toBe(true)
    expect(r.monthlyEssential).toBe('0.0000')
  })

  it('uses a manual monthly value when provided', () => {
    const r = computeEmergencyFund(base({
      expenses: [cleared('groceries', '900')],
      manualMonthlyEssential: '2000', monthsTarget: 3,
    }))
    expect(r.usedManual).toBe(true)
    expect(r.monthlyEssential).toBe('2000.0000')
    expect(r.target).toBe('6000.0000') // 2000 × 3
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
})
