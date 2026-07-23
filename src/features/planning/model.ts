/** Planning domain types. Money fields are decimal strings (never floats). */

export const FREQUENCIES = [
  'weekly',
  'biweekly',
  'monthly',
  'quarterly',
  'yearly',
] as const
export type Frequency = (typeof FREQUENCIES)[number]

export type RecurringKind = 'expense' | 'income' | 'transfer'
export type RuleStatus = 'active' | 'suspended' | 'archived'
export type OccurrenceStatus = 'planned' | 'paid' | 'skipped' | 'overdue'
export type BudgetStatus = 'active' | 'archived'
export type { DebtStrategy } from './debtPayoff'

export interface RecurringRuleView {
  id: string
  household_id: string
  kind: RecurringKind
  account_id: string
  category_id: string | null
  amount: string
  currency: string
  to_account_id: string | null
  to_amount: string | null
  to_currency: string | null
  merchant: string | null
  description: string | null
  frequency: Frequency
  start_date: string
  end_date: string | null
  /** Earliest still-open occurrence, or null when none is generated/open. */
  next_due_date: string | null
  status: RuleStatus
}

export interface OccurrenceView {
  id: string
  rule_id: string
  due_date: string
  status: OccurrenceStatus
  transaction_id: string | null
}

/** Derives the effective status: a planned, past-due occurrence reads overdue.
 *  `today` is a YYYY-MM-DD calendar date (no time zone). */
export function effectiveOccurrenceStatus(
  occurrence: Pick<OccurrenceView, 'status' | 'due_date'>,
  today: string,
): OccurrenceStatus {
  if (occurrence.status === 'planned' && occurrence.due_date < today) {
    return 'overdue'
  }
  return occurrence.status
}

export interface BudgetPeriodView {
  id: string
  household_id: string
  month: string
  currency: string
  status: BudgetStatus
}

export interface BudgetProgressView {
  allocation_id: string
  period_id: string
  category_id: string
  month: string
  currency: string
  planned: string
  spent_cleared: string
  spent_pending: string
  remaining: string
  unconverted_count: number
}

export interface DebtDetailView {
  id: string
  household_id: string
  account_id: string
  creditor: string | null
  initial_principal: string | null
  apr: string
  min_payment: string | null
  due_day: number | null
  statement_day: number | null
  start_date: string | null
  strategy: 'minimum' | 'snowball' | 'avalanche' | null
  is_archived: boolean
}
