import { getSupabaseClient } from '@/lib/supabase/client'
import type { TransactionView } from './model'

/** Track C, CI-C5 — the "To review" inbox: candidates, review marks, bulk writes. */

const CANDIDATE_SELECT =
  'id, type, status, source, account_id, category_id, amount::text, currency, ' +
  'to_account_id, to_amount::text, to_currency, merchant, description, occurred_at, base_amount::text, is_archived'

/** Most recent candidates the database can see; the inbox is bounded on purpose. */
export const REVIEW_CANDIDATE_LIMIT = 200

export interface ReviewCandidates {
  transactions: TransactionView[]
  reviewed: Set<string>
}

export async function listReviewCandidates(householdId: string): Promise<ReviewCandidates> {
  const client = getSupabaseClient()
  const { data, error } = await client
    .from('transactions')
    .select(CANDIDATE_SELECT)
    .eq('household_id', householdId)
    .eq('is_archived', false)
    .or('source.neq.manual,and(category_id.is.null,type.in.(income,expense))')
    .order('occurred_at', { ascending: false })
    .limit(REVIEW_CANDIDATE_LIMIT)
    .returns<TransactionView[]>()
  if (error) throw error
  const transactions = data ?? []
  const reviewed = new Set<string>()
  if (transactions.length === 0) return { transactions, reviewed }
  const marks = await client
    .from('transaction_reviews')
    .select('transaction_id')
    .in(
      'transaction_id',
      transactions.map((t) => t.id),
    )
  if (marks.error) throw marks.error
  for (const row of marks.data ?? []) reviewed.add(row.transaction_id)
  return { transactions, reviewed }
}

/** Marks the given transactions reviewed; already-marked ones are left as they are. */
export async function markReviewed(householdId: string, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return
  const { error } = await getSupabaseClient()
    .from('transaction_reviews')
    .upsert(
      ids.map((id) => ({ household_id: householdId, transaction_id: id })),
      { onConflict: 'transaction_id', ignoreDuplicates: true },
    )
  if (error) throw error
}

/**
 * Sets one category on several income/expense transactions in one statement.
 * The database still checks every row: household (RLS), writer role, and that
 * the category kind matches the transaction type.
 */
export async function setCategoryForTransactions(
  householdId: string,
  ids: readonly string[],
  categoryId: string,
): Promise<number> {
  if (ids.length === 0) return 0
  const { data, error } = await getSupabaseClient()
    .from('transactions')
    .update({ category_id: categoryId })
    .eq('household_id', householdId)
    .in('id', [...ids])
    .select('id')
  if (error) throw error
  return data?.length ?? 0
}
