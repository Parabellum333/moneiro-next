import { fromMinorUnits, toMinorUnits } from '@/features/finance/money'

/**
 * "Safe to spend" (bani disponibili) — a pure, testable calculation with exact
 * BigInt money (no Number/parseFloat/IEEE-754). See docs/safe-to-spend.md for
 * the formula and its assumptions.
 */

export interface SpendAccount {
  currency: string
  balance: string
  is_liability: boolean
  is_archived: boolean
  available_for_spending: boolean
}

export interface BudgetReserveRow {
  category_id: string
  month: string // YYYY-MM-01
  planned: string
  spent_cleared: string
  spent_pending: string
}

export interface RecurringBill {
  category_id: string | null
  due_date: string // YYYY-MM-DD
  amount: string
  currency: string
}

export interface ScheduledDebtPayment {
  /** The debt's next_payment_date. */
  due_date: string // YYYY-MM-DD
  /** The contractual instalment (scheduled_payment). */
  amount: string
  currency: string
}

export interface SafeToSpendInput {
  baseCurrency: string
  today: string // YYYY-MM-DD
  accounts: SpendAccount[]
  /** First open income occurrence with due_date >= today, or null. */
  nextIncomeDueDate: string | null
  budgetReserves: BudgetReserveRow[]
  /** Open (planned/overdue) expense occurrences. */
  recurringBills: RecurringBill[]
  /** Scheduled debt instalments due (next_payment_date + scheduled_payment). */
  scheduledDebtPayments: ScheduledDebtPayment[]
}

export type ExclusionReason = 'foreign_account' | 'foreign_bill' | 'foreign_debt'

export interface Exclusion {
  reason: ExclusionReason
  currency: string
  count: number
}

export interface SafeToSpendResult {
  availableBalance: string
  budgetReserved: string
  billsUncovered: string
  /** Scheduled debt instalments due within the horizon (base currency). */
  debtPaymentsDue: string
  safeToSpend: string
  /** Positive shortfall when the raw result is negative; otherwise "0.0000". */
  deficit: string
  horizonEnd: string
  usedThirtyDayFallback: boolean
  nextIncomeDueDate: string | null
  exclusions: Exclusion[]
}

const bigMax = (a: bigint, b: bigint): bigint => (a > b ? a : b)

/** Adds days to a YYYY-MM-DD calendar date using UTC (no time-zone drift). */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number)
  const dt = new Date(Date.UTC(y!, (m ?? 1) - 1, d ?? 1))
  dt.setUTCDate(dt.getUTCDate() + days)
  return dt.toISOString().slice(0, 10)
}

/** First day of the month for a YYYY-MM-DD date. */
export function firstOfMonth(date: string): string {
  return `${date.slice(0, 7)}-01`
}

function tallyForeign(map: Map<string, number>, currency: string): void {
  map.set(currency, (map.get(currency) ?? 0) + 1)
}

export function computeSafeToSpend(input: SafeToSpendInput): SafeToSpendResult {
  const base = input.baseCurrency

  // A. Starting available balance — eligible accounts in the base currency.
  let available = 0n
  const foreignAccounts = new Map<string, number>()
  for (const a of input.accounts) {
    if (a.is_archived || a.is_liability || !a.available_for_spending) continue
    if (a.currency === base) available += toMinorUnits(a.balance)
    else tallyForeign(foreignAccounts, a.currency)
  }

  // B. Horizon: next income due date, else 30 days.
  const usedThirtyDayFallback = !input.nextIncomeDueDate
  const horizonEnd = input.nextIncomeDueDate ?? addDays(input.today, 30)
  const startMonth = firstOfMonth(input.today)
  const endMonth = firstOfMonth(horizonEnd)

  // C. Budget reserves per (category, month) within the horizon.
  const reserveByKey = new Map<string, bigint>()
  let budgetReserved = 0n
  for (const r of input.budgetReserves) {
    if (r.month < startMonth || r.month > endMonth) continue
    const reserve = bigMax(
      toMinorUnits(r.planned) -
        toMinorUnits(r.spent_cleared) -
        toMinorUnits(r.spent_pending),
      0n,
    )
    reserveByKey.set(`${r.category_id}|${r.month}`, reserve)
    budgetReserved += reserve
  }

  // D. Recurring bills up to the horizon, grouped by (category, month), so we
  //    only subtract the part not already reserved by the budget.
  const foreignBills = new Map<string, number>()
  const billsByKey = new Map<string, bigint>()
  for (const b of input.recurringBills) {
    if (b.due_date > horizonEnd) continue
    if (b.currency !== base) {
      tallyForeign(foreignBills, b.currency)
      continue
    }
    const month = firstOfMonth(b.due_date)
    const key = `${b.category_id ?? '∅'}|${month}`
    billsByKey.set(key, (billsByKey.get(key) ?? 0n) + toMinorUnits(b.amount))
  }

  let billsUncovered = 0n
  for (const [key, sum] of billsByKey) {
    const [cat, month] = key.split('|')
    if (cat === '∅') {
      billsUncovered += sum // bills without a category are subtracted in full
      continue
    }
    const reserve = reserveByKey.get(`${cat}|${month}`) ?? 0n
    billsUncovered += bigMax(sum - reserve, 0n) // only the excess beyond reserve
  }

  // E. Scheduled debt instalments due within the horizon (base currency only).
  //    Only the contractual instalment is an obligation; extra payments are not,
  //    and estimated interest is never counted as a spent expense. Once a
  //    payment advances next_payment_date past the horizon it stops counting.
  const foreignDebts = new Map<string, number>()
  let debtPaymentsDue = 0n
  for (const d of input.scheduledDebtPayments) {
    if (d.due_date > horizonEnd) continue
    if (d.currency !== base) {
      tallyForeign(foreignDebts, d.currency)
      continue
    }
    debtPaymentsDue += toMinorUnits(d.amount)
  }

  // F. Result. Never invent a positive number: clamp to 0 and surface a deficit.
  const raw = available - budgetReserved - billsUncovered - debtPaymentsDue
  const safe = raw > 0n ? raw : 0n
  const deficit = raw < 0n ? -raw : 0n

  const exclusions: Exclusion[] = [
    ...[...foreignAccounts].map(([currency, count]) => ({
      reason: 'foreign_account' as const,
      currency,
      count,
    })),
    ...[...foreignBills].map(([currency, count]) => ({
      reason: 'foreign_bill' as const,
      currency,
      count,
    })),
    ...[...foreignDebts].map(([currency, count]) => ({
      reason: 'foreign_debt' as const,
      currency,
      count,
    })),
  ]

  return {
    availableBalance: fromMinorUnits(available),
    budgetReserved: fromMinorUnits(budgetReserved),
    billsUncovered: fromMinorUnits(billsUncovered),
    debtPaymentsDue: fromMinorUnits(debtPaymentsDue),
    safeToSpend: fromMinorUnits(safe),
    deficit: fromMinorUnits(deficit),
    horizonEnd,
    usedThirtyDayFallback,
    nextIncomeDueDate: input.nextIncomeDueDate,
    exclusions,
  }
}
