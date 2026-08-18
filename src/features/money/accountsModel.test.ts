import { describe, expect, it } from 'vitest'
import type { AccountView } from '@/features/finance/model'
import { displayBalanceFor, totalsByCurrency } from './accountsModel'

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

describe('displayBalanceFor', () => {
  it('shows an asset balance unchanged', () => {
    expect(displayBalanceFor(account({ id: 'a', currency: 'RON', balance: '1500.0000' }))).toBe('1500.0000')
  })

  it('shows the owed magnitude for a liability, never the negative sign', () => {
    const card = account({ id: 'c', currency: 'RON', balance: '-250.5000', is_liability: true, type: 'card' })
    expect(displayBalanceFor(card)).toBe('250.5000')
  })

  it('leaves an already-positive liability balance alone (overpaid card)', () => {
    const card = account({ id: 'c', currency: 'RON', balance: '40.0000', is_liability: true, type: 'card' })
    expect(displayBalanceFor(card)).toBe('40.0000')
  })

  it('is exact at 4 decimals — never a float round-trip', () => {
    const card = account({ id: 'c', currency: 'RON', balance: '-0.3000', is_liability: true, type: 'card' })
    expect(displayBalanceFor(card)).toBe('0.3000')
  })
})

describe('totalsByCurrency', () => {
  it('keeps each currency separate and never produces a combined total', () => {
    const totals = totalsByCurrency([
      account({ id: 'a', currency: 'RON', balance: '100.0000' }),
      account({ id: 'b', currency: 'EUR', balance: '50.0000' }),
    ])
    expect(totals.map((t) => t.currency)).toEqual(['EUR', 'RON'])
    expect(totals.find((t) => t.currency === 'RON')?.netWorth).toBe('100.0000')
    expect(totals.some((t) => t.netWorth === '150.0000')).toBe(false)
  })

  it('is sorted by currency code regardless of input order', () => {
    const a = totalsByCurrency([
      account({ id: '1', currency: 'USD', balance: '1.0000' }),
      account({ id: '2', currency: 'EUR', balance: '1.0000' }),
    ])
    const b = totalsByCurrency([
      account({ id: '2', currency: 'EUR', balance: '1.0000' }),
      account({ id: '1', currency: 'USD', balance: '1.0000' }),
    ])
    expect(a.map((t) => t.currency)).toEqual(['EUR', 'USD'])
    expect(b).toEqual(a)
  })

  it('subtracts a liability via its signed balance', () => {
    const [row] = totalsByCurrency([
      account({ id: 'a', currency: 'RON', balance: '1000.0000' }),
      account({ id: 'c', currency: 'RON', balance: '-250.0000', is_liability: true, type: 'card' }),
    ])
    expect(row!.netWorth).toBe('750.0000')
    expect(row!.accounts).toBe(2)
  })

  it('excludes archived accounts and accounts opted out of net worth', () => {
    const [row] = totalsByCurrency([
      account({ id: 'a', currency: 'RON', balance: '100.0000' }),
      account({ id: 'b', currency: 'RON', balance: '900.0000', is_archived: true }),
      account({ id: 'c', currency: 'RON', balance: '900.0000', include_in_net_worth: false }),
    ])
    expect(row!.netWorth).toBe('100.0000')
    expect(row!.accounts).toBe(1)
  })

  it('omits a currency with no qualifying account rather than showing a zero', () => {
    const totals = totalsByCurrency([
      account({ id: 'a', currency: 'RON', balance: '100.0000' }),
      account({ id: 'b', currency: 'USD', balance: '9.0000', include_in_net_worth: false }),
    ])
    expect(totals.map((t) => t.currency)).toEqual(['RON'])
  })

  it('returns nothing for an empty account list', () => {
    expect(totalsByCurrency([])).toEqual([])
  })
})
