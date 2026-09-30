import { getSupabaseClient } from '@/lib/supabase/client'
import type { TransactionInsert, TransactionUpdate } from '@/lib/supabase/database.types'
import type {
  TransactionStatus,
  TransactionType,
  TransactionView,
} from './model'

/**
 * Payloads carry money as decimal strings. PostgREST accepts strings for
 * numeric columns and keeps them exact; we cast at the boundary so the rest of
 * the app never touches monetary floats.
 */
function asInsert(row: Record<string, unknown>): TransactionInsert {
  return row as unknown as TransactionInsert
}
function asUpdate(row: Record<string, unknown>): TransactionUpdate {
  return row as unknown as TransactionUpdate
}

const MONEY_SELECT =
  'id, type, status, source, account_id, category_id, amount::text, currency, ' +
  'to_account_id, to_amount::text, to_currency, merchant, description, occurred_at, base_amount::text, is_archived'

export interface IncomeExpenseInput {
  type: Extract<TransactionType, 'income' | 'expense'>
  accountId: string
  currency: string
  amount: string
  categoryId: string | null
  merchant: string | null
  description: string | null
  occurredAt: string
  status: TransactionStatus
  /** Optional base-currency FX provenance when the account currency differs from
   *  the household base currency (Etapa 3C.6). The rate itself is `exchangeRate`. */
  fxRateId?: string | null
  exchangeRate?: string | null
  exchangeRateOrigin?: string | null
  exchangeRateDate?: string | null
  exchangeRateProvider?: string | null
}

export interface TransferInput {
  fromAccountId: string
  toAccountId: string
  fromCurrency: string
  toCurrency: string
  fromAmount: string
  toAmount: string
  description: string | null
  occurredAt: string
  status: TransactionStatus
  /** Optional FX provenance for a cross-currency transfer (Etapa 3C.6). */
  transferFxRateId?: string | null
  transferExchangeRateOrigin?: string | null
  transferExchangeRateDate?: string | null
  transferExchangeRateProvider?: string | null
}

export async function listTransactions(
  householdId: string,
  limit = 100,
): Promise<TransactionView[]> {
  const { data, error } = await getSupabaseClient()
    .from('transactions')
    .select(MONEY_SELECT)
    .eq('household_id', householdId)
    .eq('is_archived', false)
    .order('occurred_at', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(limit)
    .returns<TransactionView[]>()
  if (error) throw error
  return data ?? []
}

export async function createIncomeOrExpense(
  householdId: string,
  input: IncomeExpenseInput,
): Promise<string | undefined> {
  // The base-currency snapshot (base_currency / exchange_rate / base_amount) is
  // set by the database trigger from the household's base currency — never
  // invented client-side. When the user recorded a base-conversion rate for a
  // foreign-currency transaction we send its provenance (Etapa 3C.6); otherwise
  // we send nothing and the trigger decides (same currency ⇒ 1:1).
  const fx =
    input.exchangeRateOrigin != null
      ? {
          fx_rate_id: input.fxRateId ?? null,
          exchange_rate: input.exchangeRate ?? null,
          exchange_rate_origin: input.exchangeRateOrigin,
          exchange_rate_date: input.exchangeRateDate ?? null,
          exchange_rate_provider: input.exchangeRateProvider ?? null,
        }
      : {}
  const { data, error } = await getSupabaseClient()
    .from('transactions')
    .insert(
      asInsert({
        household_id: householdId,
        type: input.type,
        status: input.status,
        source: 'manual',
        account_id: input.accountId,
        category_id: input.categoryId,
        amount: input.amount,
        currency: input.currency,
        merchant: input.merchant,
        description: input.description,
        occurred_at: input.occurredAt,
        ...fx,
      }),
    )
    // Track C, CI-C2 — the new id lets the caller attach tags right away.
    .select('id')
    .single()
  if (error) throw error
  return data?.id
}

/**
 * Creates a transfer as a single atomic row holding both legs. The effective
 * cross-currency rate is computed in the database (numeric).
 */
export async function createTransfer(
  householdId: string,
  input: TransferInput,
): Promise<void> {
  // FX provenance is sent only for a cross-currency transfer where the user
  // recorded WHERE the rate came from. The DB guard validates it: a provider
  // origin links an fx_rate snapshot; bank/manual carry none. Absent provenance
  // leaves the insert exactly as before (effective rate still computed in the DB).
  const fx =
    input.transferExchangeRateOrigin != null
      ? {
          transfer_fx_rate_id: input.transferFxRateId ?? null,
          transfer_exchange_rate_origin: input.transferExchangeRateOrigin,
          transfer_exchange_rate_date: input.transferExchangeRateDate ?? null,
          transfer_exchange_rate_provider: input.transferExchangeRateProvider ?? null,
        }
      : {}
  const { error } = await getSupabaseClient()
    .from('transactions')
    .insert(
      asInsert({
        household_id: householdId,
        type: 'transfer',
        status: input.status,
        source: 'manual',
        account_id: input.fromAccountId,
        amount: input.fromAmount,
        currency: input.fromCurrency,
        to_account_id: input.toAccountId,
        to_amount: input.toAmount,
        to_currency: input.toCurrency,
        description: input.description,
        occurred_at: input.occurredAt,
        ...fx,
      }),
    )
  if (error) throw error
}

/**
 * Micro-etapa 5B.1 — edits an income/expense in place.
 *
 * The currency is NEVER sent: `(account_id, currency) → accounts(id, currency)`
 * forces the pair to move together, and a stored base-conversion rate belongs to
 * one specific currency. The form therefore only offers accounts in the
 * transaction's own currency, and the currency column stays exactly as it was.
 *
 * The derived columns (`base_currency`, `base_amount`, `transfer_exchange_rate`)
 * are recomputed by the `set_transaction_rates` trigger on UPDATE, and the FX
 * provenance columns are left untouched so a recorded rate keeps its snapshot —
 * no monetary value is ever computed in JavaScript.
 */
export interface IncomeExpenseEdit {
  type: Extract<TransactionType, 'income' | 'expense'>
  accountId: string
  amount: string
  categoryId: string | null
  merchant: string | null
  description: string | null
  occurredAt: string
}

export async function updateIncomeOrExpense(id: string, input: IncomeExpenseEdit): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('transactions')
    .update(
      asUpdate({
        type: input.type,
        account_id: input.accountId,
        category_id: input.categoryId,
        amount: input.amount,
        merchant: input.merchant,
        description: input.description,
        occurred_at: input.occurredAt,
      }),
    )
    .eq('id', id)
  if (error) throw error
}

/**
 * Edits a transfer. Both legs live in a single row, so one statement updates
 * them together — the two sides can never be saved apart. Currencies are not
 * sent, for the same reason as above (each account keeps its own).
 */
export interface TransferEdit {
  fromAccountId: string
  toAccountId: string
  fromAmount: string
  toAmount: string
  description: string | null
  occurredAt: string
}

export async function updateTransfer(id: string, input: TransferEdit): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('transactions')
    .update(
      asUpdate({
        account_id: input.fromAccountId,
        amount: input.fromAmount,
        to_account_id: input.toAccountId,
        to_amount: input.toAmount,
        description: input.description,
        occurred_at: input.occurredAt,
      }),
    )
    .eq('id', id)
  if (error) throw error
}

/**
 * Edits an adjustment in place. An adjustment has no income/expense/transfer
 * shape: `type` is never sent (it stays `'adjustment'`), and `category_id` and
 * `currency` are never sent either — `transactions_category_shape` requires a
 * null category for this type, and the account/currency pairing that created
 * the correction must not move. Only the amount (which may be negative — the
 * DB's `transactions_amount_sign` check exempts adjustments), the date and the
 * reason (`description`) are editable.
 */
export interface AdjustmentEdit {
  amount: string
  occurredAt: string
  description: string | null
}

export async function updateAdjustment(id: string, input: AdjustmentEdit): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('transactions')
    .update(
      asUpdate({
        amount: input.amount,
        occurred_at: input.occurredAt,
        description: input.description,
      }),
    )
    .eq('id', id)
  if (error) throw error
}

/** Soft archive through the checked lifecycle RPC. The row is kept for audit
 *  and history; a transfer's two legs remain one atomic row. */
export async function archiveTransaction(id: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('archive_transaction', {
    p_transaction_id: id,
  })
  if (error) throw error
}

/** Restores the exact archived row. Parent-owned transactions are deliberately
 *  refused by the database and must be restored through their owning feature. */
export async function restoreTransaction(id: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('restore_transaction', {
    p_transaction_id: id,
  })
  if (error) throw error
}
