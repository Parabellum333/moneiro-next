import { getSupabaseClient } from '@/lib/supabase/client'
import type { ChargeKind, DebtPaymentView, PaymentKind } from './model'

// Money crosses the RPC boundary as decimal strings (numeric server-side).
const PAYMENT_SELECT =
  'id, debt_account_id, source_account_id, payment_kind, payment_date, ' +
  'source_currency, total_source_amount::text, principal_source_amount::text, ' +
  'interest_source_amount::text, fee_source_amount::text, debt_currency, ' +
  'principal_debt_amount::text, transfer_exchange_rate::text, ' +
  'fulfills_scheduled_payment, notes, is_archived, created_at'

export interface DebtPaymentInput {
  clientRequestId: string
  debtAccountId: string
  sourceAccountId: string
  paymentKind: PaymentKind
  paymentDate: string
  totalSourceAmount: string
  principalSourceAmount: string
  interestSourceAmount: string
  feeSourceAmount: string
  principalDebtAmount: string
  transferExchangeRate: string | null
  fulfillsScheduledPayment: boolean
  notes: string | null
}

export interface CardChargeInput {
  clientRequestId: string
  cardAccountId: string
  chargeKind: ChargeKind
  amount: string
  chargeDate: string
  notes: string | null
}

export async function listDebtPayments(
  householdId: string,
): Promise<DebtPaymentView[]> {
  const { data, error } = await getSupabaseClient()
    .from('debt_payments')
    .select(PAYMENT_SELECT)
    .eq('household_id', householdId)
    .order('payment_date', { ascending: false })
    .returns<DebtPaymentView[]>()
  if (error) throw error
  return data ?? []
}

/** Atomically records principal + interest + fee (retry-safe via the request id). */
export async function recordDebtPayment(input: DebtPaymentInput): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('record_debt_payment', {
    p_client_request_id: input.clientRequestId,
    p_debt_account_id: input.debtAccountId,
    p_source_account_id: input.sourceAccountId,
    p_payment_kind: input.paymentKind,
    p_payment_date: input.paymentDate,
    p_total_source_amount: input.totalSourceAmount,
    p_principal_source_amount: input.principalSourceAmount,
    p_interest_source_amount: input.interestSourceAmount,
    p_fee_source_amount: input.feeSourceAmount,
    p_principal_debt_amount: input.principalDebtAmount,
    p_transfer_exchange_rate: input.transferExchangeRate ?? undefined,
    p_fulfills_scheduled_payment: input.fulfillsScheduledPayment,
    p_notes: input.notes ?? undefined,
  })
  if (error) throw error
  return data as string
}

/** Records interest/fee already charged by the card issuer (increases the debt). */
export async function recordCardCharge(input: CardChargeInput): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('record_card_charge', {
    p_client_request_id: input.clientRequestId,
    p_card_account_id: input.cardAccountId,
    p_charge_kind: input.chargeKind,
    p_amount: input.amount,
    p_charge_date: input.chargeDate,
    p_notes: input.notes ?? undefined,
  })
  if (error) throw error
  return data as string
}

/** Reverses a payment: archives its component transactions and restores the
 *  schedule (refuses if a later payment exists). */
export async function archiveDebtPayment(paymentId: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('archive_debt_payment', {
    p_payment_id: paymentId,
  })
  if (error) throw error
}
