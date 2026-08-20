import { getSupabaseClient } from '@/lib/supabase/client'
import type { EssentialWindow } from './domain/essentialWindow'

/**
 * Premium 1.0 Gate 9b-e-d-b — essential spending, aggregated in PostgreSQL.
 *
 * This exists because the Emergency Fund panel used to average
 * `useTransactions()`, and that query is the household-wide list capped at 100
 * rows. The cap applies BEFORE any essential/date narrowing, so the average was
 * computed from whatever happened to be in the newest hundred transactions.
 * Gate 9b-e-d-a demonstrated both failure modes numerically: with 300 essential
 * expenses in the window the figure was understated by 66.7%, and with 100
 * newer NON-essential rows in front of them the panel claimed "insufficient
 * history" while twenty essential expenses sat in the window.
 *
 * No client-side cap can fix that, because the correct answer depends on rows
 * the client was never sent. So the sum happens where all the rows are.
 *
 * The RPC returns RAW TOTALS only. The monthly average, the target and the
 * recommendation stay in `domain/emergencyFund.ts`, pure and exact — moving a
 * money formula into SQL would split it across two languages and two rounding
 * models. `security invoker`, so RLS is still the isolation boundary.
 */

export interface EssentialSpendSummary {
  /** `households.base_currency` — the currency every figure below is in. */
  baseCurrency: string
  /** Cleared essential expenses in the window, exact decimal string. */
  clearedTotal: string
  /** Pending essential expenses — reported, never averaged. */
  pendingTotal: string
  clearedCount: number
  pendingCount: number
  /** Rows with no known base amount: counted, never summed as zero. */
  unconvertedCount: number
  since: string
  until: string
}

interface EssentialSpendRow {
  base_currency: string
  cleared_total: string
  pending_total: string
  cleared_count: number
  pending_count: number
  unconverted_count: number
  window_since: string
  window_until: string
}

/**
 * Narrow, explicit shape check.
 *
 * Money must arrive as a STRING. The RPC casts it to `text` precisely so it
 * cannot be rounded through an IEEE double on the way here, and accepting a
 * number would silently re-open that hole — so a number is rejected as loudly
 * as a missing field.
 */
function isSummaryRow(value: unknown): value is EssentialSpendRow {
  if (typeof value !== 'object' || value === null) return false
  const row = value as Record<string, unknown>
  return (
    typeof row.base_currency === 'string' &&
    typeof row.cleared_total === 'string' &&
    typeof row.pending_total === 'string' &&
    typeof row.cleared_count === 'number' &&
    typeof row.pending_count === 'number' &&
    typeof row.unconverted_count === 'number' &&
    typeof row.window_since === 'string' &&
    typeof row.window_until === 'string'
  )
}

/**
 * Essential spending for one household over one closed window.
 *
 * Errors propagate. Returning zeros on failure would be indistinguishable from
 * "this household spent nothing on essentials", and the panel would then
 * present a fabricated recommendation as a real one.
 */
export async function summarizeEssentialSpend(
  householdId: string,
  window: EssentialWindow,
): Promise<EssentialSpendSummary> {
  // `database.types.ts` is generated from the linked project and does not know
  // this function, so the call is cast at the boundary — the same documented
  // pattern `ledgerService.ts` and `transactionsService.ts` already use. The
  // shape is validated above regardless, and the SQL contract is pinned by
  // `supabase/tests/emergency_fund_essential_spend.test.sql`. Regenerating the
  // types was attempted in this gate and reverted; see F-9b-e-4.
  // Gate 9b-e-i — the missing-RPC boundary cast is gone: the generated types
  // now describe `summarize_essential_spend`. The runtime validation below is
  // unchanged.
  const { data, error } = await getSupabaseClient().rpc('summarize_essential_spend', {
    p_household_id: householdId,
    p_since: window.since,
    p_until: window.until,
  })
  if (error) throw error

  const row = Array.isArray(data) ? data[0] : data
  if (!isSummaryRow(row)) {
    throw new Error('essential spend summary had an unexpected shape')
  }

  return {
    baseCurrency: row.base_currency,
    clearedTotal: row.cleared_total,
    pendingTotal: row.pending_total,
    clearedCount: row.cleared_count,
    pendingCount: row.pending_count,
    unconvertedCount: row.unconverted_count,
    since: row.window_since,
    until: row.window_until,
  }
}
