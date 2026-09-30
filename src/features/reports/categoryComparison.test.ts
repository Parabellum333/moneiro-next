import { describe, expect, it } from 'vitest'
import { categoryDeltas, categoryIdentity, comparablePreviousRange } from './categoryComparison'
import type { CategorySummary } from './reportModel'

const summary = (categoryId: string | null, currency: string, expenseAmount: string): CategorySummary => ({
  categoryId,
  categoryKey: null,
  categoryName: null,
  currency,
  expenseAmount,
  transactionCount: 1,
  firstOccurredAt: '2026-10-01',
  lastOccurredAt: '2026-10-01',
})

describe('category deltas', () => {
  it('pairs categories by identity and currency and takes the exact difference', () => {
    const deltas = categoryDeltas(
      [summary('food', 'MDL', '1200.0000'), summary('food', 'EUR', '30.0000'), summary(null, 'MDL', '50.0000')],
      [summary('food', 'MDL', '1000.0000'), summary('food', 'EUR', '45.5000')],
    )
    expect(deltas.get(categoryIdentity({ categoryId: 'food', currency: 'MDL' }))).toEqual({
      previous: '1000.0000',
      delta: '200.0000',
    })
    expect(deltas.get(categoryIdentity({ categoryId: 'food', currency: 'EUR' }))!.delta).toBe('-15.5000')
    // New in this period: the whole amount is the difference.
    expect(deltas.get(categoryIdentity({ categoryId: null, currency: 'MDL' }))).toEqual({
      previous: '0.0000',
      delta: '50.0000',
    })
  })
})

describe('comparable previous range', () => {
  it('covers the previous month through the same day number', () => {
    expect(comparablePreviousRange('2026-10-10')).toEqual({ from: '2026-09-01', to: '2026-09-10' })
  })

  it('stops at the end of a shorter previous month and crosses the year', () => {
    expect(comparablePreviousRange('2026-03-31')).toEqual({ from: '2026-02-01', to: '2026-02-28' })
    expect(comparablePreviousRange('2027-01-15')).toEqual({ from: '2026-12-01', to: '2026-12-15' })
  })
})
