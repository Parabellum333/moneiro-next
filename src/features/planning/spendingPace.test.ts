import { describe, expect, it } from 'vitest'
import { computeSpendingPace, paceChartGeometry, paceRangeStart } from './spendingPace'
import type { PaceDailyRow } from './spendingPace'

const row = (reportDate: string, expenseAmount: string, currency = 'MDL'): PaceDailyRow => ({
  reportDate,
  currency,
  expenseAmount,
})

const rows: PaceDailyRow[] = [
  // September (previous month, 30 days)
  row('2026-09-02', '100.0000'),
  row('2026-09-10', '300.0000'),
  row('2026-09-10', '50.0000'), // same day, another status row
  row('2026-09-30', '1000.0000'),
  // October (current month)
  row('2026-10-01', '200.0000'),
  row('2026-10-05', '400.0000'),
  row('2026-10-10', '100.0000'),
  row('2026-10-12', '999.0000'), // after today: ignored
  row('2026-10-03', '70.0000', 'EUR'), // other currency: ignored
]

describe('spending pace', () => {
  it('builds cumulative series for the current month through today and the whole previous month', () => {
    const pace = computeSpendingPace({ today: '2026-10-10', currency: 'MDL', rows, budgetPlanned: null })
    expect(pace.dayOfMonth).toBe(10)
    expect(pace.daysInMonth).toBe(31)
    expect(pace.current).toHaveLength(10)
    expect(pace.current[0]).toEqual({ day: 1, amount: '200.0000' })
    expect(pace.current[4]).toEqual({ day: 5, amount: '600.0000' })
    expect(pace.current[9]).toEqual({ day: 10, amount: '700.0000' })
    expect(pace.previous).toHaveLength(30)
    expect(pace.previous[29]!.amount).toBe('1450.0000')
  })

  it('compares with the previous month through the same day number', () => {
    const pace = computeSpendingPace({ today: '2026-10-10', currency: 'MDL', rows, budgetPlanned: null })
    expect(pace.currentToDate).toBe('700.0000')
    expect(pace.previousToSameDay).toBe('450.0000')
    expect(pace.deltaVsPrevious).toBe('250.0000')
  })

  it('uses the previous month total when it is shorter than today', () => {
    const pace = computeSpendingPace({
      today: '2026-10-31',
      currency: 'MDL',
      rows: [row('2026-09-30', '10.0000'), row('2026-10-31', '5.0000')],
      budgetPlanned: null,
    })
    expect(pace.previousToSameDay).toBe('10.0000')
    expect(pace.deltaVsPrevious).toBe('-5.0000')
  })

  it('extrapolates linearly and truncates the estimate', () => {
    const pace = computeSpendingPace({ today: '2026-10-10', currency: 'MDL', rows, budgetPlanned: null })
    // 700 / 10 days * 31 days = 2170
    expect(pace.estimatedMonthEnd).toBe('2170.0000')
    const odd = computeSpendingPace({
      today: '2026-10-03',
      currency: 'MDL',
      rows: [row('2026-10-01', '10.0000')],
      budgetPlanned: null,
    })
    // 10 / 3 * 31 = 103.3333… → truncated at scale 4
    expect(odd.estimatedMonthEnd).toBe('103.3333')
  })

  it('flags the budget only when a budget exists', () => {
    const base = { today: '2026-10-10', currency: 'MDL', rows }
    expect(computeSpendingPace({ ...base, budgetPlanned: null })).toMatchObject({
      estimateOverBudget: false,
      alreadyOverBudget: false,
    })
    expect(computeSpendingPace({ ...base, budgetPlanned: '2000.0000' })).toMatchObject({
      estimateOverBudget: true,
      alreadyOverBudget: false,
    })
    expect(computeSpendingPace({ ...base, budgetPlanned: '600.0000' })).toMatchObject({
      estimateOverBudget: true,
      alreadyOverBudget: true,
    })
    expect(computeSpendingPace({ ...base, budgetPlanned: '3000.0000' })).toMatchObject({
      estimateOverBudget: false,
    })
  })

  it('returns zeros for a month without spending', () => {
    const pace = computeSpendingPace({ today: '2026-10-01', currency: 'RON', rows, budgetPlanned: null })
    expect(pace.currentToDate).toBe('0.0000')
    expect(pace.estimatedMonthEnd).toBe('0.0000')
    expect(pace.previous.every((p) => p.amount === '0.0000')).toBe(true)
  })

  it('maps the chart onto the box exactly, with the largest value at the top', () => {
    const pace = computeSpendingPace({ today: '2026-10-10', currency: 'MDL', rows, budgetPlanned: '2000.0000' })
    const g = paceChartGeometry(pace, 320, 120, 4)
    // The estimate (2170) is the maximum: the projection ends at x=316, y=4.
    expect(g.projection.split(' ').at(-1)).toBe('316,4')
    // Day 1 of the current month (200) starts at the left edge.
    expect(g.current.split(' ')[0]).toBe('4,105.68')
    expect(g.budgetY).toBe(12.78)
    const empty = paceChartGeometry(
      computeSpendingPace({ today: '2026-10-01', currency: 'RON', rows, budgetPlanned: null }),
      320,
      120,
      4,
    )
    expect(empty.budgetY).toBeNull()
    expect(empty.current).toBe('4,116')
  })

  it('handles January against the previous December', () => {
    const pace = computeSpendingPace({
      today: '2027-01-02',
      currency: 'MDL',
      rows: [row('2026-12-01', '40.0000'), row('2027-01-02', '8.0000')],
      budgetPlanned: null,
    })
    expect(pace.previous).toHaveLength(31)
    expect(pace.previousToSameDay).toBe('40.0000')
    expect(paceRangeStart('2027-01-02')).toBe('2026-12-01')
    expect(paceRangeStart('2026-10-10')).toBe('2026-09-01')
  })
})
