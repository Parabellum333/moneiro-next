export interface ReportFilters {
  householdId: string
  dateFrom: string
  dateTo: string
  accountIds?: string[] | null
  categoryIds?: string[] | null
  currencies?: string[] | null
}

export type ReportTransactionStatus = 'pending' | 'cleared'

export interface CashFlowDailyRow {
  reportDate: string
  currency: string
  status: ReportTransactionStatus
  incomeAmount: string
  expenseAmount: string
  transactionCount: number
}

export interface SpendingByCategoryRow {
  categoryId: string | null
  categoryKey: string | null
  categoryName: string | null
  currency: string
  status: ReportTransactionStatus
  expenseAmount: string
  transactionCount: number
  firstOccurredAt: string
  lastOccurredAt: string
}

export interface NetWorthDailyRow {
  reportDate: string
  currency: string
  netWorth: string
  accountCount: number
  /** Account-effect legs applied through this date; a transfer has two legs. */
  effectCount: number
}

export function reportRpcArgs(filters: ReportFilters) {
  return {
    p_household_id: filters.householdId,
    p_date_from: filters.dateFrom,
    p_date_to: filters.dateTo,
    p_account_ids: filters.accountIds ?? null,
    p_category_ids: filters.categoryIds ?? null,
    p_currencies: filters.currencies ?? null,
  }
}
