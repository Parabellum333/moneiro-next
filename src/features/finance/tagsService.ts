import { getSupabaseClient } from '@/lib/supabase/client'
import { tagDiff } from './tags'

/** Track C, CI-C2 — transaction tags (RLS-scoped table). */

/** Tags per transaction id for the given transactions (bounded by the ids passed). */
export async function listTagsFor(transactionIds: readonly string[]): Promise<Map<string, string[]>> {
  const result = new Map<string, string[]>()
  if (transactionIds.length === 0) return result
  const { data, error } = await getSupabaseClient()
    .from('transaction_tags')
    .select('transaction_id, tag')
    .in('transaction_id', [...transactionIds])
    .order('created_at', { ascending: true })
  if (error) throw error
  for (const row of data ?? []) {
    const list = result.get(row.transaction_id) ?? []
    list.push(row.tag)
    result.set(row.transaction_id, list)
  }
  return result
}

/** Brings a transaction's tags from `before` to `after` with minimal writes. */
export async function saveTransactionTags(
  householdId: string,
  transactionId: string,
  before: readonly string[],
  after: readonly string[],
): Promise<void> {
  const { add, remove } = tagDiff(before, after)
  const client = getSupabaseClient()
  if (remove.length > 0) {
    const { error } = await client
      .from('transaction_tags')
      .delete()
      .eq('transaction_id', transactionId)
      .in('tag', remove)
    if (error) throw error
  }
  if (add.length > 0) {
    const { error } = await client
      .from('transaction_tags')
      .insert(add.map((tag) => ({ household_id: householdId, transaction_id: transactionId, tag })))
    if (error) throw error
  }
}
