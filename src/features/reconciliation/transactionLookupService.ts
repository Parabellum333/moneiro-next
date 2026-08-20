import { getSupabaseClient } from '@/lib/supabase/client'
import { isTransactionRow } from '@/features/money/transactionsPageService'
import type { PagedTransaction } from '@/features/money/transactionsPageService'
import { RECON_LIMITS } from './queryScope'

/**
 * Premium 1.0 Gate 9b-e-e-b — transactions by id, for the reconciliation
 * enrichment join. Fixes finding F-9b-e-e-2.
 *
 * `buildCandidates()` enriched statement EFFECTS — account-scoped, bounded at
 * `RECON_LIMITS.effects` (1000) — from `useTransactions()`, the household-wide
 * list capped at 100 newest rows. Any transaction outside that hundred arrived
 * as `undefined`, so its candidate was built with `description: null,
 * merchant: null`.
 *
 * That is not cosmetic. `suggestMatches()` scores normalised text overlap at
 * `0.1 * jaccard`; with both fields null the overlap is 0, so an older
 * transaction silently loses up to 0.1 of its score AND the `text_similar`
 * reason the UI shows as justification. A correct older match can therefore be
 * ranked below a wrong newer one. `txLabel()` degraded to a raw id fragment at
 * the same time. Nothing disclosed any of it.
 *
 * The fix fetches exactly the ids the candidates already reference. It is an
 * RPC rather than `.in('id', …)` because 1500 uuids is roughly 55 kB of URL —
 * comfortably past what proxies and servers reliably accept — while POST
 * carries the array in the body.
 *
 * This changes NO score, NO reason, NO formula and NO candidate eligibility.
 * It only supplies the two fields the join was missing.
 */

/**
 * The most ids one call may carry, derived from the real bounds this feeds:
 * `RECON_LIMITS.effects` (candidate transactions) plus `RECON_LIMITS.matches`
 * (already-matched ones). Not a round number chosen by feel — the same cap is
 * enforced in the database.
 */
export const TRANSACTION_LOOKUP_LIMIT = RECON_LIMITS.effects + RECON_LIMITS.matches

export async function getTransactionsByIds(
  householdId: string,
  ids: readonly string[],
): Promise<PagedTransaction[]> {
  // Deduplicated before the cap is measured, so a caller repeating one id is
  // not refused for it. An empty request is answered locally: a round trip to
  // ask for nothing is still a round trip.
  const unique = [...new Set(ids)]
  if (unique.length === 0) return []
  if (unique.length > TRANSACTION_LOOKUP_LIMIT) {
    throw new Error(
      `at most ${TRANSACTION_LOOKUP_LIMIT} transaction ids may be requested at once`,
    )
  }

  // The same documented boundary cast as `ledgerService`, `essentialSpendService`
  // and `transactionsPageService`: `database.types.ts` does not know this
  // function and is deliberately not regenerated (F-9b-e-2, F-9b-e-4).
  // Gate 9b-e-i — the missing-RPC boundary cast is gone: `get_transactions_by_ids`
  // is in the generated types now. `isTransactionRow` below still runs, because
  // a static type is a promise about the schema and a validator is a check on
  // the response.
  const { data, error } = await getSupabaseClient().rpc('get_transactions_by_ids', {
    p_household_id: householdId,
    p_transaction_ids: unique,
  })
  if (error) throw error

  const rows = Array.isArray(data) ? data : []
  const valid = rows.filter(isTransactionRow)
  if (valid.length !== rows.length) {
    throw new Error('transaction lookup contained a row of an unexpected shape')
  }
  return valid
}
