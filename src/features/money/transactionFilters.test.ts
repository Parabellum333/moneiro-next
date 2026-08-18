import { describe, expect, it } from 'vitest'
import type { TransactionView } from '@/features/finance/model'
import {
  activeFilterCount,
  currenciesIn,
  EMPTY_FILTERS,
  filterTransactions,
  hasActiveFilters,
  searchKey,
  typesIn,
  UNCATEGORIZED,
} from './transactionFilters'

const txn = (
  over: Partial<TransactionView> & Pick<TransactionView, 'id'>,
): TransactionView => ({
  type: 'expense',
  status: 'cleared',
  source: 'manual',
  account_id: 'acc-1',
  category_id: 'cat-1',
  amount: '10.0000',
  currency: 'RON',
  to_account_id: null,
  to_amount: null,
  to_currency: null,
  merchant: 'Kaufland',
  description: null,
  occurred_at: '2026-08-18',
  base_amount: '10.0000',
  is_archived: false,
  ...over,
})

const where = (
  txns: TransactionView[],
  over: Partial<typeof EMPTY_FILTERS>,
): string[] => filterTransactions(txns, { ...EMPTY_FILTERS, ...over }).map((t) => t.id)

describe('searchKey — diacritic and case insensitive', () => {
  it('folds Romanian diacritics so "alimentatie" finds "Alimentație"', () => {
    expect(searchKey('Alimentație')).toBe('alimentatie')
    expect(searchKey('ȘTEFAN')).toBe('stefan')
    expect(searchKey('Kaufland')).toBe('kaufland')
  })
})

describe('filterTransactions — no filters', () => {
  it('returns everything, in the exact order it was given', () => {
    const rows = [txn({ id: 'a' }), txn({ id: 'b' }), txn({ id: 'c' })]
    expect(filterTransactions(rows, EMPTY_FILTERS).map((t) => t.id)).toEqual(['a', 'b', 'c'])
  })

  it('never mutates or re-sorts the input', () => {
    const rows = [txn({ id: 'b', occurred_at: '2026-01-01' }), txn({ id: 'a', occurred_at: '2026-12-31' })]
    filterTransactions(rows, { ...EMPTY_FILTERS, text: 'kauf' })
    expect(rows.map((t) => t.id)).toEqual(['b', 'a'])
  })
})

describe('filterTransactions — text', () => {
  const rows = [
    txn({ id: 'merchant', merchant: 'Kaufland', description: null }),
    txn({ id: 'description', merchant: null, description: 'Cadou aniversare' }),
    txn({ id: 'diacritics', merchant: 'Alimentație zilnică', description: null }),
    txn({ id: 'neither', merchant: 'Lidl', description: 'Weekly shop' }),
  ]

  it('matches the merchant', () => {
    expect(where(rows, { text: 'kauf' })).toEqual(['merchant'])
  })

  it('matches the description too', () => {
    expect(where(rows, { text: 'aniversare' })).toEqual(['description'])
  })

  it('ignores case and diacritics in both the needle and the value', () => {
    expect(where(rows, { text: 'ALIMENTATIE' })).toEqual(['diacritics'])
    expect(where(rows, { text: 'zilnică' })).toEqual(['diacritics'])
  })

  it('treats a whitespace-only term as no filter at all', () => {
    expect(where(rows, { text: '   ' })).toHaveLength(rows.length)
  })

  it('returns nothing when nothing matches — never falls back to everything', () => {
    expect(where(rows, { text: 'zzzz' })).toEqual([])
  })
})

describe('filterTransactions — account', () => {
  const rows = [
    txn({ id: 'from', account_id: 'acc-1' }),
    txn({ id: 'other', account_id: 'acc-2' }),
    txn({ id: 'transfer', type: 'transfer', account_id: 'acc-2', to_account_id: 'acc-1' }),
  ]

  it('matches the owning account', () => {
    expect(where(rows, { accountId: 'acc-1' }).sort()).toEqual(['from', 'transfer'])
  })

  it('finds a transfer from EITHER of its two accounts', () => {
    expect(where(rows, { accountId: 'acc-2' }).sort()).toEqual(['other', 'transfer'])
  })
})

describe('filterTransactions — category', () => {
  const rows = [
    txn({ id: 'groceries', category_id: 'cat-1' }),
    txn({ id: 'transport', category_id: 'cat-2' }),
    txn({ id: 'none', category_id: null }),
  ]

  it('matches an exact category', () => {
    expect(where(rows, { categoryId: 'cat-2' })).toEqual(['transport'])
  })

  it('has a real, distinct "without a category" choice', () => {
    expect(where(rows, { categoryId: UNCATEGORIZED })).toEqual(['none'])
  })
})

describe('filterTransactions — type', () => {
  const rows = [
    txn({ id: 'expense', type: 'expense' }),
    txn({ id: 'income', type: 'income' }),
    txn({ id: 'transfer', type: 'transfer' }),
    txn({ id: 'adjustment', type: 'adjustment' }),
  ]

  it.each(['expense', 'income', 'transfer', 'adjustment'] as const)('matches %s', (type) => {
    expect(where(rows, { type })).toEqual([type])
  })
})

describe('filterTransactions — currency', () => {
  const rows = [
    txn({ id: 'ron', currency: 'RON' }),
    txn({ id: 'eur', currency: 'EUR' }),
    txn({ id: 'cross', type: 'transfer', currency: 'RON', to_currency: 'EUR' }),
  ]

  it('matches a single-currency row', () => {
    expect(where(rows, { currency: 'RON' }).sort()).toEqual(['cross', 'ron'])
  })

  it('finds a cross-currency transfer from EITHER of its currencies, converting nothing', () => {
    expect(where(rows, { currency: 'EUR' }).sort()).toEqual(['cross', 'eur'])
  })
})

describe('filterTransactions — date range', () => {
  const rows = [
    txn({ id: 'jan', occurred_at: '2026-01-15' }),
    txn({ id: 'jun', occurred_at: '2026-06-15' }),
    txn({ id: 'dec', occurred_at: '2026-12-15' }),
  ]

  it('applies an open-ended lower bound', () => {
    expect(where(rows, { from: '2026-06-01' })).toEqual(['jun', 'dec'])
  })

  it('applies an open-ended upper bound', () => {
    expect(where(rows, { to: '2026-06-30' })).toEqual(['jan', 'jun'])
  })

  it('is inclusive on both ends', () => {
    expect(where(rows, { from: '2026-06-15', to: '2026-06-15' })).toEqual(['jun'])
  })

  it('compares the stored ISO day as-is, so no timezone can shift a row in or out', () => {
    // A row exactly on the boundary stays on its stored side no matter what
    // the machine's zone is.
    const original = process.env.TZ
    const results = new Set<string>()
    for (const zone of ['UTC', 'Pacific/Kiritimati', 'Pacific/Midway']) {
      process.env.TZ = zone
      results.add(where(rows, { from: '2026-06-15', to: '2026-06-15' }).join(','))
    }
    process.env.TZ = original
    expect([...results]).toEqual(['jun'])
  })
})

describe('filterTransactions — combinations', () => {
  const rows = [
    txn({ id: 'match', merchant: 'Kaufland', account_id: 'acc-1', type: 'expense', currency: 'RON', occurred_at: '2026-08-10' }),
    txn({ id: 'wrong-account', merchant: 'Kaufland', account_id: 'acc-2', type: 'expense', currency: 'RON', occurred_at: '2026-08-10' }),
    txn({ id: 'wrong-type', merchant: 'Kaufland', account_id: 'acc-1', type: 'income', currency: 'RON', occurred_at: '2026-08-10' }),
    txn({ id: 'out-of-range', merchant: 'Kaufland', account_id: 'acc-1', type: 'expense', currency: 'RON', occurred_at: '2026-01-10' }),
  ]

  it('ANDs every active filter together', () => {
    expect(
      where(rows, {
        text: 'kaufland',
        accountId: 'acc-1',
        type: 'expense',
        currency: 'RON',
        from: '2026-08-01',
        to: '2026-08-31',
      }),
    ).toEqual(['match'])
  })

  it('yields an empty result rather than a partial match when the combination excludes everything', () => {
    expect(where(rows, { accountId: 'acc-1', type: 'transfer' })).toEqual([])
  })
})

describe('filter state helpers', () => {
  it('reports no active filters for the empty state', () => {
    expect(hasActiveFilters(EMPTY_FILTERS)).toBe(false)
    expect(activeFilterCount(EMPTY_FILTERS)).toBe(0)
  })

  it('counts each non-blank field once', () => {
    expect(activeFilterCount({ ...EMPTY_FILTERS, text: 'a', accountId: 'acc-1' })).toBe(2)
    expect(hasActiveFilters({ ...EMPTY_FILTERS, currency: 'EUR' })).toBe(true)
  })

  it('does not count a whitespace-only search term as an active filter', () => {
    expect(activeFilterCount({ ...EMPTY_FILTERS, text: '   ' })).toBe(0)
  })
})

describe('filter option sources', () => {
  const rows = [
    txn({ id: 'a', currency: 'RON', type: 'expense' }),
    txn({ id: 'b', currency: 'EUR', type: 'income' }),
    txn({ id: 'c', type: 'transfer', currency: 'RON', to_currency: 'USD' }),
  ]

  it('lists every currency present, including both legs of a transfer, sorted', () => {
    expect(currenciesIn(rows)).toEqual(['EUR', 'RON', 'USD'])
  })

  it('lists only the types actually present, in domain order', () => {
    expect(typesIn(rows)).toEqual(['expense', 'income', 'transfer'])
  })

  it('returns nothing for an empty page rather than inventing options', () => {
    expect(currenciesIn([])).toEqual([])
    expect(typesIn([])).toEqual([])
  })
})
