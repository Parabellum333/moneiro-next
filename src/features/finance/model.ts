/** Finance domain types. Money fields are decimal strings (never floats). */

export const ACCOUNT_TYPES = [
  'cash',
  'checking',
  'savings',
  'card',
  'loan',
  'investment',
  'ewallet',
  'other',
] as const
export type AccountType = (typeof ACCOUNT_TYPES)[number]

export type TransactionType = 'income' | 'expense' | 'transfer' | 'adjustment'
export type TransactionStatus = 'pending' | 'cleared'
export type TransactionSource = 'manual' | 'import' | 'receipt'
export type CategoryKind = 'income' | 'expense'

/** Default category keys — must mirror the ensure_personal_setup() seed. */
export const DEFAULT_INCOME_CATEGORY_KEYS = [
  'salary',
  'business',
  'gifts',
  'other_income',
] as const
export const DEFAULT_EXPENSE_CATEGORY_KEYS = [
  'groceries',
  'dining',
  'transport',
  'housing',
  'utilities',
  'health',
  'shopping',
  'entertainment',
  'education',
  'travel',
  'fees',
  'other_expense',
] as const

export interface AccountView {
  id: string
  name: string
  type: AccountType
  currency: string
  initial_balance: string
  institution: string | null
  include_in_net_worth: boolean
  /** Card/loan (and optionally "other") are liabilities; their balance is
   *  negative (money owed). Net worth is the sum of signed balances. */
  is_liability: boolean
  /** Counts toward "safe to spend". Only assets of an eligible type. */
  available_for_spending: boolean
  is_archived: boolean
  /** Current balance in the account's own currency (derived in the DB). */
  balance: string
  /** Overdraft credit line for a checking account (never spendable money). */
  overdraft_limit: string | null
}

/** Asset/liability semantics by account type ("other" is user-chosen). */
export const LIABILITY_TYPES: readonly AccountType[] = ['card', 'loan']
export const ASSET_TYPES: readonly AccountType[] = [
  'cash',
  'checking',
  'savings',
  'investment',
  'ewallet',
]

/** Account types eligible to be marked "available for spending". */
export const SPENDABLE_TYPES: readonly AccountType[] = [
  'cash',
  'checking',
  'savings',
  'ewallet',
]
/** Types spendable by default (savings defaults off; the user can enable it). */
export const SPENDABLE_DEFAULT_ON: readonly AccountType[] = [
  'cash',
  'checking',
  'ewallet',
]

// --- Savings products (1:1 with a savings asset account) --------------------

export const SAVINGS_KINDS = ['flexible', 'term_deposit'] as const
export type SavingsKind = (typeof SAVINGS_KINDS)[number]

export const COMPOUNDING_FREQUENCIES = [
  'daily',
  'monthly',
  'quarterly',
  'annually',
  'none',
] as const
export type CompoundingFrequency = (typeof COMPOUNDING_FREQUENCIES)[number]

export const CONTRIBUTION_FREQUENCIES = ['weekly', 'biweekly', 'monthly'] as const
export type ContributionFrequency = (typeof CONTRIBUTION_FREQUENCIES)[number]

/** Money/rate fields are decimal strings; dates are YYYY-MM-DD (no time zone). */
export interface SavingsDetailView {
  id: string
  household_id: string
  account_id: string
  savings_kind: SavingsKind
  apy: string
  compounding: CompoundingFrequency
  start_date: string | null
  maturity_date: string | null
  goal_amount: string | null
  goal_date: string | null
  planned_contribution: string | null
  contribution_frequency: ContributionFrequency | null
  notice_period_days: number | null
  is_archived: boolean
  // Contract terms (Etapa 3C.4)
  product_type: 'savings_account' | 'term_deposit' | 'emergency_fund' | 'cash_reserve' | 'other'
  rate_type: 'fixed' | 'variable' | 'zero_interest'
  rate_kind: 'APR' | 'APY'
  interest_method: 'simple' | 'compound'
  interest_payout_frequency: string | null
  term_months: number | null
  auto_renewal: boolean
  early_withdrawal_penalty_type: 'none' | 'fixed' | 'percentage'
  early_withdrawal_penalty_value: string | null
  withholding_tax_rate: string | null
  contract_status: 'incomplete' | 'complete'
}

export interface CategoryView {
  id: string
  key: string | null
  name: string | null
  kind: CategoryKind
  is_default: boolean
  is_essential: boolean
  is_archived: boolean
}

export interface TransactionView {
  id: string
  type: TransactionType
  status: TransactionStatus
  source: TransactionSource
  account_id: string
  category_id: string | null
  amount: string
  currency: string
  to_account_id: string | null
  to_amount: string | null
  to_currency: string | null
  merchant: string | null
  description: string | null
  occurred_at: string
  base_amount: string | null
  is_archived: boolean
}

/** Resolves a category's display label: default keys are translated, custom
 *  categories use their stored name. */
export function categoryLabel(
  category: Pick<CategoryView, 'key' | 'name'>,
  translate: (key: string) => string,
): string {
  if (category.key) return translate(`money:categories.${category.key}`)
  return category.name ?? ''
}

/**
 * A SYSTEM category is one Moneiro seeded: it carries a stable translated `key`
 * (or the default flag). The user may neither rename nor archive it — the
 * database enforces that, and the UI shows it read-only (Micro-etapa 5B.1).
 */
export function isSystemCategory(category: Pick<CategoryView, 'key' | 'is_default'>): boolean {
  return category.key !== null || category.is_default
}
