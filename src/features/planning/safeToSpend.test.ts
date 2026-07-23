import { describe, expect, it } from 'vitest'
import { computeSafeToSpend, plannedContributionsFor } from './safeToSpend'
import type { SafeToSpendInput } from './safeToSpend'

const base: SafeToSpendInput = {
  baseCurrency: 'RON',
  today: '2026-07-10',
  accounts: [],
  nextIncomeDueDate: '2026-07-31',
  budgetReserves: [],
  recurringBills: [],
  scheduledDebtPayments: [],
}

const acct = (over: Partial<SafeToSpendInput['accounts'][number]>) => ({
  currency: 'RON',
  balance: '0',
  is_liability: false,
  is_archived: false,
  available_for_spending: true,
  ...over,
})

describe('computeSafeToSpend', () => {
  it('sums only eligible base-currency asset accounts', () => {
    const r = computeSafeToSpend({
      ...base,
      accounts: [
        acct({ balance: '1000' }),
        acct({ balance: '500', available_for_spending: false }), // not spendable
        acct({ balance: '999', is_archived: true }), // archived
        acct({ balance: '-200', is_liability: true, available_for_spending: false }), // liability
      ],
    })
    expect(r.availableBalance).toBe('1000.0000')
    expect(r.safeToSpend).toBe('1000.0000')
  })

  it('excludes a liability account and a foreign account (with a warning)', () => {
    const r = computeSafeToSpend({
      ...base,
      accounts: [
        acct({ balance: '1000' }),
        acct({ balance: '300', currency: 'EUR' }), // foreign → excluded + warning
        acct({ balance: '-500', is_liability: true, available_for_spending: false }),
      ],
    })
    expect(r.availableBalance).toBe('1000.0000')
    expect(r.exclusions).toContainEqual({ reason: 'foreign_account', currency: 'EUR', count: 1 })
  })

  it('includes savings only when the user enabled available_for_spending', () => {
    const off = computeSafeToSpend({
      ...base,
      accounts: [acct({ balance: '800', available_for_spending: false })],
    })
    expect(off.availableBalance).toBe('0.0000')
    const on = computeSafeToSpend({
      ...base,
      accounts: [acct({ balance: '800', available_for_spending: true })],
    })
    expect(on.availableBalance).toBe('800.0000')
  })

  it('reserves remaining budget without double-counting pending', () => {
    // Balance already reflects 100 cleared + 50 pending spent; reserve is the
    // remaining 350 only, so the budget impact is exactly the 500 planned.
    const r = computeSafeToSpend({
      ...base,
      accounts: [acct({ balance: '1000' })],
      budgetReserves: [
        { category_id: 'c1', month: '2026-07-01', planned: '500', spent_cleared: '100', spent_pending: '50' },
      ],
    })
    expect(r.budgetReserved).toBe('350.0000')
    expect(r.safeToSpend).toBe('650.0000')
  })

  it('a bill fully covered by its budget reserve subtracts nothing extra', () => {
    const r = computeSafeToSpend({
      ...base,
      accounts: [acct({ balance: '1000' })],
      budgetReserves: [
        { category_id: 'c1', month: '2026-07-01', planned: '300', spent_cleared: '0', spent_pending: '0' },
      ],
      recurringBills: [
        { category_id: 'c1', due_date: '2026-07-20', amount: '200', currency: 'RON' },
      ],
    })
    // reserved 300; bill 200 <= 300 → 0 extra. safe = 1000 - 300.
    expect(r.budgetReserved).toBe('300.0000')
    expect(r.billsUncovered).toBe('0.0000')
    expect(r.safeToSpend).toBe('700.0000')
  })

  it('a bill exceeding its reserve subtracts only the excess', () => {
    const r = computeSafeToSpend({
      ...base,
      accounts: [acct({ balance: '1000' })],
      budgetReserves: [
        { category_id: 'c1', month: '2026-07-01', planned: '100', spent_cleared: '0', spent_pending: '0' },
      ],
      recurringBills: [
        { category_id: 'c1', due_date: '2026-07-20', amount: '250', currency: 'RON' },
      ],
    })
    // reserved 100; bill 250 → extra 150. safe = 1000 - 100 - 150.
    expect(r.billsUncovered).toBe('150.0000')
    expect(r.safeToSpend).toBe('750.0000')
  })

  it('subtracts a bill without a category in full', () => {
    const r = computeSafeToSpend({
      ...base,
      accounts: [acct({ balance: '1000' })],
      recurringBills: [
        { category_id: null, due_date: '2026-07-20', amount: '120', currency: 'RON' },
      ],
    })
    expect(r.billsUncovered).toBe('120.0000')
    expect(r.safeToSpend).toBe('880.0000')
  })

  it('treats an overdue bill as an obligation', () => {
    const r = computeSafeToSpend({
      ...base,
      accounts: [acct({ balance: '1000' })],
      recurringBills: [
        { category_id: null, due_date: '2026-07-01', amount: '90', currency: 'RON' }, // before today
      ],
    })
    expect(r.billsUncovered).toBe('90.0000')
  })

  it('excludes a foreign-currency bill with a warning', () => {
    const r = computeSafeToSpend({
      ...base,
      accounts: [acct({ balance: '1000' })],
      recurringBills: [
        { category_id: null, due_date: '2026-07-20', amount: '50', currency: 'EUR' },
      ],
    })
    expect(r.billsUncovered).toBe('0.0000')
    expect(r.exclusions).toContainEqual({ reason: 'foreign_bill', currency: 'EUR', count: 1 })
  })

  it('falls back to a 30-day horizon when there is no upcoming income', () => {
    const r = computeSafeToSpend({ ...base, nextIncomeDueDate: null, accounts: [acct({ balance: '10' })] })
    expect(r.usedThirtyDayFallback).toBe(true)
    expect(r.horizonEnd).toBe('2026-08-09') // 2026-07-10 + 30 days
  })

  it('clamps a negative result to 0 and reports the deficit separately', () => {
    const r = computeSafeToSpend({
      ...base,
      accounts: [acct({ balance: '100' })],
      recurringBills: [
        { category_id: null, due_date: '2026-07-20', amount: '250', currency: 'RON' },
      ],
    })
    expect(r.safeToSpend).toBe('0.0000')
    expect(r.deficit).toBe('150.0000')
  })

  it('subtracts a scheduled debt instalment due within the horizon', () => {
    const r = computeSafeToSpend({
      ...base,
      accounts: [acct({ balance: '1000' })],
      scheduledDebtPayments: [{ due_date: '2026-07-20', amount: '300', currency: 'RON' }],
    })
    expect(r.debtPaymentsDue).toBe('300.0000')
    expect(r.safeToSpend).toBe('700.0000')
  })

  it('ignores a debt instalment due after the horizon (no double count later)', () => {
    const r = computeSafeToSpend({
      ...base,
      nextIncomeDueDate: '2026-07-31',
      accounts: [acct({ balance: '1000' })],
      scheduledDebtPayments: [{ due_date: '2026-09-15', amount: '300', currency: 'RON' }],
    })
    expect(r.debtPaymentsDue).toBe('0.0000')
    expect(r.safeToSpend).toBe('1000.0000')
  })

  it('excludes a foreign-currency debt instalment with a warning', () => {
    const r = computeSafeToSpend({
      ...base,
      accounts: [acct({ balance: '1000' })],
      scheduledDebtPayments: [{ due_date: '2026-07-20', amount: '80', currency: 'EUR' }],
    })
    expect(r.debtPaymentsDue).toBe('0.0000')
    expect(r.exclusions).toContainEqual({ reason: 'foreign_debt', currency: 'EUR', count: 1 })
  })

  it('counts a debt instalment on top of bills without double counting', () => {
    const r = computeSafeToSpend({
      ...base,
      accounts: [acct({ balance: '1000' })],
      recurringBills: [{ category_id: null, due_date: '2026-07-18', amount: '100', currency: 'RON' }],
      scheduledDebtPayments: [{ due_date: '2026-07-20', amount: '200', currency: 'RON' }],
    })
    // 1000 - 100 (bill) - 200 (instalment) = 700.
    expect(r.billsUncovered).toBe('100.0000')
    expect(r.debtPaymentsDue).toBe('200.0000')
    expect(r.safeToSpend).toBe('700.0000')
  })

  it('only reserves budgets and counts bills within the horizon', () => {
    const r = computeSafeToSpend({
      ...base,
      today: '2026-07-10',
      nextIncomeDueDate: '2026-07-31', // horizon within July
      accounts: [acct({ balance: '1000' })],
      budgetReserves: [
        { category_id: 'c1', month: '2026-08-01', planned: '500', spent_cleared: '0', spent_pending: '0' }, // out of range
      ],
      recurringBills: [
        { category_id: null, due_date: '2026-08-15', amount: '200', currency: 'RON' }, // after horizon
      ],
    })
    expect(r.budgetReserved).toBe('0.0000')
    expect(r.billsUncovered).toBe('0.0000')
    expect(r.safeToSpend).toBe('1000.0000')
  })
})

describe('computeSafeToSpend — goal reservations & contributions (3C.4)', () => {
  it('subtracts a virtual reservation from spendable money', () => {
    const r = computeSafeToSpend({
      ...base,
      accounts: [acct({ id: 'a1', balance: '1000' })],
      virtualReserves: [{ account_id: 'a1', currency: 'RON', amount: '300' }],
    })
    expect(r.goalReserved).toBe('300.0000')
    expect(r.safeToSpend).toBe('700.0000')
    expect(r.reservationsUncovered).toBe('0.0000')
  })

  it('never lets a reservation push safe-to-spend below zero; surfaces the shortfall', () => {
    const r = computeSafeToSpend({
      ...base,
      accounts: [acct({ id: 'a1', balance: '200' })],
      virtualReserves: [{ account_id: 'a1', currency: 'RON', amount: '500' }],
    })
    expect(r.goalReserved).toBe('200.0000') // capped at the balance
    expect(r.safeToSpend).toBe('0.0000')
    expect(r.reservationsUncovered).toBe('300.0000') // 500 − 200
  })

  it('subtracts planned contributions within the horizon', () => {
    const r = computeSafeToSpend({
      ...base,
      accounts: [acct({ id: 'a1', balance: '1000' })],
      plannedContributions: [
        { due_date: '2026-07-20', amount: '150', currency: 'RON' }, // in horizon
        { due_date: '2026-09-01', amount: '999', currency: 'RON' }, // after horizon
      ],
    })
    expect(r.plannedContributions).toBe('150.0000')
    expect(r.safeToSpend).toBe('850.0000')
  })

  it('does not double count: a reservation and a contribution are both subtracted', () => {
    const r = computeSafeToSpend({
      ...base,
      accounts: [acct({ id: 'a1', balance: '1000' })],
      virtualReserves: [{ account_id: 'a1', currency: 'RON', amount: '200' }],
      plannedContributions: [{ due_date: '2026-07-20', amount: '100', currency: 'RON' }],
    })
    expect(r.safeToSpend).toBe('700.0000') // 1000 − 200 − 100
  })

  it('a dedicated (not-spendable) account is excluded and its balance never counts', () => {
    const r = computeSafeToSpend({
      ...base,
      accounts: [
        acct({ id: 'a1', balance: '1000' }),
        acct({ id: 'ded', balance: '5000', available_for_spending: false }),
      ],
    })
    expect(r.availableBalance).toBe('1000.0000')
  })

  it('warns about a foreign-currency reservation instead of subtracting it', () => {
    const r = computeSafeToSpend({
      ...base,
      accounts: [acct({ id: 'a1', balance: '1000' })],
      virtualReserves: [{ account_id: 'a1', currency: 'EUR', amount: '100' }],
    })
    expect(r.goalReserved).toBe('0.0000')
    expect(r.exclusions).toContainEqual({ reason: 'foreign_reserve', currency: 'EUR', count: 1 })
  })
})

describe('plannedContributionsFor', () => {
  const rules = [
    { id: 'r1', kind: 'transfer', amount: '200', currency: 'RON', include_in_safe_to_spend: true },
    { id: 'r2', kind: 'transfer', amount: '999', currency: 'RON', include_in_safe_to_spend: false },
    { id: 'r3', kind: 'expense', amount: '50', currency: 'RON', include_in_safe_to_spend: true },
  ]

  it('includes only flagged transfer occurrences within the horizon', () => {
    const out = plannedContributionsFor(
      rules,
      [
        { rule_id: 'r1', due_date: '2026-07-20' }, // flagged transfer, in horizon
        { rule_id: 'r2', due_date: '2026-07-20' }, // transfer but not flagged
        { rule_id: 'r3', due_date: '2026-07-20' }, // flagged but not a transfer
        { rule_id: 'r1', due_date: '2026-09-01' }, // after horizon
      ],
      '2026-07-31',
    )
    expect(out).toEqual([{ due_date: '2026-07-20', amount: '200', currency: 'RON' }])
  })

  it('does not double count: a paid occurrence is not in the open set', () => {
    // Only open occurrences are passed in; a paid one simply is not here.
    const out = plannedContributionsFor(rules, [], '2026-07-31')
    expect(out).toEqual([])
  })
})
