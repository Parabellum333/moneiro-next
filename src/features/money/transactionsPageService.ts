import { getSupabaseClient } from '@/lib/supabase/client'
import { bounded } from '@/features/reconciliation/queryScope'
import type { BoundedList } from '@/features/reconciliation/queryScope'
import type { TransactionView } from '@/features/finance/model'
import type { StructuralFilters } from './transactionFilters'
import { TRANSACTIONS_PAGE_LIMIT } from './moneyContract'

/**
 * Premium 1.0 Gate 9b-e-e-b — Money → Transactions, one keyset page.
 *
 * Replaces `listTransactions()`, which fetched the newest 100 rows of the
 * household and left all seven filters to run in the browser. That was honest
 * only while the UI disclosed the scope it had searched; the moment a "Load
 * more" exists, a filter matching nothing on page 1 would report "0 results"
 * while the matches sat on page 3.
 *
 * The six structural filters therefore move into `list_transactions_page`, and
 * the cursor is the full `(occurred_at, created_at, id)` position. That third
 * coordinate is not defensive: `record_debt_payment` and `reserve_goal_funds`
 * each write 2-3 rows sharing one `occurred_at` AND one `created_at`, so
 * `(occurred_at, created_at)` is provably non-unique in real data.
 *
 * Premium 1.0 Gate 9b-e-g — the SEVENTH filter followed them. `p_search` is
 * passed straight through: trimmed by `structuralFiltersOf`, folded and
 * escaped by the database. Nothing here folds, lowercases or wildcards the
 * term, because doing it in two places is how the two would disagree.
 */

/**
 * A transaction as the paginated RPC returns it.
 *
 * `created_at` is the one field `listTransactions()` never selected while
 * ordering by it (finding F-9b-e-e-4) — without it no cursor can be built at
 * all. Modelled exactly like `LedgerTransaction`, which needed it for the same
 * reason, so `TransactionView` and its thirty-odd construction sites stay
 * untouched.
 */
export interface PagedTransaction extends TransactionView {
  created_at: string
}

/**
 * A position in the list's total order, never a bare string.
 *
 * All three coordinates travel together because all three are needed, and the
 * RPC refuses a partial cursor rather than silently degrading to a weaker
 * comparison.
 */
export interface TransactionCursor {
  occurredAt: string
  createdAt: string
  id: string
}

/** The cursor pointing just past a page — derived from its LAST REAL row. */
export function cursorAfter(rows: PagedTransaction[]): TransactionCursor | null {
  const last = rows.at(-1)
  if (!last) return null
  return { occurredAt: last.occurred_at, createdAt: last.created_at, id: last.id }
}

const TYPES = new Set(['income', 'expense', 'transfer', 'adjustment'])
const STATUSES = new Set(['pending', 'cleared'])
const SOURCES = new Set(['manual', 'import', 'receipt'])
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/
/** A decimal string, optionally signed. Never a JavaScript number. */
const DECIMAL = /^-?\d+(\.\d+)?$/
const CURRENCY = /^[A-Z]{3}$/

function isMoneyString(value: unknown): value is string {
  return typeof value === 'string' && DECIMAL.test(value)
}

function isNullableMoneyString(value: unknown): value is string | null {
  return value === null || isMoneyString(value)
}

/**
 * Narrow, explicit shape check for one row.
 *
 * Money must arrive as a STRING. PostgREST returns `numeric` as a decimal
 * string and the whole app depends on that; accepting a number here would mean
 * the value had already been rounded through an IEEE double before any of this
 * code ran, so a number is rejected as loudly as a missing field.
 */
export function isTransactionRow(value: unknown): value is PagedTransaction {
  if (typeof value !== 'object' || value === null) return false
  const row = value as Record<string, unknown>
  return (
    typeof row.id === 'string' && UUID.test(row.id) &&
    typeof row.type === 'string' && TYPES.has(row.type) &&
    typeof row.status === 'string' && STATUSES.has(row.status) &&
    typeof row.source === 'string' && SOURCES.has(row.source) &&
    typeof row.account_id === 'string' && UUID.test(row.account_id) &&
    (row.category_id === null || (typeof row.category_id === 'string' && UUID.test(row.category_id))) &&
    isMoneyString(row.amount) &&
    typeof row.currency === 'string' && CURRENCY.test(row.currency) &&
    (row.to_account_id === null || (typeof row.to_account_id === 'string' && UUID.test(row.to_account_id))) &&
    isNullableMoneyString(row.to_amount) &&
    (row.to_currency === null || (typeof row.to_currency === 'string' && CURRENCY.test(row.to_currency))) &&
    (row.merchant === null || typeof row.merchant === 'string') &&
    (row.description === null || typeof row.description === 'string') &&
    typeof row.occurred_at === 'string' && ISO_DAY.test(row.occurred_at) &&
    // Without `created_at` no cursor can be built at all — the previous query
    // ordered by it and never selected it.
    typeof row.created_at === 'string' && row.created_at.length > 0 &&
    isNullableMoneyString(row.base_amount) &&
    typeof row.is_archived === 'boolean'
  )
}

/**
 * Gate 9b-e-i — the boundary cast is GONE.
 *
 * It existed because `database.types.ts` was generated from the linked project
 * and did not know these functions (finding F-9b-e-2). The types are now
 * generated from the local migrations by `scripts/db/generateTypes.mjs`, so the
 * client knows every argument and every result column and the calls below are
 * checked rather than asserted.
 *
 * The RUNTIME validation above is deliberately untouched. Static types describe
 * what the schema promises; `isTransactionRow` checks what actually arrived,
 * and those are different guarantees. F-9b-e-h-1 is exactly what happens when
 * the second one is missing: the types said `amount: number` and were correct,
 * while the application needed a string. Deleting the validator because a type
 * now exists would remove the check that caught it.
 */

/**
 * One page of the household's transactions, newest first.
 *
 * Asks for `limit + 1`. The extra row is a SENTINEL proving more history
 * exists; it is dropped before the rows are returned, which is what keeps
 * `isTruncated` measured rather than guessed. A page that exactly fills the
 * limit with no sentinel is COMPLETE.
 *
 * Errors propagate. Returning an empty list on failure would be identical to
 * "nothing matches these filters", which is a different and much worse claim.
 */
export async function listTransactionsPage(
  householdId: string,
  filters: StructuralFilters,
  cursor: TransactionCursor | null = null,
  limit = TRANSACTIONS_PAGE_LIMIT,
): Promise<BoundedList<PagedTransaction>> {
  const { data, error } = await getSupabaseClient().rpc('list_transactions_page', {
    p_household_id: householdId,
    p_limit: limit,
    p_cursor_occurred_at: cursor?.occurredAt ?? null,
    p_cursor_created_at: cursor?.createdAt ?? null,
    p_cursor_id: cursor?.id ?? null,
    p_account_id: filters.accountId,
    p_category_id: filters.categoryId,
    p_without_category: filters.withoutCategory,
    p_type: filters.type,
    p_currency: filters.currency,
    p_date_from: filters.from,
    p_date_to: filters.to,
    // `null`, never `''`. The RPC treats a blank term as no search either way,
    // but sending one canonical value keeps the query key single-valued.
    p_search: filters.search,
  })
  if (error) throw error

  const rows = Array.isArray(data) ? data : []
  const valid = rows.filter(isTransactionRow)
  if (valid.length !== rows.length) {
    throw new Error('transactions page contained a row of an unexpected shape')
  }
  return bounded(valid, limit)
}

/**
 * One bounded page of archived ledger facts. It deliberately has no browser
 * filters: this is the recovery surface, and every archived row must remain
 * discoverable. The database still returns a sentinel and the same exact
 * decimal-string shape as the active list.
 */
export async function listArchivedTransactionsPage(
  householdId: string,
  cursor: TransactionCursor | null = null,
  limit = TRANSACTIONS_PAGE_LIMIT,
): Promise<BoundedList<PagedTransaction>> {
  const { data, error } = await getSupabaseClient().rpc('list_archived_transactions_page', {
    p_household_id: householdId,
    p_limit: limit,
    p_cursor_occurred_at: cursor?.occurredAt ?? null,
    p_cursor_created_at: cursor?.createdAt ?? null,
    p_cursor_id: cursor?.id ?? null,
  })
  if (error) throw error

  const rows: unknown[] = Array.isArray(data) ? data : []
  const valid = rows.filter(isTransactionRow)
  if (valid.length !== rows.length || valid.some((row) => !row.is_archived)) {
    throw new Error('archived transactions page contained a row of an unexpected shape')
  }
  return bounded(valid, limit)
}

/**
 * Every currency the household's non-archived transactions use, both legs.
 *
 * The currency filter's options used to be derived from the fetched rows, so a
 * currency used only in older history was not offerable at all. Deriving them
 * from the loaded PAGES would have the same defect one page later, which is
 * why this is its own household-scoped read.
 */
export async function listTransactionCurrencies(householdId: string): Promise<string[]> {
  const { data, error } = await getSupabaseClient().rpc('list_transaction_currencies', {
    p_household_id: householdId,
  })
  if (error) throw error

  const rows = Array.isArray(data) ? data : []
  const codes: string[] = []
  for (const row of rows) {
    const code = typeof row === 'string' ? row : (row as { currency?: unknown })?.currency
    if (typeof code !== 'string' || !CURRENCY.test(code)) {
      throw new Error('currency list contained a value of an unexpected shape')
    }
    codes.push(code)
  }
  return codes
}
