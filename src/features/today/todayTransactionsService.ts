import { listTransactionsPage } from '@/features/money/transactionsPageService'
import type { PagedTransaction } from '@/features/money/transactionsPageService'
import type { StructuralFilters } from '@/features/money/transactionFilters'
import { RECENT_TRANSACTIONS_LIMIT } from './todayModel'

/**
 * Premium 1.0 Gate 9b-e-f-b — Today's recent transactions, bounded at the
 * database.
 *
 * Today used to read `listTransactions()`, which fetched the newest 100 rows of
 * the household so that Today could show 6 of them. Two things were wrong with
 * that, and only one was about payload size:
 *
 *  1. it transferred ~94% more rows than it rendered, and
 *  2. it ordered by `(occurred_at, created_at)` with no `id` tiebreaker.
 *     `record_debt_payment` and `reserve_goal_funds` each write 2-3 rows
 *     sharing one `occurred_at` AND one `created_at`, so that pair is provably
 *     non-unique in real data and PostgreSQL guarantees no stable order among
 *     ties. WHICH six rows Today displayed could therefore change between
 *     fetches with no data change at all.
 *
 * `list_transactions_page` — added by Gate 9b-e-e-b for Money and reused here
 * UNCHANGED, with no new migration and no new RPC — orders by the full
 * `(occurred_at, created_at, id)` and answers both.
 *
 * This module deliberately holds no RPC call of its own. `listTransactionsPage`
 * already owns the boundary cast, the runtime row validator (which rejects
 * money arriving as a JavaScript number) and the sentinel split, and having a
 * second copy of that contract in the codebase is exactly how the two would
 * eventually disagree. Today's whole addition is the shape below.
 */

/**
 * No filter is active. Today is a fixed summary of the household's newest
 * activity — not a saved view, not a search, and not something the dashboard
 * can narrow.
 *
 * Every field is present and null/false rather than omitted, because the RPC
 * distinguishes "this exact category" from "no category at all" and a missing
 * argument would silently take a default rather than state the intent.
 *
 * Gate 9b-e-g added `search` to the shared filter shape. Today has never had a
 * search box and still does not: `null` states that explicitly, the same way
 * the other six fields do, and Today's read is byte-for-byte the request it
 * was making before that gate.
 */
export const TODAY_RECENT_FILTERS: StructuralFilters = Object.freeze({
  accountId: null,
  categoryId: null,
  withoutCategory: false,
  type: null,
  currency: null,
  from: null,
  to: null,
  search: null,
})

/**
 * The newest transactions, plus whether any older ones exist.
 *
 * `hasMore` is MEASURED, from the `limit + 1` sentinel row the RPC returns and
 * `listTransactionsPage` drops — it is not `items.length === limit`, which
 * would claim more history exists for a household whose entire ledger happens
 * to be exactly six rows long. There is deliberately no total: an exact count
 * would be a second full scan for a number that is stale the moment a
 * concurrent write lands, and Today has never displayed one.
 */
export interface RecentTransactions {
  /** At most `RECENT_TRANSACTIONS_LIMIT` rows, newest first. */
  items: PagedTransaction[]
  /** True only when a real seventh row was returned. */
  hasMore: boolean
}

/**
 * One bounded page of the household's newest transactions.
 *
 * No cursor: Today shows the first page and nothing else. There is no "load
 * more" and no infinite scroll on this surface — the way to see more history is
 * the link to Money → Transactions, which is a real paginated list.
 *
 * Errors propagate. Returning an empty list on failure would render as "no
 * transactions yet", which is a different and much worse claim.
 */
export async function listRecentTransactions(
  householdId: string,
  limit: number = RECENT_TRANSACTIONS_LIMIT,
): Promise<RecentTransactions> {
  const page = await listTransactionsPage(householdId, TODAY_RECENT_FILTERS, null, limit)
  return { items: page.rows, hasMore: page.isTruncated }
}
