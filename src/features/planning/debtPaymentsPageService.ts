import { getSupabaseClient } from '@/lib/supabase/client'
import { bounded } from '@/features/reconciliation/queryScope'
import type { BoundedList } from '@/features/reconciliation/queryScope'
import { PAYMENT_KINDS } from './model'
import type { DebtPaymentView } from './model'
import { DEBT_PAYMENTS_PAGE_LIMIT } from './debtPagination'

/**
 * Premium 1.0 Gate 10-b — one debt's payment history, one keyset page at a
 * time, plus the totals that must not come from a page.
 *
 * Replaces `listDebtPayments()`, which read EVERY payment the household had
 * ever made — no limit, no account filter — and left the narrowing to the
 * browser (finding F-10-1). A household paying two debts monthly for a decade
 * has five thousand of those rows, and both the Debts tab and the contract
 * page loaded all of them to render a handful.
 *
 * The cursor is the full `(payment_date, created_at, id)` position. The third
 * coordinate is not defensive: `payment_date` is a DATE and the payment RPCs
 * record several payments against one debt on one day whenever someone splits
 * a payment or pays a card twice in a week, and `created_at` ties too when two
 * are written in the same transaction. Anything less than all three is a
 * partial order, and a partial order drops rows at a tie.
 */

/**
 * A position in the history's total order, never a bare string.
 *
 * All three coordinates travel together because all three are needed, and the
 * RPC refuses a partial cursor rather than silently degrading to a weaker
 * comparison.
 */
export interface DebtPaymentCursor {
  paymentDate: string
  createdAt: string
  id: string
}

/** The cursor pointing just past a page — derived from its LAST REAL row. */
export function cursorAfter(rows: DebtPaymentView[]): DebtPaymentCursor | null {
  const last = rows.at(-1)
  if (!last) return null
  return { paymentDate: last.payment_date, createdAt: last.created_at, id: last.id }
}

/**
 * What has actually been paid on one debt, over its WHOLE history.
 *
 * Separate from the page on purpose. The contract page states these figures as
 * fact and feeds `scheduledFulfilledCount` into the amortization schedule as
 * `paidInstallments`, so deriving them from twenty loaded rows would print a
 * wrong number with total confidence.
 */
export interface DebtPaymentTotals {
  principalPaid: string
  interestPaid: string
  feePaid: string
  totalPaid: string
  /**
   * The currency the source-side totals are in — `null` when the history has
   * no payments, or when it spans MORE THAN ONE currency and no single figure
   * exists. Callers must not label the totals without it.
   */
  sourceCurrency: string | null
  sourceCurrencyCount: number
  /** Always unambiguous: `principal_debt_amount` is in the debt's currency. */
  principalPaidDebt: string
  debtCurrency: string | null
  /** Live payments that fulfilled a scheduled instalment. */
  scheduledFulfilledCount: number
  /** Live (non-archived) payments. */
  paymentCount: number
  /** Reversed payments — shown in the history, excluded from every total. */
  archivedCount: number
}

const KINDS = new Set<string>(PAYMENT_KINDS)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/
/** A decimal string, optionally signed. Never a JavaScript number. */
const DECIMAL = /^-?\d+(\.\d+)?$/
const CURRENCY = /^[A-Z]{3}$/

function isMoneyString(value: unknown): value is string {
  return typeof value === 'string' && DECIMAL.test(value)
}

/**
 * Narrow, explicit shape check for one payment row.
 *
 * Money must arrive as a STRING. Accepting a number here would mean the value
 * had already been rounded through an IEEE double before any of this code ran
 * — finding F-9b-e-h-1, which shipped precisely because nothing checked. The
 * static types now describe what the schema promises; this checks what
 * actually arrived, and those are different guarantees.
 */
export function isDebtPaymentRow(value: unknown): value is DebtPaymentView {
  if (typeof value !== 'object' || value === null) return false
  const row = value as Record<string, unknown>
  return (
    typeof row.id === 'string' && UUID.test(row.id) &&
    typeof row.debt_account_id === 'string' && UUID.test(row.debt_account_id) &&
    typeof row.source_account_id === 'string' && UUID.test(row.source_account_id) &&
    typeof row.payment_kind === 'string' && KINDS.has(row.payment_kind) &&
    typeof row.payment_date === 'string' && ISO_DAY.test(row.payment_date) &&
    typeof row.source_currency === 'string' && CURRENCY.test(row.source_currency) &&
    isMoneyString(row.total_source_amount) &&
    isMoneyString(row.principal_source_amount) &&
    isMoneyString(row.interest_source_amount) &&
    isMoneyString(row.fee_source_amount) &&
    typeof row.debt_currency === 'string' && CURRENCY.test(row.debt_currency) &&
    isMoneyString(row.principal_debt_amount) &&
    (row.transfer_exchange_rate === null || isMoneyString(row.transfer_exchange_rate)) &&
    typeof row.fulfills_scheduled_payment === 'boolean' &&
    (row.notes === null || typeof row.notes === 'string') &&
    typeof row.is_archived === 'boolean' &&
    // Without `created_at` no cursor can be built at all.
    typeof row.created_at === 'string' && row.created_at.length > 0
  )
}

/**
 * One page of ONE debt's payments, newest first.
 *
 * Asks for `limit + 1`. The extra row is a SENTINEL proving more history
 * exists; it is dropped before the rows are returned, which is what keeps
 * `isTruncated` measured rather than guessed. A page that exactly fills the
 * limit with no sentinel is COMPLETE.
 *
 * Reversed payments are excluded BY THE DATABASE unless `includeArchived` asks
 * for them (Gate 11-b). Filtering after the limit would produce pages that
 * render three rows next to a "Load more" button, so the filter belongs in the
 * query either way — and a page of twenty is twenty visible rows in both modes.
 *
 * Including them WIDENS the set; it never reorders it. A restored payment
 * reappears at its own chronological position, which is why the interface has
 * to say where it went rather than assume the reader will spot it.
 *
 * Errors propagate. Returning an empty list on failure would be identical to
 * "this debt has never been paid", which is a different and much worse claim.
 */
export async function listDebtPaymentsPage(
  householdId: string,
  debtAccountId: string,
  cursor: DebtPaymentCursor | null = null,
  limit = DEBT_PAYMENTS_PAGE_LIMIT,
  includeArchived = false,
): Promise<BoundedList<DebtPaymentView>> {
  const { data, error } = await getSupabaseClient().rpc('list_debt_payments_page', {
    p_household_id: householdId,
    p_debt_account_id: debtAccountId,
    p_limit: limit,
    p_cursor_payment_date: cursor?.paymentDate ?? null,
    p_cursor_created_at: cursor?.createdAt ?? null,
    p_cursor_id: cursor?.id ?? null,
    p_include_archived: includeArchived,
  })
  if (error) throw error

  const rows = Array.isArray(data) ? data : []
  const valid = rows.filter(isDebtPaymentRow)
  if (valid.length !== rows.length) {
    throw new Error('debt payment page contained a row of an unexpected shape')
  }
  return bounded(valid, limit)
}

/**
 * The totals for one debt, computed by the database over the whole history.
 *
 * Independent of pagination by construction: no page is involved, so no page
 * can make the answer wrong.
 */
export async function summarizeDebtPayments(
  householdId: string,
  debtAccountId: string,
): Promise<DebtPaymentTotals> {
  const { data, error } = await getSupabaseClient().rpc('summarize_debt_payments', {
    p_household_id: householdId,
    p_debt_account_id: debtAccountId,
  })
  if (error) throw error

  const row = (Array.isArray(data) ? data : [])[0] as Record<string, unknown> | undefined
  if (
    !row ||
    !isMoneyString(row.principal_paid) ||
    !isMoneyString(row.interest_paid) ||
    !isMoneyString(row.fee_paid) ||
    !isMoneyString(row.total_paid) ||
    !isMoneyString(row.principal_paid_debt) ||
    (row.source_currency !== null && !(typeof row.source_currency === 'string' && CURRENCY.test(row.source_currency))) ||
    (row.debt_currency !== null && !(typeof row.debt_currency === 'string' && CURRENCY.test(row.debt_currency))) ||
    !Number.isInteger(row.source_currency_count) ||
    !Number.isInteger(row.scheduled_fulfilled_count) ||
    !Number.isInteger(row.payment_count) ||
    !Number.isInteger(row.archived_count)
  ) {
    throw new Error('debt payment summary had an unexpected shape')
  }

  return {
    principalPaid: row.principal_paid,
    interestPaid: row.interest_paid,
    feePaid: row.fee_paid,
    totalPaid: row.total_paid,
    sourceCurrency: row.source_currency as string | null,
    sourceCurrencyCount: row.source_currency_count as number,
    principalPaidDebt: row.principal_paid_debt,
    debtCurrency: row.debt_currency as string | null,
    scheduledFulfilledCount: row.scheduled_fulfilled_count as number,
    paymentCount: row.payment_count as number,
    archivedCount: row.archived_count as number,
  }
}
