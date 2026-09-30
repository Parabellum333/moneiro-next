import { describe, expect, it } from 'vitest'
import { BUDGET_NEAR_PERCENT, budgetThresholds, negativeAccountCount } from './budgetThresholds'

const row = (category_id: string, planned: string, cleared: string, pending = '0.0000') => ({
  category_id,
  planned,
  spent_cleared: cleared,
  spent_pending: pending,
})

describe('budget thresholds', () => {
  it('separates over-plan from near-plan categories, counting pending spending', () => {
    expect(BUDGET_NEAR_PERCENT).toBe(80n)
    const result = budgetThresholds([
      row('food', '1000.0000', '900.0000', '150.0000'), // 1050 > 1000: over
      row('fun', '500.0000', '400.0000'), // exactly 80%: near
      row('fuel', '500.0000', '399.9900'), // just under 80%: fine
      row('rent', '4500.0000', '4500.0000'), // exactly 100%: near, not over
      row('none', '0.0000', '50.0000'), // no plan: ignored
    ])
    expect(result).toEqual({ over: ['food'], near: ['fun', 'rent'] })
  })

  it('returns nothing without budget rows', () => {
    expect(budgetThresholds([])).toEqual({ over: [], near: [] })
  })
})

describe('negative accounts', () => {
  it('counts active asset accounts below zero only', () => {
    expect(
      negativeAccountCount([
        { balance: '-10.0000', is_liability: false, is_archived: false },
        { balance: '-0.0001', is_liability: false, is_archived: false },
        { balance: '0.0000', is_liability: false, is_archived: false },
        { balance: '-5000.0000', is_liability: true, is_archived: false },
        { balance: '-20.0000', is_liability: false, is_archived: true },
      ]),
    ).toBe(2)
  })
})
