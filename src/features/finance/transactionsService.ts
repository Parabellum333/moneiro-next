import { getSupabaseClient } from '@/lib/supabase/client'
import type { TransactionInsert } from '@/lib/supabase/database.types'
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

const MONEY_SELECT =
  'id, type, status, source, account_id, category_id, amount::text, currency, ' +
  'to_account_id, to_amount::text, to_currency, merchant, description, occurred_at, is_archived'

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
  /** Household base currency, used to snapshot a 1:1 base amount when it matches. */
  baseCurrency: string | null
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
): Promise<void> {
  const sameAsBase = input.baseCurrency === input.currency
  const { error } = await getSupabaseClient()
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
        base_currency: input.baseCurrency,
        exchange_rate: sameAsBase ? '1' : null,
        base_amount: sameAsBase ? input.amount : null,
        merchant: input.merchant,
        description: input.description,
        occurred_at: input.occurredAt,
      }),
    )
  if (error) throw error
}

/**
 * Creates a transfer as a single atomic row holding both legs. The effective
 * cross-currency rate is computed in the database (numeric).
 */
export async function createTransfer(
  householdId: string,
  input: TransferInput,
): Promise<void> {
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
      }),
    )
  if (error) throw error
}

export async function archiveTransaction(id: string): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('transactions')
    .update({ is_archived: true })
    .eq('id', id)
  if (error) throw error
}
