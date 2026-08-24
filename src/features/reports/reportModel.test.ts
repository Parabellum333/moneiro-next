import { describe, expect, it } from 'vitest'
import {
  cashFlowPoints,
  cashFlowSummary,
  categorySummary,
  defaultReportSelection,
  endingNetWorth,
  previousReportSelection,
  reportFiltersFromSelection,
  reportRangeError,
} from './reportModel'
import type { CashFlowDailyRow, NetWorthDailyRow, SpendingByCategoryRow } from './reportModel'

const flow = (over: Partial<CashFlowDailyRow> = {}): CashFlowDailyRow => ({
  reportDate: '2026-08-01',
  currency: 'RON',
  status: 'cleared',
  incomeAmount: '0.0000',
  expenseAmount: '0.0000',
  transactionCount: 1,
  ...over,
})

describe('Gate 28 report model', () => {
  it('creates a 30-day inclusive default and the equal preceding interval', () => {
    const current = defaultReportSelection('2026-08-24')
    expect(current).toMatchObject({ dateFrom: '2026-07-26', dateTo: '2026-08-24', status: 'cleared' })
    expect(previousReportSelection(current)).toMatchObject({
      dateFrom: '2026-06-26',
      dateTo: '2026-07-25',
    })
  })

  it('validates real dates, order and the inclusive 366-day maximum', () => {
    expect(reportRangeError('2026-01-01', '2027-01-01')).toBeNull()
    expect(reportRangeError('2025-01-01', '2026-01-02')).toBe('too_long')
    expect(reportRangeError('2026-02-30', '2026-03-01')).toBe('invalid')
    expect(reportRangeError('2026-03-02', '2026-03-01')).toBe('invalid')
  })

  it('normalizes and sorts filter arrays without inventing a filter for All', () => {
    expect(reportFiltersFromSelection('hh-1', {
      dateFrom: '2026-01-01', dateTo: '2026-01-31', status: 'all',
      accountIds: ['b', 'a', 'b'], categoryIds: [], currencies: ['ron', 'EUR'],
    })).toEqual({
      householdId: 'hh-1', dateFrom: '2026-01-01', dateTo: '2026-01-31',
      accountIds: ['a', 'b'], categoryIds: null, currencies: ['EUR', 'RON'],
    })
  })

  it('sums bounded server rows exactly beyond Number precision and keeps currencies separate', () => {
    const rows = [
      flow({ incomeAmount: '9007199254740993.1234', transactionCount: 2 }),
      flow({ reportDate: '2026-08-02', incomeAmount: '0.8766', expenseAmount: '2.5000' }),
      flow({ currency: 'EUR', incomeAmount: '5.0000' }),
      flow({ status: 'pending', expenseAmount: '999.0000' }),
    ]
    expect(cashFlowSummary(rows, 'cleared')).toEqual([
      { currency: 'EUR', incomeAmount: '5.0000', expenseAmount: '0.0000', transactionCount: 1 },
      { currency: 'RON', incomeAmount: '9007199254740994.0000', expenseAmount: '2.5000', transactionCount: 3 },
    ])
    expect(cashFlowPoints(rows, 'all')).toHaveLength(3)
  })

  it('merges statuses only when explicitly requested and preserves category provenance', () => {
    const rows: SpendingByCategoryRow[] = [
      {
        categoryId: 'c1', categoryKey: 'groceries', categoryName: null,
        currency: 'RON', status: 'cleared', expenseAmount: '10.0000',
        transactionCount: 2, firstOccurredAt: '2026-08-01', lastOccurredAt: '2026-08-02',
      },
      {
        categoryId: 'c1', categoryKey: 'groceries', categoryName: null,
        currency: 'RON', status: 'pending', expenseAmount: '3.5000',
        transactionCount: 1, firstOccurredAt: '2026-07-31', lastOccurredAt: '2026-08-03',
      },
    ]
    expect(categorySummary(rows, 'cleared')[0]?.expenseAmount).toBe('10.0000')
    expect(categorySummary(rows, 'all')[0]).toMatchObject({
      expenseAmount: '13.5000', transactionCount: 3,
      firstOccurredAt: '2026-07-31', lastOccurredAt: '2026-08-03',
    })
  })

  it('sorts category amounts numerically without converting exact decimals to Number', () => {
    const row = (categoryId: string, expenseAmount: string): SpendingByCategoryRow => ({
      categoryId, categoryKey: null, categoryName: categoryId, currency: 'RON',
      status: 'cleared', expenseAmount, transactionCount: 1,
      firstOccurredAt: '2026-08-01', lastOccurredAt: '2026-08-01',
    })
    expect(categorySummary([
      row('small', '9.9999'),
      row('large', '10.0000'),
      row('exact', '9007199254740993.0000'),
    ], 'cleared').map((item) => item.categoryId)).toEqual(['exact', 'large', 'small'])
  })

  it('selects only the final per-currency net-worth rows', () => {
    const rows: NetWorthDailyRow[] = [
      { reportDate: '2026-08-01', currency: 'RON', netWorth: '10', accountCount: 1, effectCount: 1 },
      { reportDate: '2026-08-02', currency: 'EUR', netWorth: '5', accountCount: 1, effectCount: 1 },
      { reportDate: '2026-08-02', currency: 'RON', netWorth: '12', accountCount: 1, effectCount: 2 },
    ]
    expect(endingNetWorth(rows).map((row) => [row.currency, row.netWorth])).toEqual([
      ['EUR', '5'], ['RON', '12'],
    ])
  })
})
