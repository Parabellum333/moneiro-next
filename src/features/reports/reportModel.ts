export interface ReportFilters {
  householdId: string
  dateFrom: string
  dateTo: string
  accountIds?: string[] | null
  categoryIds?: string[] | null
  currencies?: string[] | null
}

export interface ReportDataset {
  cashFlow: CashFlowDailyRow[]
  spending: SpendingByCategoryRow[]
  netWorth: NetWorthDailyRow[]
}

export type ReportStatusFilter = ReportTransactionStatus | 'all'

export interface ReportSelection {
  dateFrom: string
  dateTo: string
  accountIds: string[]
  categoryIds: string[]
  currencies: string[]
  status: ReportStatusFilter
}

export interface CashFlowSummary {
  currency: string
  incomeAmount: string
  expenseAmount: string
  transactionCount: number
}

export interface CategorySummary {
  categoryId: string | null
  categoryKey: string | null
  categoryName: string | null
  currency: string
  expenseAmount: string
  transactionCount: number
  firstOccurredAt: string
  lastOccurredAt: string
}

export interface CashFlowPoint {
  reportDate: string
  currency: string
  incomeAmount: string
  expenseAmount: string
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

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const DAY_MS = 86_400_000

function epochDay(value: string): number | null {
  if (!ISO_DATE.test(value)) return null
  const [year, month, day] = value.split('-').map(Number)
  const utc = Date.UTC(year!, month! - 1, day!)
  const check = new Date(utc)
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month! - 1 ||
    check.getUTCDate() !== day
  ) return null
  return Math.trunc(utc / DAY_MS)
}

function isoFromEpochDay(value: number): string {
  return new Date(value * DAY_MS).toISOString().slice(0, 10)
}

export function reportRangeError(dateFrom: string, dateTo: string): 'invalid' | 'too_long' | null {
  const from = epochDay(dateFrom)
  const to = epochDay(dateTo)
  if (from == null || to == null || from > to) return 'invalid'
  if (to - from > 365) return 'too_long'
  return null
}

/** The default overview is the household's latest 30 calendar days, inclusive. */
export function defaultReportSelection(today: string): ReportSelection {
  const to = epochDay(today)
  if (to == null) throw new Error('report today is invalid')
  return {
    dateFrom: isoFromEpochDay(to - 29),
    dateTo: today,
    accountIds: [],
    categoryIds: [],
    currencies: [],
    status: 'cleared',
  }
}

/** Equal-length interval immediately before the selected range. */
export function previousReportSelection(selection: ReportSelection): ReportSelection {
  const from = epochDay(selection.dateFrom)
  const to = epochDay(selection.dateTo)
  if (from == null || to == null || from > to) throw new Error('report date range is invalid')
  const length = to - from + 1
  const previousTo = from - 1
  return {
    ...selection,
    dateFrom: isoFromEpochDay(previousTo - length + 1),
    dateTo: isoFromEpochDay(previousTo),
  }
}

function unique(values: string[]): string[] {
  return [...new Set(values)].sort()
}

export function reportFiltersFromSelection(
  householdId: string,
  selection: ReportSelection,
): ReportFilters {
  const accountIds = unique(selection.accountIds)
  const categoryIds = unique(selection.categoryIds)
  const currencies = unique(selection.currencies.map((currency) => currency.toUpperCase()))
  return {
    householdId,
    dateFrom: selection.dateFrom,
    dateTo: selection.dateTo,
    accountIds: accountIds.length ? accountIds : null,
    categoryIds: categoryIds.length ? categoryIds : null,
    currencies: currencies.length ? currencies : null,
  }
}

function includeStatus(status: ReportTransactionStatus, filter: ReportStatusFilter): boolean {
  return filter === 'all' || status === filter
}

function toScaled(value: string): bigint {
  const negative = value.startsWith('-')
  const [integer = '0', fraction = ''] = value.replace(/^-/, '').split('.')
  const scaled = BigInt(integer) * 10_000n + BigInt((fraction + '0000').slice(0, 4))
  return negative ? -scaled : scaled
}

function addExact(left: string, right: string): string {
  const total = toScaled(left) + toScaled(right)
  const negative = total < 0n
  const absolute = negative ? -total : total
  return `${negative ? '-' : ''}${absolute / 10_000n}.${(absolute % 10_000n).toString().padStart(4, '0')}`
}

export function cashFlowSummary(
  rows: CashFlowDailyRow[],
  filter: ReportStatusFilter,
): CashFlowSummary[] {
  const byCurrency = new Map<string, CashFlowSummary>()
  for (const row of rows) {
    if (!includeStatus(row.status, filter)) continue
    const current = byCurrency.get(row.currency) ?? {
      currency: row.currency,
      incomeAmount: '0.0000',
      expenseAmount: '0.0000',
      transactionCount: 0,
    }
    current.incomeAmount = addExact(current.incomeAmount, row.incomeAmount)
    current.expenseAmount = addExact(current.expenseAmount, row.expenseAmount)
    current.transactionCount += row.transactionCount
    byCurrency.set(row.currency, current)
  }
  return [...byCurrency.values()].sort((a, b) => a.currency.localeCompare(b.currency))
}

export function cashFlowPoints(
  rows: CashFlowDailyRow[],
  filter: ReportStatusFilter,
): CashFlowPoint[] {
  const points = new Map<string, CashFlowPoint>()
  for (const row of rows) {
    if (!includeStatus(row.status, filter)) continue
    const key = `${row.reportDate}\u0000${row.currency}`
    const point = points.get(key) ?? {
      reportDate: row.reportDate,
      currency: row.currency,
      incomeAmount: '0.0000',
      expenseAmount: '0.0000',
    }
    point.incomeAmount = addExact(point.incomeAmount, row.incomeAmount)
    point.expenseAmount = addExact(point.expenseAmount, row.expenseAmount)
    points.set(key, point)
  }
  return [...points.values()].sort((a, b) =>
    a.reportDate.localeCompare(b.reportDate) || a.currency.localeCompare(b.currency),
  )
}

export function categorySummary(
  rows: SpendingByCategoryRow[],
  filter: ReportStatusFilter,
): CategorySummary[] {
  const summaries = new Map<string, CategorySummary>()
  for (const row of rows) {
    if (!includeStatus(row.status, filter)) continue
    const identity = row.categoryId ?? 'uncategorized'
    const key = `${identity}\u0000${row.currency}`
    const summary = summaries.get(key) ?? {
      categoryId: row.categoryId,
      categoryKey: row.categoryKey,
      categoryName: row.categoryName,
      currency: row.currency,
      expenseAmount: '0.0000',
      transactionCount: 0,
      firstOccurredAt: row.firstOccurredAt,
      lastOccurredAt: row.lastOccurredAt,
    }
    summary.expenseAmount = addExact(summary.expenseAmount, row.expenseAmount)
    summary.transactionCount += row.transactionCount
    if (row.firstOccurredAt < summary.firstOccurredAt) summary.firstOccurredAt = row.firstOccurredAt
    if (row.lastOccurredAt > summary.lastOccurredAt) summary.lastOccurredAt = row.lastOccurredAt
    summaries.set(key, summary)
  }
  return [...summaries.values()].sort((a, b) => {
    const currencyOrder = a.currency.localeCompare(b.currency)
    if (currencyOrder) return currencyOrder
    const amountA = toScaled(a.expenseAmount)
    const amountB = toScaled(b.expenseAmount)
    if (amountA !== amountB) return amountA > amountB ? -1 : 1
    return (a.categoryId ?? '').localeCompare(b.categoryId ?? '')
  })
}

export function endingNetWorth(rows: NetWorthDailyRow[]): NetWorthDailyRow[] {
  const lastDate = rows.reduce<string | null>(
    (latest, row) => latest == null || row.reportDate > latest ? row.reportDate : latest,
    null,
  )
  if (lastDate == null) return []
  return rows
    .filter((row) => row.reportDate === lastDate)
    .sort((a, b) => a.currency.localeCompare(b.currency))
}
