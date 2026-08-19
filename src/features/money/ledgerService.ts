import { getSupabaseClient } from '@/lib/supabase/client'
import { bounded } from '@/features/reconciliation/queryScope'
import type { BoundedList } from '@/features/reconciliation/queryScope'
import { LEDGER_QUERY_LIMIT } from './ledgerContract'
import type { LedgerTransaction } from './ledgerModel'

/**
 * Premium 1.0 Gate 9b-d-a — the account-scoped ledger read.
 *
 * Deliberately NOT a client-side filter of the household-wide 100-transaction
 * query. That query is capped BEFORE any account narrowing, so the newest 100
 * rows in the household might contain three rows for this account, or none —
 * the page would silently show a fraction of the account's recent history and
 * call it the history. Here the database does the narrowing first, so the cap
 * applies to rows that actually belong to this account.
 *
 * `created_at` is selected on top of the usual money columns because it is the
 * middle key of the deterministic order and the model has to replay that exact
 * order to build a running balance.
 */
const LEDGER_SELECT =
  'id, type, status, source, account_id, category_id, amount::text, currency, ' +
  'to_account_id, to_amount::text, to_currency, merchant, description, occurred_at, ' +
  'created_at, base_amount::text, is_archived'

/**
 * Every non-archived transaction touching `accountId`, newest first, capped.
 *
 * Both legs of a transfer are matched (`account_id` OR `to_account_id`), which
 * is what makes an incoming transfer appear at all; the model then renders the
 * leg belonging to THIS account. A transfer between two accounts of the same
 * household still yields ONE row here per account — `or` is a row filter, not
 * a join.
 *
 * Asks for `limit + 1` and returns a `BoundedList`, so `rows` can never travel
 * without the fact that they may be partial.
 */
export async function listAccountLedger(
  householdId: string,
  accountId: string,
  limit = LEDGER_QUERY_LIMIT,
): Promise<BoundedList<LedgerTransaction>> {
  const { data, error } = await getSupabaseClient()
    .from('transactions')
    .select(LEDGER_SELECT)
    .eq('household_id', householdId)
    .eq('is_archived', false)
    .or(`account_id.eq.${accountId},to_account_id.eq.${accountId}`)
    .order('occurred_at', { ascending: false })
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(limit + 1)
    .returns<LedgerTransaction[]>()
  if (error) throw error
  return bounded(data ?? [], limit)
}
