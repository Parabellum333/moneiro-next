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

export interface CategoryView {
  id: string
  key: string | null
  name: string | null
  kind: CategoryKind
  is_default: boolean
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
  is_archived: boolean
}

/** Resolves a category's display label: default keys are translated, custom
 *  categories use their stored name. */
export function categoryLabel(
  category: Pick<CategoryView, 'key' | 'name'>,
  translate: (key: string) => string,
): string {
  if (category.key) return translate(`categories.${category.key}`)
  return category.name ?? ''
}
