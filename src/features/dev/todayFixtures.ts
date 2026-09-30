import { computeSpendingPace } from '@/features/planning/spendingPace'
import type { AccountView, CategoryView, TransactionView } from '@/features/finance/model'
import type { SavingsGoalView } from '@/features/planning/model'
import { computeGoalProgress } from '@/features/planning/domain/goalProgress'
import { computeSafeToSpend } from '@/features/planning/safeToSpend'
import type { SafeToSpend, BillItem } from '@/features/planning/useSafeToSpend'
import type { TodayDashboardProps } from '@/features/today/TodayDashboard'

/**
 * Premium 1.0 Gate 8a — deterministic, entirely synthetic fixtures for the
 * dev-only Today preview (`/dev/app-shell/today-*`).
 *
 * Dev-only: this module is imported exclusively from
 * `AppShellPreviewHarness.tsx`, itself routed only under
 * `import.meta.env.DEV || VITE_E2E` (`src/app/routes.tsx`), so it is stripped
 * from a real production build — proven by `devRoutesIsolation.test.ts` and
 * by a direct grep of `dist/`.
 *
 * Contains no real person, no real account, no real balance and no real
 * merchant; every date is a hard-coded constant so a screenshot taken today
 * and one taken next month are byte-identical. Nothing here contacts a
 * backend.
 *
 * The Safe-to-Spend numbers below are NOT hand-written: they are produced by
 * the real `computeSafeToSpend()` from these fixture inputs, so the preview
 * can never show a figure the production engine would not have produced.
 */

const TODAY = '2026-08-18'
const NEXT_INCOME = '2026-09-05'
const BASE = 'RON'

const account = (over: Partial<AccountView> & Pick<AccountView, 'id' | 'name' | 'currency' | 'balance'>): AccountView => ({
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

const RON_ACCOUNTS: AccountView[] = [
  account({ id: 'acc-checking', name: 'Fixture checking', currency: 'RON', balance: '8420.5000', available_for_spending: true }),
  account({ id: 'acc-savings', name: 'Fixture savings', currency: 'RON', balance: '15200.0000', type: 'savings' }),
  account({ id: 'acc-card', name: 'Fixture card', currency: 'RON', balance: '-1250.0000', type: 'card', is_liability: true }),
]

const EUR_ACCOUNT: AccountView = account({
  id: 'acc-eur',
  name: 'Fixture EUR account',
  currency: 'EUR',
  balance: '1800.0000',
  available_for_spending: true,
})

export const FIXTURE_CATEGORIES: CategoryView[] = [
  { id: 'cat-housing', key: 'housing', name: null, kind: 'expense', is_default: true, is_essential: true, is_archived: false },
  { id: 'cat-utilities', key: 'utilities', name: null, kind: 'expense', is_default: true, is_essential: true, is_archived: false },
  { id: 'cat-groceries', key: 'groceries', name: null, kind: 'expense', is_default: true, is_essential: true, is_archived: false },
  { id: 'cat-other', key: 'other_expense', name: null, kind: 'expense', is_default: true, is_essential: false, is_archived: false },
]

const bill = (
  id: string,
  dueDate: string,
  amount: string,
  currency: string,
  categoryId: string | null,
  merchant: string | null,
  overdue = false,
): BillItem => ({
  occurrenceId: id,
  ruleId: `rule-${id}`,
  dueDate,
  status: overdue ? 'overdue' : 'planned',
  categoryId,
  amount,
  currency,
  merchant,
})

const RON_BILLS: BillItem[] = [
  bill('occ-gym', '2026-08-12', '120.0000', 'RON', 'cat-other', 'Fixture gym', true),
  bill('occ-utilities', '2026-08-22', '320.0000', 'RON', 'cat-utilities', 'Fixture utilities', false),
  bill('occ-rent', '2026-08-25', '2400.0000', 'RON', 'cat-housing', 'Fixture rent', false),
]

const EUR_BILL = bill('occ-eur-sub', '2026-08-27', '45.0000', 'EUR', 'cat-other', 'Fixture subscription', false)

/** More obligations than Today's display cap, to prove the truncation note. */
const LONG_BILLS: BillItem[] = [
  ...RON_BILLS,
  bill('occ-insurance', '2026-08-26', '180.0000', 'RON', 'cat-other', 'Fixture insurance'),
  bill('occ-phone', '2026-08-28', '55.0000', 'RON', 'cat-utilities', 'Fixture phone'),
  bill('occ-school', '2026-08-30', '640.0000', 'RON', 'cat-other', 'Fixture school'),
  bill('occ-water', '2026-09-01', '90.0000', 'RON', 'cat-utilities', 'Fixture water'),
  bill('occ-parking', '2026-09-02', '75.0000', 'RON', 'cat-other', 'Fixture parking'),
  bill('occ-cloud', '2026-09-04', '35.0000', 'RON', 'cat-other', 'Fixture cloud storage'),
]

const BUDGET_RESERVES = [
  { category_id: 'cat-groceries', month: '2026-08-01', planned: '1200.0000', spent_cleared: '400.0000', spent_pending: '0.0000' },
]

const DEBT_PAYMENTS = [
  { due_date: '2026-08-28', amount: '500.0000', currency: 'RON' },
]

const VIRTUAL_RESERVES = [
  { account_id: 'acc-checking', currency: 'RON', amount: '2000.0000' },
]

/**
 * Runs the REAL engine over the fixture inputs. No number in the preview is
 * typed by hand, so the harness cannot drift away from production behaviour.
 */
function safeToSpendFixture(accounts: AccountView[], bills: BillItem[]): SafeToSpend {
  const result = computeSafeToSpend({
    baseCurrency: BASE,
    today: TODAY,
    accounts: accounts.map((a) => ({
      id: a.id,
      currency: a.currency,
      balance: a.balance,
      is_liability: a.is_liability,
      is_archived: a.is_archived,
      available_for_spending: a.available_for_spending,
    })),
    nextIncomeDueDate: NEXT_INCOME,
    budgetReserves: BUDGET_RESERVES,
    recurringBills: bills.map((b) => ({
      category_id: b.categoryId,
      due_date: b.dueDate,
      amount: b.amount,
      currency: b.currency,
    })),
    scheduledDebtPayments: DEBT_PAYMENTS,
    virtualReserves: VIRTUAL_RESERVES,
    plannedContributions: [],
  })
  return {
    isLoading: false,
    isError: false,
    base: BASE,
    today: TODAY,
    horizonEnd: result.horizonEnd,
    nextIncomeDueDate: NEXT_INCOME,
    hasAccounts: accounts.length > 0,
    result,
    upcomingBills: bills,
    overdueCount: bills.filter((b) => b.status === 'overdue').length,
    hasVariableRateDue: false,
    retry: () => undefined,
  }
}

const EMPTY_SAFE_TO_SPEND: SafeToSpend = {
  isLoading: false,
  isError: false,
  base: BASE,
  today: TODAY,
  horizonEnd: '2026-09-17',
  nextIncomeDueDate: null,
  hasAccounts: false,
  result: computeSafeToSpend({
    baseCurrency: BASE,
    today: TODAY,
    accounts: [],
    nextIncomeDueDate: null,
    budgetReserves: [],
    recurringBills: [],
    scheduledDebtPayments: [],
  }),
  upcomingBills: [],
  overdueCount: 0,
  hasVariableRateDue: false,
  retry: () => undefined,
}

const LOADING_SAFE_TO_SPEND: SafeToSpend = {
  ...EMPTY_SAFE_TO_SPEND,
  isLoading: true,
  result: undefined,
}

const ERROR_SAFE_TO_SPEND: SafeToSpend = {
  ...EMPTY_SAFE_TO_SPEND,
  isError: true,
  result: undefined,
}

const txn = (
  id: string,
  occurredAt: string,
  amount: string,
  currency: string,
  merchant: string,
  type: TransactionView['type'] = 'expense',
  categoryId: string | null = 'cat-other',
): TransactionView => ({
  id,
  type,
  status: 'cleared',
  source: 'manual',
  account_id: 'acc-checking',
  category_id: categoryId,
  amount,
  currency,
  to_account_id: null,
  to_amount: null,
  to_currency: null,
  merchant,
  description: null,
  occurred_at: occurredAt,
  base_amount: currency === BASE ? amount : null,
  is_archived: false,
})

const RON_TRANSACTIONS: TransactionView[] = [
  txn('txn-1', '2026-08-18', '86.4000', 'RON', 'Fixture grocery store', 'expense', 'cat-groceries'),
  txn('txn-2', '2026-08-17', '32.0000', 'RON', 'Fixture transport'),
  txn('txn-3', '2026-08-16', '4200.0000', 'RON', 'Fixture salary', 'income', null),
  txn('txn-4', '2026-08-15', '129.9900', 'RON', 'Fixture pharmacy'),
  txn('txn-5', '2026-08-14', '58.5000', 'RON', 'Fixture bakery', 'expense', 'cat-groceries'),
  txn('txn-6', '2026-08-13', '240.0000', 'RON', 'Fixture hardware store'),
]

const MULTI_CURRENCY_TRANSACTIONS: TransactionView[] = [
  ...RON_TRANSACTIONS.slice(0, 4),
  { ...txn('txn-eur-1', '2026-08-13', '45.0000', 'EUR', 'Fixture EUR subscription'), account_id: 'acc-eur' },
  { ...txn('txn-eur-2', '2026-08-11', '210.0000', 'EUR', 'Fixture EUR flight'), account_id: 'acc-eur' },
]

/**
 * Gate 9b-e-f-b — a transfer between two fixture accounts, as ONE row.
 *
 * A transfer is a single transaction with a destination leg, not two rows, and
 * the paginated RPC is asserted (in pgTAP) never to emit it twice. The preview
 * carries one so a reader can see that the summary agrees.
 */
const TRANSFER_TRANSACTIONS: TransactionView[] = [
  {
    ...txn('txn-transfer', '2026-08-18', '500.0000', 'RON', 'Fixture transfer to savings', 'transfer', null),
    to_account_id: 'acc-savings',
    to_amount: '500.0000',
    to_currency: 'RON',
  },
  {
    ...txn('txn-transfer-fx', '2026-08-17', '1000.0000', 'RON', 'Fixture transfer to EUR', 'transfer', null),
    to_account_id: 'acc-eur',
    to_amount: '200.0000',
    to_currency: 'EUR',
  },
  ...RON_TRANSACTIONS.slice(1, 5),
]

/**
 * Gate 9b-e-f-b — the longest realistic strings, at the display cap.
 *
 * Exercises wrapping and clipping of the merchant and the category/date line
 * at 320px without changing how many rows the query is allowed to return.
 */
const LONG_TEXT_TRANSACTIONS: TransactionView[] = [
  txn('txn-lt-1', '2026-08-18', '1286.4500', 'RON', 'Fixture supermarket with an extremely long trading name S.R.L.', 'expense', 'cat-groceries'),
  txn('txn-lt-2', '2026-08-17', '2450.0000', 'RON', 'Fixture municipal water and sewerage utility company', 'expense', 'cat-utilities'),
  txn('txn-lt-3', '2026-08-16', '18420.0000', 'RON', 'Fixture employer payroll department monthly settlement', 'income', null),
  txn('txn-lt-4', '2026-08-15', '99.9900', 'RON', 'Fixture neighbourhood pharmacy and medical supplies', 'expense'),
  txn('txn-lt-5', '2026-08-14', '3175.5000', 'RON', 'Fixture housing association maintenance contribution', 'expense', 'cat-housing'),
  txn('txn-lt-6', '2026-08-13', '64.0000', 'RON', 'Fixture artisan bakery and coffee roastery', 'expense', 'cat-groceries'),
]

/** Fewer rows than the display cap: every row shows, and no note appears. */
const FEW_TRANSACTIONS: TransactionView[] = RON_TRANSACTIONS.slice(0, 3)

const FIXTURE_GOAL: SavingsGoalView = {
  id: 'goal-1',
  household_id: 'household-fixture',
  title: 'Fixture emergency fund',
  goal_type: 'emergency_fund',
  currency: 'RON',
  target_amount: '10000.0000',
  target_date: '2027-01-31',
  priority: 'high',
  funding_mode: 'virtual_reserve',
  linked_account_id: null,
  status: 'active',
  include_in_safe_to_spend: true,
  emergency_months: 3,
  note: null,
}

export const FIXTURE_GOAL_PROGRESS = computeGoalProgress({
  fundingMode: FIXTURE_GOAL.funding_mode,
  targetAmount: FIXTURE_GOAL.target_amount,
  reservedTotal: '2000.0000',
})

export const FIXTURE_GOAL_PRIMARY = FIXTURE_GOAL
export const FIXTURE_DEPOSIT = { accountName: 'Fixture term deposit', maturityDate: '2026-10-02' }

export const TODAY_SCENARIOS = [
  'today-complete',
  'today-multicurrency',
  'today-empty',
  'today-first-run',
  'today-partial-error',
  'today-loading',
  'today-long',
  // Gate 9b-e-f-b — the bounded 6+1 read's own states. `hasMore` is a separate
  // axis from the row count, so "exactly six, nothing older" and "six, with
  // more behind them" are two scenarios rather than one.
  'today-recent-few',
  'today-recent-exact',
  'today-recent-more',
  'today-recent-transfer',
  'today-recent-long-text',
  'today-recent-error',
] as const
export type TodayScenario = (typeof TODAY_SCENARIOS)[number]

export function isTodayScenario(value: string | undefined): value is TodayScenario {
  return (TODAY_SCENARIOS as readonly string[]).includes(value ?? '')
}

/** What each scenario shows, in one line, for the harness's own switcher. */
export const TODAY_SCENARIO_LABEL: Record<TodayScenario, string> = {
  'today-complete': 'Complete (single currency)',
  'today-multicurrency': 'Complete (multiple currencies)',
  'today-empty': 'Empty dashboard (no data yet)',
  'today-first-run': 'First run (zero accounts)',
  'today-partial-error': 'Partial failure',
  'today-loading': 'Loading',
  'today-long': 'Long content (scroll)',
  'today-recent-few': 'Recent: fewer than the cap',
  'today-recent-exact': 'Recent: exactly the cap, nothing older',
  'today-recent-more': 'Recent: at the cap, more behind',
  'today-recent-transfer': 'Recent: transfers (one row each)',
  'today-recent-long-text': 'Recent: long merchant names',
  'today-recent-error': 'Recent: this section alone failed',
}

/** Everything `TodayDashboard` needs, minus the goals slot the harness fills. */
export type TodayFixtureProps = Omit<TodayDashboardProps, 'goals'> & {
  goalsFixture: 'populated' | 'empty' | 'hidden'
}

const base = (over: Partial<TodayFixtureProps> = {}): TodayFixtureProps => ({
  displayName: null,
  today: TODAY,
  language: 'en',
  safeToSpend: safeToSpendFixture(RON_ACCOUNTS, RON_BILLS),
  accounts: { isLoading: false, isError: false, data: RON_ACCOUNTS, onRetry: () => undefined },
  // Gate 12-b — Advanced by default, so every pre-existing Today fixture keeps
  // describing exactly the screen it described before this gate.
  showAdvancedTools: true,
  // Gate 9b-e-f-b — `items` (already bounded to six by the query) plus the
  // measured `hasMore`, never a household-wide array and a length comparison.
  transactions: { isLoading: false, isError: false, items: RON_TRANSACTIONS, hasMore: true, onRetry: () => undefined },
  categories: FIXTURE_CATEGORIES,
  goalsFixture: 'populated',
  ...over,
})

export function todayFixtureFor(scenario: TodayScenario, language: string): TodayFixtureProps {
  const withLanguage = (props: TodayFixtureProps): TodayFixtureProps => ({ ...props, language })

  switch (scenario) {
    case 'today-multicurrency':
      return withLanguage(
        base({
          safeToSpend: safeToSpendFixture([...RON_ACCOUNTS, EUR_ACCOUNT], [...RON_BILLS, EUR_BILL]),
          accounts: { isLoading: false, isError: false, data: [...RON_ACCOUNTS, EUR_ACCOUNT] },
          transactions: { isLoading: false, isError: false, items: MULTI_CURRENCY_TRANSACTIONS, hasMore: true },
        }),
      )
    case 'today-empty':
    case 'today-first-run':
      return withLanguage(
        base({
          safeToSpend: EMPTY_SAFE_TO_SPEND,
          accounts: { isLoading: false, isError: false, data: [] },
          transactions: { isLoading: false, isError: false, items: [], hasMore: false },
          goalsFixture: 'empty',
        }),
      )
    case 'today-partial-error':
      return withLanguage(
        base({
          safeToSpend: ERROR_SAFE_TO_SPEND,
          transactions: { isLoading: false, isError: true, items: [], hasMore: false, onRetry: () => undefined },
        }),
      )
    case 'today-loading':
      return withLanguage(
        base({
          safeToSpend: LOADING_SAFE_TO_SPEND,
          accounts: { isLoading: true, isError: false, data: [] },
          transactions: { isLoading: true, isError: false, items: [], hasMore: false },
          goalsFixture: 'hidden',
        }),
      )
    case 'today-long':
      // Length now comes from the obligations, not from the transaction list:
      // the query cannot return more than the display cap any more.
      return withLanguage(base({ safeToSpend: safeToSpendFixture(RON_ACCOUNTS, LONG_BILLS) }))
    case 'today-recent-few':
      return withLanguage(
        base({
          transactions: { isLoading: false, isError: false, items: FEW_TRANSACTIONS, hasMore: false },
        }),
      )
    case 'today-recent-exact':
      // Exactly the cap AND nothing older — the case a length-based note got
      // wrong. No truncation note may appear here.
      return withLanguage(
        base({
          transactions: { isLoading: false, isError: false, items: RON_TRANSACTIONS, hasMore: false },
        }),
      )
    case 'today-recent-more':
      return withLanguage(
        base({
          transactions: { isLoading: false, isError: false, items: RON_TRANSACTIONS, hasMore: true },
        }),
      )
    case 'today-recent-transfer':
      return withLanguage(
        base({
          safeToSpend: safeToSpendFixture([...RON_ACCOUNTS, EUR_ACCOUNT], RON_BILLS),
          accounts: { isLoading: false, isError: false, data: [...RON_ACCOUNTS, EUR_ACCOUNT] },
          transactions: { isLoading: false, isError: false, items: TRANSFER_TRANSACTIONS, hasMore: true },
        }),
      )
    case 'today-recent-long-text':
      return withLanguage(
        base({
          transactions: { isLoading: false, isError: false, items: LONG_TEXT_TRANSACTIONS, hasMore: true },
        }),
      )
    case 'today-recent-error':
      // Only this section failed: everything else on the dashboard must stay
      // fully usable, and the section must not read as "no transactions yet".
      return withLanguage(
        base({
          transactions: { isLoading: false, isError: true, items: [], hasMore: false, onRetry: () => undefined },
        }),
      )
    case 'today-complete':
    default:
      return withLanguage(base())
  }
}

/**
 * Track C, CI-A6 — the spending-pace card fixture: the real
 * `computeSpendingPace()` over synthetic daily expense rows (July for the
 * comparison month, August through the fixture day), with a budget line.
 */
export const FIXTURE_PACE = computeSpendingPace({
  today: TODAY,
  currency: BASE,
  budgetPlanned: '6000.0000',
  rows: [
    { reportDate: '2026-07-02', currency: BASE, expenseAmount: '850.0000' },
    { reportDate: '2026-07-09', currency: BASE, expenseAmount: '1200.0000' },
    { reportDate: '2026-07-15', currency: BASE, expenseAmount: '640.0000' },
    { reportDate: '2026-07-24', currency: BASE, expenseAmount: '1500.0000' },
    { reportDate: '2026-07-30', currency: BASE, expenseAmount: '900.0000' },
    { reportDate: '2026-08-01', currency: BASE, expenseAmount: '1100.0000' },
    { reportDate: '2026-08-05', currency: BASE, expenseAmount: '720.0000' },
    { reportDate: '2026-08-09', currency: BASE, expenseAmount: '1350.0000' },
    { reportDate: '2026-08-14', currency: BASE, expenseAmount: '560.0000' },
    { reportDate: '2026-08-17', currency: BASE, expenseAmount: '430.0000' },
  ],
})
