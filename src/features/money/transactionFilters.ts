import type { TransactionType, TransactionView } from '@/features/finance/model'

/**
 * Premium 1.0 Gate 9a — the pure search/filter domain behind Money →
 * Transactions.
 *
 * Everything here is a **client-side narrowing of an already-fetched,
 * already-bounded set**: `useTransactions()` returns the household's 100 most
 * recent rows (`listTransactions`, `.limit(100)`), and this module filters
 * exactly that array. It issues no request, adds no query, and never widens
 * the set — which is why the UI must always disclose the scope it searched
 * (see `TransactionsTab`). Gate 9a deliberately does not add server-side
 * pagination; that needs its own audit (Gate 9b).
 *
 * Pure and total: same input, same output, no clock, no locale, no I/O.
 */

/** `''` always means "no constraint" for that field. */
export interface TransactionFilterState {
  /** Free text, matched against merchant and description. */
  text: string
  /** Account id, or `''`. Matches either leg of a transfer. */
  accountId: string
  /** Category id, `''`, or `UNCATEGORIZED` for rows with no category. */
  categoryId: string
  /** Transaction type, or `''`. */
  type: '' | TransactionType
  /** Currency code, or `''`. Matches either leg of a transfer. */
  currency: string
  /** Inclusive `YYYY-MM-DD` bounds, or `''`. Compared as stored — no timezone
   *  conversion can shift a row into or out of range. */
  from: string
  to: string
}

/** Sentinel for "rows that have no category at all" — a real, distinct choice,
 *  not the same thing as "any category". */
export const UNCATEGORIZED = '__none__'

export const EMPTY_FILTERS: TransactionFilterState = {
  text: '',
  accountId: '',
  categoryId: '',
  type: '',
  currency: '',
  from: '',
  to: '',
}

/**
 * Diacritic- and case-insensitive comparison key, so "Kaufland" matches
 * "kaufland" and "Alimentație" matches "alimentatie" — Romanian is a first
 * class language here, not an afterthought.
 */
export function searchKey(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
}

export function activeFilterCount(filters: TransactionFilterState): number {
  return (Object.keys(EMPTY_FILTERS) as (keyof TransactionFilterState)[]).filter(
    (key) => filters[key].trim() !== '',
  ).length
}

export function hasActiveFilters(filters: TransactionFilterState): boolean {
  return activeFilterCount(filters) > 0
}

function matchesText(txn: TransactionView, needle: string): boolean {
  const key = searchKey(needle.trim())
  if (key === '') return true
  return [txn.merchant, txn.description].some(
    (field) => field != null && searchKey(field).includes(key),
  )
}

function matchesAccount(txn: TransactionView, accountId: string): boolean {
  if (accountId === '') return true
  // A transfer belongs to BOTH of its accounts; filtering by either must find it.
  return txn.account_id === accountId || txn.to_account_id === accountId
}

function matchesCategory(txn: TransactionView, categoryId: string): boolean {
  if (categoryId === '') return true
  if (categoryId === UNCATEGORIZED) return txn.category_id == null
  return txn.category_id === categoryId
}

function matchesCurrency(txn: TransactionView, currency: string): boolean {
  if (currency === '') return true
  // Same reasoning as the account leg: a cross-currency transfer really does
  // involve both currencies. Nothing is converted to make them comparable.
  return txn.currency === currency || txn.to_currency === currency
}

function matchesDateRange(txn: TransactionView, from: string, to: string): boolean {
  if (from !== '' && txn.occurred_at < from) return false
  if (to !== '' && txn.occurred_at > to) return false
  return true
}

/**
 * Narrows an already-fetched page of transactions. Order is preserved exactly
 * as the query returned it (occurred_at desc, then created_at desc), so the
 * result stays deterministic and never re-sorts under the user.
 */
export function filterTransactions(
  transactions: TransactionView[],
  filters: TransactionFilterState,
): TransactionView[] {
  return transactions.filter(
    (txn) =>
      matchesText(txn, filters.text) &&
      matchesAccount(txn, filters.accountId) &&
      matchesCategory(txn, filters.categoryId) &&
      (filters.type === '' || txn.type === filters.type) &&
      matchesCurrency(txn, filters.currency) &&
      matchesDateRange(txn, filters.from, filters.to),
  )
}

/** Every currency present in the fetched page, sorted — the only honest source
 *  for a currency filter's options (never a hardcoded list). */
export function currenciesIn(transactions: TransactionView[]): string[] {
  const codes = new Set<string>()
  for (const txn of transactions) {
    codes.add(txn.currency)
    if (txn.to_currency) codes.add(txn.to_currency)
  }
  return [...codes].sort()
}

/** Transaction types actually present in the fetched page, in a stable,
 *  domain-meaningful order (never alphabetical by translated label). */
const TYPE_ORDER: TransactionType[] = ['expense', 'income', 'transfer', 'adjustment']

export function typesIn(transactions: TransactionView[]): TransactionType[] {
  const present = new Set(transactions.map((txn) => txn.type))
  return TYPE_ORDER.filter((type) => present.has(type))
}
