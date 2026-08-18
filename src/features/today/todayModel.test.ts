import { describe, expect, it } from 'vitest'
import type { AccountView } from '@/features/finance/model'
import type { BillItem } from '@/features/planning/useSafeToSpend'
import { currencyTotalsFor, obligationsFrom, OBLIGATIONS_LIMIT } from './todayModel'

const account = (
  over: Partial<AccountView> & Pick<AccountView, 'id' | 'currency' | 'balance'>,
): AccountView => ({
  name: 'Account',
  type: 'checking',
  initial_balance: '0',
  institution: null,
  include_in_net_worth: true,
  is_liability: false,
  available_for_spending: false,
  is_archived: false,
  overdraft_limit: null,
  ...over,
})

const bill = (over: Partial<BillItem> & Pick<BillItem, 'occurrenceId' | 'dueDate'>): BillItem => ({
  ruleId: 'rule',
  status: 'planned',
  categoryId: null,
  amount: '10.0000',
  currency: 'RON',
  merchant: null,
  ...over,
})

describe('currencyTotalsFor — exact, per-currency, never cross-currency', () => {
  it('keeps two currencies as two separate rows and never produces a combined total', () => {
    const totals = currencyTotalsFor([
      account({ id: 'a', currency: 'RON', balance: '100.0000', available_for_spending: true }),
      account({ id: 'b', currency: 'EUR', balance: '50.0000', available_for_spending: true }),
    ])

    expect(totals.map((t) => t.currency)).toEqual(['EUR', 'RON'])
    expect(totals.find((t) => t.currency === 'RON')?.netWorth).toBe('100.0000')
    expect(totals.find((t) => t.currency === 'EUR')?.netWorth).toBe('50.0000')
    // 150 would only exist if the two currencies had been added together.
    expect(totals.some((t) => t.netWorth === '150.0000')).toBe(false)
  })

  it('is sorted by currency code, so render order never depends on account order', () => {
    const one = currencyTotalsFor([
      account({ id: 'a', currency: 'USD', balance: '1.0000' }),
      account({ id: 'b', currency: 'EUR', balance: '1.0000' }),
      account({ id: 'c', currency: 'RON', balance: '1.0000' }),
    ])
    const other = currencyTotalsFor([
      account({ id: 'c', currency: 'RON', balance: '1.0000' }),
      account({ id: 'a', currency: 'USD', balance: '1.0000' }),
      account({ id: 'b', currency: 'EUR', balance: '1.0000' }),
    ])
    expect(one.map((t) => t.currency)).toEqual(['EUR', 'RON', 'USD'])
    expect(other).toEqual(one)
  })

  it('subtracts a liability from net worth (its balance is signed) and never counts it as available', () => {
    const [row] = currencyTotalsFor([
      account({ id: 'a', currency: 'RON', balance: '1000.0000', available_for_spending: true }),
      account({ id: 'card', currency: 'RON', balance: '-250.0000', type: 'card', is_liability: true }),
    ])
    expect(row!.netWorth).toBe('750.0000')
    expect(row!.available).toBe('1000.0000')
    expect(row!.availableAccounts).toBe(1)
  })

  it('excludes archived accounts from both totals', () => {
    const [row] = currencyTotalsFor([
      account({ id: 'a', currency: 'RON', balance: '100.0000', available_for_spending: true }),
      account({ id: 'b', currency: 'RON', balance: '999.0000', available_for_spending: true, is_archived: true }),
    ])
    expect(row!.netWorth).toBe('100.0000')
    expect(row!.available).toBe('100.0000')
  })

  it('omits a currency entirely when none of its accounts takes part in either total', () => {
    const totals = currencyTotalsFor([
      account({ id: 'a', currency: 'RON', balance: '100.0000', include_in_net_worth: true }),
      account({ id: 'b', currency: 'USD', balance: '9.0000', include_in_net_worth: false }),
    ])
    expect(totals.map((t) => t.currency)).toEqual(['RON'])
  })

  it('is exact at 4 decimals (BigInt), never a float sum', () => {
    const [row] = currencyTotalsFor([
      account({ id: 'a', currency: 'RON', balance: '0.1000' }),
      account({ id: 'b', currency: 'RON', balance: '0.2000' }),
    ])
    expect(row!.netWorth).toBe('0.3000')
  })
})

describe('obligationsFrom — deterministic order, explicit limit', () => {
  it('orders by due date, then by occurrence id, regardless of input order', () => {
    const slice = obligationsFrom(
      [
        bill({ occurrenceId: 'b', dueDate: '2026-08-20' }),
        bill({ occurrenceId: 'a', dueDate: '2026-08-20' }),
        bill({ occurrenceId: 'c', dueDate: '2026-08-19' }),
      ],
      10,
    )
    expect(slice.items.map((i) => i.id)).toEqual(['c', 'a', 'b'])
  })

  it('caps the list at the limit and reports the untruncated total', () => {
    const bills = Array.from({ length: OBLIGATIONS_LIMIT + 3 }, (_, i) =>
      bill({ occurrenceId: `occ-${i}`, dueDate: `2026-08-${String(10 + i).padStart(2, '0')}` }),
    )
    const slice = obligationsFrom(bills)
    expect(slice.items).toHaveLength(OBLIGATIONS_LIMIT)
    expect(slice.total).toBe(OBLIGATIONS_LIMIT + 3)
    expect(slice.truncated).toBe(true)
  })

  it('does not report truncation when everything fits', () => {
    const slice = obligationsFrom([bill({ occurrenceId: 'a', dueDate: '2026-08-20' })])
    expect(slice.truncated).toBe(false)
    expect(slice.total).toBe(1)
  })

  it('marks overdue strictly from the occurrence status the domain already computed', () => {
    const slice = obligationsFrom([
      bill({ occurrenceId: 'a', dueDate: '2026-08-01', status: 'overdue' }),
      bill({ occurrenceId: 'b', dueDate: '2026-08-30', status: 'planned' }),
    ])
    expect(slice.items.map((i) => i.isOverdue)).toEqual([true, false])
  })

  it('preserves each obligation currency as-is (no conversion, no common currency)', () => {
    const slice = obligationsFrom([
      bill({ occurrenceId: 'a', dueDate: '2026-08-20', amount: '10.0000', currency: 'RON' }),
      bill({ occurrenceId: 'b', dueDate: '2026-08-21', amount: '5.0000', currency: 'EUR' }),
    ])
    expect(slice.items.map((i) => i.currency)).toEqual(['RON', 'EUR'])
  })

  it('never mutates the input array', () => {
    const bills = [
      bill({ occurrenceId: 'b', dueDate: '2026-08-20' }),
      bill({ occurrenceId: 'a', dueDate: '2026-08-19' }),
    ]
    obligationsFrom(bills)
    expect(bills.map((b) => b.occurrenceId)).toEqual(['b', 'a'])
  })
})
