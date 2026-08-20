import type { TransactionType, TransactionView } from '@/features/finance/model'

/**
 * Premium 1.0 Gate 9a — the pure search/filter domain behind Money →
 * Transactions.
 *
 * Gate 9b-e-e-b split it in two, because the two halves now live in different
 * places and must not be confused again:
 *
 *   * the six STRUCTURAL filters (account, category, type, currency, date
 *     from/to) are applied by `list_transactions_page` in PostgreSQL. They are
 *     part of the query key, so changing one starts a new paginated query at
 *     page 1. An empty result really means empty.
 *
 *   * the TEXT filter is still applied here, over the rows already loaded.
 *     That is a deliberate, temporary limitation: normalising text for the
 *     database needs an extension, a column and an index, which is its own
 *     gate. The UI states the limitation in words while more pages remain, and
 *     never reports an absolute "no results" until the end of the list has
 *     actually been reached.
 *
 * Pure and total: same input, same output, no clock, no locale, no I/O.
 */

/** `''` always means "no constraint" for that field. */
export interface TransactionFilterState {
  /** Free text, matched against merchant and description. CLIENT-SIDE. */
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
 * The static, domain-defined transaction types, in a stable, meaningful order
 * (never alphabetical by translated label).
 *
 * Gate 9b-e-e-b — these used to be derived from the rows that happened to be
 * fetched (`typesIn`). With pagination that is doubly wrong: a type present
 * only in unloaded history would not be offerable, and the option list would
 * change under the user as pages load. The domain has exactly four types and
 * the database enforces them with a CHECK constraint; that is the list.
 */
export const TRANSACTION_TYPE_OPTIONS: readonly TransactionType[] = [
  'expense',
  'income',
  'transfer',
  'adjustment',
]

/** The six filters the DATABASE applies. `text` is deliberately absent. */
export interface StructuralFilters {
  accountId: string | null
  categoryId: string | null
  /** True when the user asked for rows with no category at all. */
  withoutCategory: boolean
  type: TransactionType | null
  currency: string | null
  from: string | null
  to: string | null
}

const blankToNull = (value: string): string | null => {
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

/**
 * Projects the UI's filter state onto the six the query understands.
 *
 * `UNCATEGORIZED` becomes its own boolean rather than a magic id: "this exact
 * category" and "no category at all" are different questions, and the RPC
 * refuses to be asked both at once.
 */
export function structuralFiltersOf(filters: TransactionFilterState): StructuralFilters {
  const category = blankToNull(filters.categoryId)
  return {
    accountId: blankToNull(filters.accountId),
    categoryId: category === UNCATEGORIZED ? null : category,
    withoutCategory: category === UNCATEGORIZED,
    type: filters.type === '' ? null : filters.type,
    currency: blankToNull(filters.currency),
    from: blankToNull(filters.from),
    to: blankToNull(filters.to),
  }
}

/** True when at least one of the six database filters is set. */
export function hasStructuralFilters(filters: TransactionFilterState): boolean {
  const s = structuralFiltersOf(filters)
  return (
    s.accountId !== null ||
    s.categoryId !== null ||
    s.withoutCategory ||
    s.type !== null ||
    s.currency !== null ||
    s.from !== null ||
    s.to !== null
  )
}

/** True when the client-side text filter is set. */
export function hasTextFilter(filters: TransactionFilterState): boolean {
  return filters.text.trim() !== ''
}

export function activeFilterCount(filters: TransactionFilterState): number {
  return (Object.keys(EMPTY_FILTERS) as (keyof TransactionFilterState)[]).filter(
    (key) => filters[key].trim() !== '',
  ).length
}

export function hasActiveFilters(filters: TransactionFilterState): boolean {
  return activeFilterCount(filters) > 0
}

/**
 * An inverted range is a caller error, not an empty result: the RPC refuses
 * it, and the UI must not send it in the first place.
 */
export function isInvalidDateRange(filters: TransactionFilterState): boolean {
  const from = blankToNull(filters.from)
  const to = blankToNull(filters.to)
  return from !== null && to !== null && from > to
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

function matchesText(txn: TransactionView, needle: string): boolean {
  const key = searchKey(needle.trim())
  if (key === '') return true
  return [txn.merchant, txn.description].some(
    (field) => field != null && searchKey(field).includes(key),
  )
}

/**
 * Narrows the ALREADY-LOADED rows by the text filter only.
 *
 * Order is preserved exactly as the query returned it (occurred_at desc,
 * created_at desc, id desc), so the result stays deterministic and never
 * re-sorts under the user. The structural filters are not applied here — they
 * were applied in the database, to the whole household, before these rows were
 * ever chosen.
 */
export function filterByText(
  transactions: TransactionView[],
  text: string,
): TransactionView[] {
  if (text.trim() === '') return transactions
  return transactions.filter((txn) => matchesText(txn, text))
}
