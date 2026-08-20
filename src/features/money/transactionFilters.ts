import type { TransactionType, TransactionView } from '@/features/finance/model'

/**
 * Premium 1.0 Gate 9a — the pure search/filter domain behind Money →
 * Transactions.
 *
 * Gate 9b-e-e-b split it in two: the six STRUCTURAL filters moved into
 * `list_transactions_page`, while the TEXT filter stayed here and ran over the
 * rows already loaded — a real limitation, stated in the UI in words.
 *
 * Gate 9b-e-g closed that split. ALL SEVEN now run in PostgreSQL, over the
 * whole household, so there is no longer a filter that can only see what has
 * been downloaded and no "no match in what is loaded" wording to write. This
 * module keeps the UI's filter STATE and the projection onto what the query
 * understands; it no longer narrows any array.
 *
 * `searchKey` stays, and is now load-bearing in a new way: it is the
 * TypeScript half of a contract the database implements as
 * `public.transaction_search_key`. The two must fold text identically, which
 * `transactionSearchParity.test.ts` and the pgTAP suite pin from both sides.
 *
 * Pure and total: same input, same output, no clock, no locale, no I/O.
 */

/** `''` always means "no constraint" for that field. */
export interface TransactionFilterState {
  /** Free text, matched against merchant and description, IN THE DATABASE. */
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

/**
 * The filters the DATABASE applies — all seven of them since Gate 9b-e-g.
 *
 * `search` is normalised to `null` when blank so that "no search" has exactly
 * one representation in the query key. Two users, one having never typed and
 * one having typed and cleared, must land on the same cache entry rather than
 * on two identical queries.
 */
export interface StructuralFilters {
  accountId: string | null
  categoryId: string | null
  /** True when the user asked for rows with no category at all. */
  withoutCategory: boolean
  type: TransactionType | null
  currency: string | null
  from: string | null
  to: string | null
  /** Trimmed free text, or `null` for no search. Never `''`. */
  search: string | null
}

const blankToNull = (value: string): string | null => {
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

/**
 * Projects the UI's filter state onto what the query understands.
 *
 * `UNCATEGORIZED` becomes its own boolean rather than a magic id: "this exact
 * category" and "no category at all" are different questions, and the RPC
 * refuses to be asked both at once.
 *
 * The search term is trimmed but NOT folded here. Folding is the database's
 * job — doing it twice, in two languages, is how the two would eventually
 * disagree — and sending the raw term keeps the query key readable.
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
    search: blankToNull(filters.text),
  }
}

/** True when at least one of the six NON-TEXT database filters is set. */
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

/** True when a search term is set. Since Gate 9b-e-g this runs server-side. */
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
 *
 * Gate 9b-e-g — this is no longer used to filter anything at runtime; the
 * database does that. It survives as the REFERENCE definition of the folding
 * contract, mirrored by `public.transaction_search_key`, and both sides are
 * asserted against the same corpus so neither can drift.
 */
export function searchKey(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
}

/**
 * The two fields a search looks at, and the only two.
 *
 * Exported so the contract test can assert the list rather than restate it,
 * and so the SQL and the TypeScript name the same pair.
 */
export const SEARCHABLE_FIELDS = ['merchant', 'description'] as const

/**
 * Would this transaction match this term, under the folding contract?
 *
 * Gate 9b-e-g — NOT used to filter the list any more: the database decides
 * which rows come back, and re-deciding here could only ever remove rows the
 * database said were matches. It is kept as the executable statement of what
 * "matches" means, which is what `transactionSearchParity.test.ts` checks the
 * SQL against.
 */
export function matchesSearch(
  txn: Pick<TransactionView, 'merchant' | 'description'>,
  term: string,
): boolean {
  const key = searchKey(term.trim())
  if (key === '') return true
  return SEARCHABLE_FIELDS.some((field) => {
    const value = txn[field]
    return value != null && searchKey(value).includes(key)
  })
}
