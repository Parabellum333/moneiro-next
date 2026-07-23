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

// --- Debt product terms (card + loan) ---------------------------------------

/** Loan sub-types; a card uses product_kind 'card'. */
export const LOAN_PRODUCT_KINDS = [
  'personal',
  'mortgage',
  'auto',
  'student',
  'credit_line',
  'other',
] as const
export type LoanProductKind = (typeof LOAN_PRODUCT_KINDS)[number]
export type DebtProductKind = LoanProductKind | 'card'

export const INTEREST_RATE_TYPES = ['fixed', 'variable', 'zero_interest'] as const
export type InterestRateType = (typeof INTEREST_RATE_TYPES)[number]

export const PAYMENT_FREQUENCIES = [
  'weekly',
  'biweekly',
  'monthly',
  'quarterly',
  'annually',
] as const
export type PaymentFrequency = (typeof PAYMENT_FREQUENCIES)[number]

export const AMORTIZATION_METHODS = [
  'annuity',
  'equal_principal',
  'interest_only',
  'balloon',
  'manual',
] as const
export type AmortizationMethodKey = (typeof AMORTIZATION_METHODS)[number]

export const INTEREST_CALC_METHODS = ['nominal_periodic', 'daily_actual'] as const
export type InterestCalcMethod = (typeof INTEREST_CALC_METHODS)[number]

export const PREPAYMENT_PENALTY_TYPES = ['none', 'percent', 'fixed'] as const
export type PrepaymentPenaltyType = (typeof PREPAYMENT_PENALTY_TYPES)[number]

export const RATE_PERIOD_SOURCES = ['contract', 'lender_notice', 'manual'] as const
export type RatePeriodSource = (typeof RATE_PERIOD_SOURCES)[number]

export type ContractStatus = 'incomplete' | 'complete'

export const MIN_PAYMENT_MODES = ['fixed', 'percent', 'percent_or_floor'] as const
export type MinPaymentMode = (typeof MIN_PAYMENT_MODES)[number]

export interface DebtDetailView {
  id: string
  household_id: string
  account_id: string
  product_kind: DebtProductKind | null
  creditor: string | null
  initial_principal: string | null
  apr: string
  interest_rate_type: InterestRateType | null
  min_payment: string | null
  min_payment_mode: MinPaymentMode | null
  min_payment_percent: string | null
  min_payment_floor: string | null
  due_day: number | null
  statement_day: number | null
  start_date: string | null
  strategy: 'minimum' | 'snowball' | 'avalanche' | null
  // Loan amortization / schedule
  term_months: number | null
  maturity_date: string | null
  scheduled_payment: string | null
  payment_frequency: PaymentFrequency | null
  next_payment_date: string | null
  rate_reset_date: string | null
  // Card terms
  credit_limit: string | null
  annual_fee: string | null
  grace_period_days: number | null
  promo_apr: string | null
  promo_end_date: string | null
  allows_extra_payment: boolean
  // Payment engine (Etapa 3C.2)
  last_payment_date: string | null
  interest_basis: 'actual_365' | 'actual_360' | null
  // Contract (Etapa 3C.3)
  first_payment_date: string | null
  original_term_installments: number | null
  remaining_installments: number | null
  amortization_method: AmortizationMethodKey | null
  interest_calculation_method: InterestCalcMethod | null
  interest_only_installments: number | null
  balloon_amount: string | null
  periodic_fee: string | null
  prepayment_penalty_type: PrepaymentPenaltyType | null
  prepayment_penalty_value: string | null
  contract_status: ContractStatus
  is_archived: boolean
}

/** A variable-rate period in a debt's rate history (money/rates are strings). */
export interface DebtRatePeriodView {
  id: string
  debt_detail_id: string
  effective_from: string
  annual_rate: string
  source: RatePeriodSource
  note: string | null
}

// --- Debt payments (Etapa 3C.2) ---------------------------------------------

export const PAYMENT_KINDS = ['scheduled', 'extra', 'card_payment'] as const
export type PaymentKind = (typeof PAYMENT_KINDS)[number]
export type ChargeKind = 'interest' | 'fee'

/** A recorded debt payment: principal + interest + fee, with its component
 *  transactions. Money fields are decimal strings. */
export interface DebtPaymentView {
  id: string
  debt_account_id: string
  source_account_id: string
  payment_kind: PaymentKind
  payment_date: string
  source_currency: string
  total_source_amount: string
  principal_source_amount: string
  interest_source_amount: string
  fee_source_amount: string
  debt_currency: string
  principal_debt_amount: string
  transfer_exchange_rate: string | null
  fulfills_scheduled_payment: boolean
  notes: string | null
  is_archived: boolean
  created_at: string
}
