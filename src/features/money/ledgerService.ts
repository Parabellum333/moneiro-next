import { getSupabaseClient } from '@/lib/supabase/client'
import { bounded } from '@/features/reconciliation/queryScope'
import type { BoundedList } from '@/features/reconciliation/queryScope'
import { LEDGER_QUERY_LIMIT } from './ledgerContract'
import type { LedgerTransaction } from './ledgerModel'

/**
 * Premium 1.0 Gate 9b-e-b — the account-scoped ledger read, one keyset page.
 *
 * Deliberately NOT a client-side filter of the household-wide transactions
 * query: that one caps BEFORE any account narrowing, so the newest 100 rows in
 * the household might contain three rows for this account, or none.
 *
 * Gate 9b-d read a single capped page through PostgREST. Gate 9b-e moves the
 * read to an RPC, for the reason the audit established: the predicate is
 * `(account_id = X OR to_account_id = X) AND <keyset>`, and `a OR b` over two
 * columns is resolved by a BitmapOr, which produces no ordered output — the
 * planner would sort the whole matching set on every page. The RPC runs the
 * two legs as index-ordered `UNION ALL` branches instead. It is
 * `security invoker`, so RLS remains the isolation boundary.
 */

/**
 * A position in the ledger's total order, never a bare string.
 *
 * All three coordinates travel together because all three are needed: dates
 * repeat, `created_at` repeats within an import batch, and only `id` closes
 * the order. The RPC refuses a partial cursor rather than silently degrading
 * to a weaker comparison.
 */
export interface LedgerCursor {
  occurredAt: string
  createdAt: string
  id: string
}

/** The cursor pointing just past a page — derived from its LAST real row. */
export function cursorAfter(rows: LedgerTransaction[]): LedgerCursor | null {
  const last = rows.at(-1)
  if (!last) return null
  return { occurredAt: last.occurred_at, createdAt: last.created_at, id: last.id }
}

/** Narrow, explicit shape check — a malformed row must not reach the model. */
function isLedgerRow(value: unknown): value is LedgerTransaction {
  if (typeof value !== 'object' || value === null) return false
  const row = value as Record<string, unknown>
  return (
    typeof row.id === 'string' &&
    typeof row.type === 'string' &&
    typeof row.account_id === 'string' &&
    typeof row.occurred_at === 'string' &&
    typeof row.created_at === 'string'
  )
}

/**
 * One page of `accountId`'s ledger, newest first.
 *
 * Asks the database for `limit + 1`. The extra row is a SENTINEL: it proves
 * more history exists and is dropped before the rows are returned, which is
 * what keeps `isTruncated` measured rather than guessed. A page that exactly
 * fills the limit with no sentinel is COMPLETE.
 *
 * Errors propagate. Returning an empty list on failure would be identical to
 * "this account has no history", which is a different and much worse claim.
 */
export async function listAccountLedgerPage(
  householdId: string,
  accountId: string,
  cursor: LedgerCursor | null = null,
  limit = LEDGER_QUERY_LIMIT,
): Promise<BoundedList<LedgerTransaction>> {
  // `database.types.ts` is generated from the linked project and does not yet
  // know this function. Regenerating it here would pull in ~960 lines of
  // unrelated generator churn (a different CLI version formats the whole file
  // differently), which does not belong in a ledger-pagination change — so the
  // call is cast at the boundary, exactly as `asInsert`/`asUpdate` already do
  // in `transactionsService.ts`. The shape is validated below regardless, and
  // the SQL contract is pinned by `supabase/tests/ledger_keyset_pagination.test.sql`.
  const rpc = getSupabaseClient().rpc as unknown as (
    fn: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>

  const { data, error } = await rpc('list_account_ledger_page', {
    p_household_id: householdId,
    p_account_id: accountId,
    p_limit: limit,
    p_cursor_occurred_at: cursor?.occurredAt ?? null,
    p_cursor_created_at: cursor?.createdAt ?? null,
    p_cursor_id: cursor?.id ?? null,
  })
  if (error) throw error

  const rows = Array.isArray(data) ? data : []
  const valid = rows.filter(isLedgerRow)
  if (valid.length !== rows.length) {
    throw new Error('ledger page contained a row of an unexpected shape')
  }
  return bounded(valid, limit)
}
