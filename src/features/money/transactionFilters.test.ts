import { describe, expect, it } from 'vitest'
import type { TransactionView } from '@/features/finance/model'
import {
  activeFilterCount,
  EMPTY_FILTERS,
  matchesSearch,
  SEARCHABLE_FIELDS,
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

/**
 * Gate 9b-e-g — the browser no longer narrows anything; the database decides
 * which rows come back. `matchesSearch` survives as the executable definition
 * of what "matches" means, and these cases are the reference the SQL side is
 * held to in `supabase/tests/transaction_search.test.sql`.
 */
describe('matchesSearch — the definition the database implements', () => {
  const rows = [
    txn({ id: 'a', merchant: 'Kaufland' }),
    txn({ id: 'b', merchant: 'Alimentație zilnică' }),
    txn({ id: 'c', merchant: null, description: 'Chirie august' }),
    txn({ id: 'd', merchant: null, description: null }),
  ]
  const ids = (text: string) => rows.filter((r) => matchesSearch(r, text)).map((t) => t.id)

  it('searches exactly two fields, and names them', () => {
    expect(SEARCHABLE_FIELDS).toEqual(['merchant', 'description'])
  })

  it('an empty or whitespace-only term is not a search', () => {
    expect(ids('')).toEqual(['a', 'b', 'c', 'd'])
    expect(ids('   ')).toEqual(['a', 'b', 'c', 'd'])
    expect(ids('\t\n ')).toEqual(['a', 'b', 'c', 'd'])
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

  it('never matches a row with neither field', () => {
    expect(ids('anything')).toEqual([])
    expect(ids('kaufland')).not.toContain('d')
  })

  it('looks at no other field', () => {
    const other = txn({ id: 'x', account_id: 'acc-9', type: 'income', currency: 'EUR' })
    expect(matchesSearch(other, 'acc-9')).toBe(false)
    expect(matchesSearch(other, 'income')).toBe(false)
    expect(matchesSearch(other, 'EUR')).toBe(false)
  })
})

describe('structuralFiltersOf — the projection onto the database filters', () => {
  it('maps an empty state to all-null', () => {
    expect(structuralFiltersOf(EMPTY_FILTERS)).toEqual({
      accountId: null,
      categoryId: null,
      withoutCategory: false,
      type: null,
      currency: null,
      from: null,
      to: null,
      search: null,
    })
  })

  /**
   * Gate 9b-e-g reversed this one. The text filter used to be deliberately
   * excluded because it ran in the browser; it is now applied by the database,
   * so excluding it would mean silently dropping the user's search.
   */
  it('carries the search term into the query as `search`', () => {
    const s = structuralFiltersOf({ ...EMPTY_FILTERS, text: 'kaufland' })
    expect(s.search).toBe('kaufland')
    expect('text' in s).toBe(false)
  })

  it('normalises a blank or whitespace-only term to null, never to an empty string', () => {
    expect(structuralFiltersOf({ ...EMPTY_FILTERS, text: '' }).search).toBeNull()
    expect(structuralFiltersOf({ ...EMPTY_FILTERS, text: '   ' }).search).toBeNull()
    expect(structuralFiltersOf({ ...EMPTY_FILTERS, text: '\t\n' }).search).toBeNull()
  })

  it('trims the term, so " kaufland " and "kaufland" are one cache entry', () => {
    expect(structuralFiltersOf({ ...EMPTY_FILTERS, text: '  kaufland  ' }).search).toBe('kaufland')
  })

  it('does NOT fold the term — folding is the database\'s job, done once', () => {
    // Folding here as well would put two implementations of the contract in
    // the codebase, which is exactly how they would drift apart.
    expect(structuralFiltersOf({ ...EMPTY_FILTERS, text: 'ALIMENTAȚIE' }).search).toBe('ALIMENTAȚIE')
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

  it('passes every filter through, search included', () => {
    const s = structuralFiltersOf({
      text: 'kaufland',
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
      search: 'kaufland',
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
