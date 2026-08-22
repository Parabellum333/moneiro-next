import { getSupabaseClient } from '@/lib/supabase/client'
import type { ChargeKind, PaymentKind } from './model'

/**
 * Premium 1.0 Gate 10-b — this module is the WRITE side of debt payments.
 *
 * `listDebtPayments()` used to live here and read every payment the household
 * had ever made, household-wide and unlimited, so that the Debts tab and the
 * contract page could filter by account in the browser (finding F-10-1). It is
 * gone. Reads now go through `debtPaymentsPageService.ts`: one keyset page of
 * one debt at a time, with the totals computed by the database over the whole
 * history rather than summed from whatever a page happened to load.
 */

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

/**
 * Premium 1.0 Gate 11-b — puts a reversed payment back.
 *
 * The mirror of `archiveDebtPayment`, and the half that never existed. The
 * database re-checks everything the reversal was allowed to assume — restore
 * order, the overpay ceiling, reconciliation locks — so a refusal here is a
 * real statement about the debt and must be shown, not swallowed.
 */
export async function restoreDebtPayment(paymentId: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('restore_debt_payment', {
    p_payment_id: paymentId,
  })
  if (error) throw error
}
