import { describe, expect, it } from 'vitest'
import type { TransactionView } from '@/features/finance/model'
import {
  activeFilterCount,
  EMPTY_FILTERS,
  filterByText,
  hasActiveFilters,
  hasStructuralFilters,
  hasTextFilter,
  isInvalidDateRange,
  searchKey,
  structuralFiltersOf,
  TRANSACTION_TYPE_OPTIONS,
  UNCATEGORIZED,
} from './transactionFilters'

/**
 * Gate 9b-e-e-b split this module in two, and the tests follow the split.
 *
 * The six STRUCTURAL filters are no longer applied here at all — they are
 * applied by `list_transactions_page` and proved against real PostgreSQL in
 * `supabase/tests/transactions_keyset_pagination.test.sql`, where the question
 * "does an empty result mean empty?" can actually be answered. What is tested
 * here is the projection onto those six parameters, and the one filter that
 * genuinely still runs in the browser: text.
 */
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

describe('searchKey — diacritic and case insensitive', () => {
  it('strips diacritics', () => {
    expect(searchKey('Alimentație')).toBe('alimentatie')
    expect(searchKey('Împrumut')).toBe('imprumut')
    expect(searchKey('Ștefan')).toBe('stefan')
  })

  it('lowercases', () => {
    expect(searchKey('KAUFLAND')).toBe('kaufland')
  })

  it('is idempotent', () => {
    expect(searchKey(searchKey('Alimentație'))).toBe('alimentatie')
  })
})

describe('filterByText — the ONLY filter still applied in the browser', () => {
  const rows = [
    txn({ id: 'a', merchant: 'Kaufland' }),
    txn({ id: 'b', merchant: 'Alimentație zilnică' }),
    txn({ id: 'c', merchant: null, description: 'Chirie august' }),
    txn({ id: 'd', merchant: null, description: null }),
  ]
  const ids = (text: string) => filterByText(rows, text).map((t) => t.id)

  it('returns everything for an empty term', () => {
    expect(ids('')).toEqual(['a', 'b', 'c', 'd'])
    expect(ids('   ')).toEqual(['a', 'b', 'c', 'd'])
  })

  it('matches the merchant, case- and diacritic-insensitively', () => {
    expect(ids('kaufland')).toEqual(['a'])
    expect(ids('alimentatie')).toEqual(['b'])
    expect(ids('ALIMENTAȚIE')).toEqual(['b'])
  })

  it('matches the description too', () => {
    expect(ids('chirie')).toEqual(['c'])
  })

  it('matches a substring, not only a prefix', () => {
    expect(ids('land')).toEqual(['a'])
  })

  it('tolerates rows with neither field', () => {
    expect(ids('anything')).toEqual([])
  })

  it('preserves the order the query returned', () => {
    expect(filterByText(rows, 'a').map((t) => t.id)).toEqual(['a', 'b', 'c'])
  })

  it('does NOT apply any structural filter', () => {
    // The whole point of the split: this function must not look at account,
    // category, type, currency or dates, whatever the caller passes.
    const other = [txn({ id: 'x', account_id: 'acc-9', type: 'income', currency: 'EUR' })]
    expect(filterByText(other, '').map((t) => t.id)).toEqual(['x'])
  })
})

describe('structuralFiltersOf — the projection onto the six database filters', () => {
  it('maps an empty state to all-null', () => {
    expect(structuralFiltersOf(EMPTY_FILTERS)).toEqual({
      accountId: null,
      categoryId: null,
      withoutCategory: false,
      type: null,
      currency: null,
      from: null,
      to: null,
    })
  })

  it('never carries the text filter into the query', () => {
    const s = structuralFiltersOf({ ...EMPTY_FILTERS, text: 'kaufland' })
    expect(Object.values(s).every((v) => v === null || v === false)).toBe(true)
    expect('text' in s).toBe(false)
  })

  it('turns the uncategorized sentinel into its own boolean', () => {
    const s = structuralFiltersOf({ ...EMPTY_FILTERS, categoryId: UNCATEGORIZED })
    expect(s.categoryId).toBeNull()
    expect(s.withoutCategory).toBe(true)
  })

  it('keeps a real category id as an id', () => {
    const s = structuralFiltersOf({ ...EMPTY_FILTERS, categoryId: 'cat-7' })
    expect(s.categoryId).toBe('cat-7')
    expect(s.withoutCategory).toBe(false)
  })

  it('trims and blanks', () => {
    const s = structuralFiltersOf({ ...EMPTY_FILTERS, accountId: '  ', currency: ' EUR ' })
    expect(s.accountId).toBeNull()
    expect(s.currency).toBe('EUR')
  })

  it('passes every other filter through', () => {
    const s = structuralFiltersOf({
      text: 'ignored',
      accountId: 'acc-1',
      categoryId: 'cat-1',
      type: 'transfer',
      currency: 'EUR',
      from: '2026-01-01',
      to: '2026-12-31',
    })
    expect(s).toEqual({
      accountId: 'acc-1',
      categoryId: 'cat-1',
      withoutCategory: false,
      type: 'transfer',
      currency: 'EUR',
      from: '2026-01-01',
      to: '2026-12-31',
    })
  })
})

describe('which filters are active', () => {
  it('separates structural from text', () => {
    const textOnly = { ...EMPTY_FILTERS, text: 'k' }
    expect(hasStructuralFilters(textOnly)).toBe(false)
    expect(hasTextFilter(textOnly)).toBe(true)

    const structuralOnly = { ...EMPTY_FILTERS, type: 'income' as const }
    expect(hasStructuralFilters(structuralOnly)).toBe(true)
    expect(hasTextFilter(structuralOnly)).toBe(false)
  })

  it('counts every active filter', () => {
    expect(activeFilterCount(EMPTY_FILTERS)).toBe(0)
    expect(activeFilterCount({ ...EMPTY_FILTERS, text: 'k', type: 'income' })).toBe(2)
    expect(hasActiveFilters(EMPTY_FILTERS)).toBe(false)
    expect(hasActiveFilters({ ...EMPTY_FILTERS, from: '2026-01-01' })).toBe(true)
  })

  it('treats the uncategorized sentinel as a structural filter', () => {
    expect(hasStructuralFilters({ ...EMPTY_FILTERS, categoryId: UNCATEGORIZED })).toBe(true)
  })
})

describe('isInvalidDateRange', () => {
  it('accepts an open or ordered range', () => {
    expect(isInvalidDateRange(EMPTY_FILTERS)).toBe(false)
    expect(isInvalidDateRange({ ...EMPTY_FILTERS, from: '2026-01-01' })).toBe(false)
    expect(isInvalidDateRange({ ...EMPTY_FILTERS, to: '2026-01-01' })).toBe(false)
    expect(isInvalidDateRange({ ...EMPTY_FILTERS, from: '2026-01-01', to: '2026-01-01' })).toBe(false)
  })

  it('rejects an inverted range', () => {
    expect(isInvalidDateRange({ ...EMPTY_FILTERS, from: '2026-02-01', to: '2026-01-01' })).toBe(true)
  })
})

describe('TRANSACTION_TYPE_OPTIONS — static, never derived from loaded rows', () => {
  it('is exactly the four types the domain defines', () => {
    expect([...TRANSACTION_TYPE_OPTIONS]).toEqual(['expense', 'income', 'transfer', 'adjustment'])
  })

  it('does not change with the data on screen', () => {
    // The old `typesIn(transactions)` would have returned one entry here. A
    // type present only in unloaded history must still be selectable.
    expect(TRANSACTION_TYPE_OPTIONS).toHaveLength(4)
  })
})
