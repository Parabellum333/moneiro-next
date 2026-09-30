import { getSupabaseClient } from '@/lib/supabase/client'
import type {
  CashFlowDailyRow,
  NetWorthDailyRow,
  ReportDataset,
  ReportFilters,
  ReportTransactionStatus,
  SpendingByCategoryRow,
} from './reportModel'
import { reportRpcArgs } from './reportModel'

type RawRow = Record<string, unknown>

function rowsFrom(data: unknown, surface: string): RawRow[] {
  if (!Array.isArray(data) || data.some((row) => row == null || typeof row !== 'object' || Array.isArray(row))) {
    throw new Error(`${surface} returned an unexpected shape`)
  }
  return data as RawRow[]
}

function text(row: RawRow, key: string): string {
  if (typeof row[key] !== 'string') throw new Error(`report field ${key} must be text`)
  return row[key]
}

function nullableText(row: RawRow, key: string): string | null {
  if (row[key] === null) return null
  return text(row, key)
}

function count(row: RawRow, key: string): number {
  const value = row[key]
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new Error(`report field ${key} must be a safe count`)
  }
  return value
}

function status(row: RawRow): ReportTransactionStatus {
  const value = text(row, 'status')
  if (value !== 'pending' && value !== 'cleared') {
    throw new Error('report field status is invalid')
  }
  return value
}

/** Exact daily income/expense summaries, still separated by currency/status. */
export async function getCashFlowDaily(filters: ReportFilters): Promise<CashFlowDailyRow[]> {
  const { data, error } = await getSupabaseClient().rpc(
    'get_report_cash_flow_daily',
    reportRpcArgs(filters),
  )
  if (error) throw error
  return rowsFrom(data, 'cash-flow report').map((row) => ({
    reportDate: text(row, 'report_date'),
    currency: text(row, 'currency'),
    status: status(row),
    incomeAmount: text(row, 'income_amount'),
    expenseAmount: text(row, 'expense_amount'),
    transactionCount: count(row, 'transaction_count'),
  }))
}

/** Exact expense totals by current category identity, currency and status. */
export async function getSpendingByCategory(
  filters: ReportFilters,
): Promise<SpendingByCategoryRow[]> {
  const { data, error } = await getSupabaseClient().rpc(
    'get_report_spending_by_category',
    reportRpcArgs(filters),
  )
  if (error) throw error
  return rowsFrom(data, 'category-spending report').map((row) => ({
    categoryId: nullableText(row, 'category_id'),
    categoryKey: nullableText(row, 'category_key'),
    categoryName: nullableText(row, 'category_name'),
    currency: text(row, 'currency'),
    status: status(row),
    expenseAmount: text(row, 'expense_amount'),
    transactionCount: count(row, 'transaction_count'),
    firstOccurredAt: text(row, 'first_occurred_at'),
    lastOccurredAt: text(row, 'last_occurred_at'),
  }))
}

/**
 * Exact end-of-day net worth using the same signed account effects as
 * account_balances. Category filters are intentionally inapplicable here.
 */
export async function getNetWorthDaily(filters: ReportFilters): Promise<NetWorthDailyRow[]> {
  const args = reportRpcArgs(filters)
  const { data, error } = await getSupabaseClient().rpc('get_report_net_worth_daily', {
    p_household_id: args.p_household_id,
    p_date_from: args.p_date_from,
    p_date_to: args.p_date_to,
    p_account_ids: args.p_account_ids,
    p_currencies: args.p_currencies,
  })
  if (error) throw error
  return rowsFrom(data, 'net-worth report').map((row) => ({
    reportDate: text(row, 'report_date'),
    currency: text(row, 'currency'),
    netWorth: text(row, 'net_worth'),
    accountCount: count(row, 'account_count'),
    effectCount: count(row, 'effect_count'),
  }))
}

/** Load the three bounded report families for one page request. */
export async function getReportDataset(filters: ReportFilters): Promise<ReportDataset> {
  const [cashFlow, spending, netWorth] = await Promise.all([
    getCashFlowDaily(filters),
    getSpendingByCategory(filters),
    getNetWorthDaily(filters),
  ])
  return { cashFlow, spending, netWorth }
}
