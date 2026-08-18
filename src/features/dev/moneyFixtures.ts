import type { AccountView, CategoryView, TransactionView } from '@/features/finance/model'

/**
 * Premium 1.0 Gate 9a — deterministic, entirely synthetic fixtures for the
 * dev-only Money preview (`/dev/app-shell/money-*`).
 *
 * Dev-only: imported exclusively from `AppShellPreviewHarness.tsx`, itself
 * routed only under `import.meta.env.DEV || VITE_E2E` (`src/app/routes.tsx`),
 * so it is stripped from a real production build — proven by
 * `devRoutesIsolation.test.ts` and by a direct grep of `dist/`.
 *
 * Contains no real person, no real account, no real balance and no real
 * merchant; every date is a hard-coded constant so a screenshot taken today
 * and one taken next month are byte-identical. Nothing here contacts a
 * backend, and nothing here computes money — the fixtures are the data, the
 * real components do the rest.
 */

const account = (
  over: Partial<AccountView> & Pick<AccountView, 'id' | 'name' | 'currency' | 'balance'>,
): AccountView => ({
  type: 'checking',
  initial_balance: '0',
  institution: null,
  include_in_net_worth: true,
  is_liability: false,
  available_for_spending: false,
  is_archived: false,
  overdraft_limit: null,
  ...over,
})

export const RON_ACCOUNTS: AccountView[] = [
  account({
    id: 'acc-checking',
    name: 'Fixture checking',
    currency: 'RON',
    balance: '8420.5000',
    institution: 'Fixture Bank',
    available_for_spending: true,
  }),
  account({
    id: 'acc-savings',
    name: 'Fixture savings',
    currency: 'RON',
    balance: '15200.0000',
    type: 'savings',
    institution: 'Fixture Bank',
  }),
  account({
    id: 'acc-cash',
    name: 'Fixture cash',
    currency: 'RON',
    balance: '340.0000',
    type: 'cash',
    available_for_spending: true,
  }),
  account({
    id: 'acc-card',
    name: 'Fixture card',
    currency: 'RON',
    balance: '-1250.0000',
    type: 'card',
    is_liability: true,
    institution: 'Fixture Bank',
  }),
  account({
    id: 'acc-archived',
    name: 'Fixture closed account',
    currency: 'RON',
    balance: '0.0000',
    is_archived: true,
  }),
]

export const EUR_ACCOUNT: AccountView = account({
  id: 'acc-eur',
  name: 'Fixture EUR account',
  currency: 'EUR',
  balance: '1800.0000',
  institution: 'Fixture Bank',
  available_for_spending: true,
})

export const FIXTURE_CATEGORIES: CategoryView[] = [
  { id: 'cat-groceries', key: 'groceries', name: null, kind: 'expense', is_default: true, is_essential: true, is_archived: false },
  { id: 'cat-transport', key: 'transport', name: null, kind: 'expense', is_default: true, is_essential: true, is_archived: false },
  { id: 'cat-housing', key: 'housing', name: null, kind: 'expense', is_default: true, is_essential: true, is_archived: false },
  { id: 'cat-other', key: 'other_expense', name: null, kind: 'expense', is_default: true, is_essential: false, is_archived: false },
  { id: 'cat-salary', key: 'salary', name: null, kind: 'income', is_default: true, is_essential: false, is_archived: false },
]

const txn = (
  over: Partial<TransactionView> & Pick<TransactionView, 'id' | 'merchant' | 'amount' | 'occurred_at'>,
): TransactionView => ({
  type: 'expense',
  status: 'cleared',
  source: 'manual',
  account_id: 'acc-checking',
  category_id: 'cat-other',
  currency: 'RON',
  to_account_id: null,
  to_amount: null,
  to_currency: null,
  description: null,
  base_amount: null,
  is_archived: false,
  ...over,
})

export const RON_TRANSACTIONS: TransactionView[] = [
  txn({ id: 'txn-1', merchant: 'Fixture grocery store', amount: '86.4000', occurred_at: '2026-08-18', category_id: 'cat-groceries' }),
  txn({ id: 'txn-2', merchant: 'Fixture transport', amount: '32.0000', occurred_at: '2026-08-17', category_id: 'cat-transport' }),
  txn({ id: 'txn-3', merchant: 'Fixture salary', amount: '4200.0000', occurred_at: '2026-08-16', type: 'income', category_id: 'cat-salary' }),
  txn({ id: 'txn-4', merchant: 'Fixture pharmacy', amount: '129.9900', occurred_at: '2026-08-15' }),
  txn({ id: 'txn-5', merchant: 'Fixture bakery', amount: '58.5000', occurred_at: '2026-08-14', category_id: 'cat-groceries' }),
  txn({ id: 'txn-6', merchant: 'Fixture rent', amount: '2400.0000', occurred_at: '2026-08-05', category_id: 'cat-housing' }),
  txn({
    id: 'txn-7',
    merchant: null,
    description: 'Fixture transfer to savings',
    amount: '500.0000',
    occurred_at: '2026-08-04',
    type: 'transfer',
    category_id: null,
    to_account_id: 'acc-savings',
    to_amount: '500.0000',
    to_currency: 'RON',
  }),
  txn({ id: 'txn-8', merchant: 'Fixture hardware store', amount: '240.0000', occurred_at: '2026-08-03' }),
  txn({ id: 'txn-9', merchant: 'Fixture cinema', amount: '45.0000', occurred_at: '2026-07-28' }),
  txn({ id: 'txn-10', merchant: 'Fixture fuel', amount: '310.0000', occurred_at: '2026-07-24', category_id: 'cat-transport' }),
]

export const MULTI_CURRENCY_TRANSACTIONS: TransactionView[] = [
  ...RON_TRANSACTIONS.slice(0, 5),
  txn({ id: 'txn-eur-1', merchant: 'Fixture EUR subscription', amount: '45.0000', occurred_at: '2026-08-13', account_id: 'acc-eur', currency: 'EUR' }),
  txn({ id: 'txn-eur-2', merchant: 'Fixture EUR flight', amount: '210.0000', occurred_at: '2026-08-11', account_id: 'acc-eur', currency: 'EUR' }),
  txn({
    id: 'txn-eur-3',
    merchant: null,
    description: 'Fixture cross-currency transfer',
    amount: '1000.0000',
    occurred_at: '2026-08-09',
    type: 'transfer',
    category_id: null,
    to_account_id: 'acc-eur',
    to_amount: '200.0000',
    to_currency: 'EUR',
  }),
]

/** A long, realistic page — enough rows to require real scrolling. */
export const LONG_TRANSACTIONS: TransactionView[] = [
  ...RON_TRANSACTIONS,
  ...Array.from({ length: 14 }, (_, i) =>
    txn({
      id: `txn-long-${i}`,
      merchant: `Fixture merchant ${i + 1}`,
      amount: `${(i + 1) * 17}.0000`,
      occurred_at: `2026-07-${String(20 - (i % 19)).padStart(2, '0')}`,
      category_id: i % 3 === 0 ? 'cat-groceries' : 'cat-other',
    }),
  ),
]

export const MONEY_SCENARIOS = [
  'money-accounts-complete',
  'money-transactions-complete',
  'money-multicurrency',
  'money-zero-accounts',
  'money-zero-transactions',
  'money-filtered-empty',
  'money-partial-error',
  'money-loading',
  'money-limit-reached',
  'money-long-content',
  'money-account-detail',
  'money-transaction-create',
  'money-transaction-edit',
] as const
export type MoneyScenario = (typeof MONEY_SCENARIOS)[number]

export function isMoneyScenario(value: string | undefined): value is MoneyScenario {
  return (MONEY_SCENARIOS as readonly string[]).includes(value ?? '')
}

export const MONEY_SCENARIO_LABEL: Record<MoneyScenario, string> = {
  'money-accounts-complete': 'Accounts (complete)',
  'money-transactions-complete': 'Transactions (complete)',
  'money-multicurrency': 'Multiple currencies',
  'money-zero-accounts': 'Zero accounts',
  'money-zero-transactions': 'Zero transactions',
  'money-filtered-empty': 'Filtered empty',
  'money-partial-error': 'Partial failure',
  'money-loading': 'Loading',
  'money-limit-reached': 'Free limit reached',
  'money-long-content': 'Long content (scroll)',
  'money-account-detail': 'Account detail (real route)',
  'money-transaction-create': 'Create transaction',
  'money-transaction-edit': 'Edit transaction',
}

export interface MoneyQueryFixture<T> {
  isLoading: boolean
  isError: boolean
  data: T
}

export interface MoneyFixture {
  /** Which tab the preview should open on. */
  tab: 'accounts' | 'transactions'
  /** Pre-selected account for the desktop master-detail, if any. */
  selectedAccountId: string | null
  accounts: MoneyQueryFixture<AccountView[]>
  transactions: MoneyQueryFixture<TransactionView[]>
  categories: CategoryView[]
  /** A search term the preview starts with — used by the filtered-empty and
   *  filtered scenarios so a capture shows a real, non-trivial filter state. */
  initialSearch: string
  /** Opens the shared transaction form, in create or edit mode. */
  openForm: 'none' | 'create' | 'edit'
  /** Renders the Free-plan limit dialog for the limit scenario. */
  showLimitDialog: boolean
}

const READY = { isLoading: false, isError: false }

const base = (over: Partial<MoneyFixture> = {}): MoneyFixture => ({
  tab: 'accounts',
  selectedAccountId: null,
  accounts: { ...READY, data: RON_ACCOUNTS },
  transactions: { ...READY, data: RON_TRANSACTIONS },
  categories: FIXTURE_CATEGORIES,
  initialSearch: '',
  openForm: 'none',
  showLimitDialog: false,
  ...over,
})

export function moneyFixtureFor(scenario: MoneyScenario): MoneyFixture {
  switch (scenario) {
    case 'money-transactions-complete':
      return base({ tab: 'transactions' })
    case 'money-multicurrency':
      return base({
        tab: 'transactions',
        accounts: { ...READY, data: [...RON_ACCOUNTS, EUR_ACCOUNT] },
        transactions: { ...READY, data: MULTI_CURRENCY_TRANSACTIONS },
      })
    case 'money-zero-accounts':
      return base({
        accounts: { ...READY, data: [] },
        transactions: { ...READY, data: [] },
      })
    case 'money-zero-transactions':
      return base({ tab: 'transactions', transactions: { ...READY, data: [] } })
    case 'money-filtered-empty':
      return base({ tab: 'transactions', initialSearch: 'no such merchant' })
    case 'money-partial-error':
      return base({
        tab: 'transactions',
        transactions: { isLoading: false, isError: true, data: [] },
      })
    case 'money-loading':
      return base({
        tab: 'transactions',
        accounts: { isLoading: true, isError: false, data: [] },
        transactions: { isLoading: true, isError: false, data: [] },
      })
    case 'money-limit-reached':
      return base({ showLimitDialog: true })
    case 'money-long-content':
      return base({ tab: 'transactions', transactions: { ...READY, data: LONG_TRANSACTIONS } })
    case 'money-account-detail':
      // Rendered by the REAL AccountDetailView, not by MoneyView — see the
      // harness. The fixture only names which account the route resolves to.
      return base({ selectedAccountId: 'acc-checking' })
    case 'money-transaction-create':
      return base({ tab: 'transactions', openForm: 'create' })
    case 'money-transaction-edit':
      return base({ tab: 'transactions', openForm: 'edit' })
    case 'money-accounts-complete':
    default:
      return base({ selectedAccountId: 'acc-checking' })
  }
}
