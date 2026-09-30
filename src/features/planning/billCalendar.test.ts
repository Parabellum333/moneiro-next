import { describe, expect, it } from 'vitest'
import {
  BILL_ALERT_DAYS,
  buildCalendarItems,
  dueSoon,
  groupByDay,
  itemsInRange,
  monthGrid,
  shiftMonth,
  totalsByCurrency,
  type BillCalendarInput,
  type CalendarRule,
} from './billCalendar'

const rules: CalendarRule[] = [
  { id: 'rent', kind: 'expense', amount: '4500.0000', currency: 'MDL', merchant: 'Chirie', category_id: 'c1' },
  { id: 'salary', kind: 'income', amount: '20000.0000', currency: 'MDL', merchant: null, category_id: 'c2' },
  { id: 'netflix', kind: 'expense', amount: '9.9900', currency: 'EUR', merchant: 'Netflix', category_id: null },
  { id: 'save', kind: 'transfer', amount: '1000.0000', currency: 'MDL', merchant: null, category_id: null },
]

const input = (over: Partial<BillCalendarInput> = {}): BillCalendarInput => ({
  today: '2026-10-10',
  rules,
  occurrences: [
    { id: 'o1', rule_id: 'rent', due_date: '2026-10-12', status: 'planned', transaction_id: null },
    { id: 'o2', rule_id: 'salary', due_date: '2026-10-25', status: 'planned', transaction_id: null },
    { id: 'o3', rule_id: 'netflix', due_date: '2026-10-11', status: 'planned', transaction_id: null },
    { id: 'o4', rule_id: 'save', due_date: '2026-10-26', status: 'planned', transaction_id: null },
    { id: 'o5', rule_id: 'rent', due_date: '2026-10-05', status: 'planned', transaction_id: null },
    { id: 'paid', rule_id: 'rent', due_date: '2026-09-12', status: 'paid', transaction_id: 't1' },
    { id: 'skip', rule_id: 'rent', due_date: '2026-11-12', status: 'skipped', transaction_id: null },
    { id: 'orphan', rule_id: 'gone', due_date: '2026-10-15', status: 'planned', transaction_id: null },
  ],
  debts: [
    { id: 'd1', account_id: 'a1', next_payment_date: '2026-10-13', scheduled_payment: '1500.0000', currency: 'MDL', is_archived: false },
    { id: 'd2', account_id: 'a2', next_payment_date: null, scheduled_payment: '100.0000', currency: 'MDL', is_archived: false },
    { id: 'd3', account_id: 'a3', next_payment_date: '2026-10-14', scheduled_payment: '100.0000', currency: 'MDL', is_archived: true },
  ],
  ...over,
})

describe('bill calendar items', () => {
  it('keeps only open occurrences of known rules plus active debt instalments, by date', () => {
    const items = buildCalendarItems(input())
    expect(items.map((i) => i.id)).toEqual(['o5', 'o3', 'o1', 'debt:d1', 'o2', 'o4'])
  })

  it('marks open items dated before today as overdue', () => {
    const items = buildCalendarItems(input())
    expect(items.find((i) => i.id === 'o5')!.isOverdue).toBe(true)
    expect(items.find((i) => i.id === 'o3')!.isOverdue).toBe(false)
  })

  it('carries each item in its own currency with the source link', () => {
    const debt = buildCalendarItems(input()).find((i) => i.kind === 'debt')!
    expect(debt).toMatchObject({ amount: '1500.0000', currency: 'MDL', sourceId: 'd1', accountId: 'a1' })
  })

  it('groups by day and filters an inclusive range', () => {
    const items = buildCalendarItems(input())
    expect(itemsInRange(items, '2026-10-11', '2026-10-13').map((i) => i.id)).toEqual(['o3', 'o1', 'debt:d1'])
    const days = groupByDay(items)
    expect([...days.keys()]).toEqual(['2026-10-05', '2026-10-11', '2026-10-12', '2026-10-13', '2026-10-25', '2026-10-26'])
  })
})

describe('totals by currency', () => {
  it('separates currencies, counts debts as outgoing and ignores transfers', () => {
    const totals = totalsByCurrency(buildCalendarItems(input()))
    expect(totals).toEqual([
      { currency: 'EUR', incoming: '0.0000', outgoing: '9.9900' },
      { currency: 'MDL', incoming: '20000.0000', outgoing: '10500.0000' },
    ])
  })
})

describe('due soon', () => {
  it('lists unpaid outflows from today through the alert window, never overdue or income', () => {
    expect(BILL_ALERT_DAYS).toBe(3)
    const soon = dueSoon(buildCalendarItems(input()), '2026-10-10')
    expect(soon.map((i) => i.id)).toEqual(['o3', 'o1', 'debt:d1'])
  })

  it('respects a custom window, inclusive of its last day', () => {
    const items = buildCalendarItems(input())
    expect(dueSoon(items, '2026-10-10', 1).map((i) => i.id)).toEqual(['o3'])
    expect(dueSoon(items, '2026-10-10', 0)).toEqual([])
  })
})

describe('month grid', () => {
  it('starts on Monday and pads to whole weeks', () => {
    // October 2026 starts on a Thursday.
    const weeks = monthGrid('2026-10')
    expect(weeks).toHaveLength(5)
    expect(weeks[0]!.map((c) => c.date)).toEqual([
      '2026-09-28', '2026-09-29', '2026-09-30', '2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04',
    ])
    expect(weeks[0]![2]!.inMonth).toBe(false)
    expect(weeks[0]![3]!.inMonth).toBe(true)
    expect(weeks.flat().filter((c) => c.inMonth)).toHaveLength(31)
  })

  it('handles February in leap and common years', () => {
    expect(monthGrid('2028-02').flat().filter((c) => c.inMonth)).toHaveLength(29)
    expect(monthGrid('2026-02').flat().filter((c) => c.inMonth)).toHaveLength(28)
    // February 2027 starts on a Monday: exactly four weeks.
    expect(monthGrid('2027-02')).toHaveLength(4)
  })

  it('shifts months across year boundaries', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
    expect(shiftMonth('2026-10', 0)).toBe('2026-10')
  })
})
