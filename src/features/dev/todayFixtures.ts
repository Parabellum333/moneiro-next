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

/** More transactions than the display cap, to prove the truncation note. */
const LONG_TRANSACTIONS: TransactionView[] = [
  ...RON_TRANSACTIONS,
  txn('txn-7', '2026-08-12', '19.9000', 'RON', 'Fixture coffee'),
  txn('txn-8', '2026-08-11', '310.0000', 'RON', 'Fixture furniture'),
  txn('txn-9', '2026-08-10', '74.2500', 'RON', 'Fixture fuel'),
  txn('txn-10', '2026-08-09', '145.0000', 'RON', 'Fixture clothing'),
  txn('txn-11', '2026-08-08', '22.0000', 'RON', 'Fixture parking'),
  txn('txn-12', '2026-08-07', '660.0000', 'RON', 'Fixture repair'),
]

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
  accounts: { isLoading: false, isError: false, data: RON_ACCOUNTS },
  transactions: { isLoading: false, isError: false, data: RON_TRANSACTIONS },
  categories: FIXTURE_CATEGORIES,
  showDocuments: true,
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
          transactions: { isLoading: false, isError: false, data: MULTI_CURRENCY_TRANSACTIONS },
        }),
      )
    case 'today-empty':
    case 'today-first-run':
      return withLanguage(
        base({
          safeToSpend: EMPTY_SAFE_TO_SPEND,
          accounts: { isLoading: false, isError: false, data: [] },
          transactions: { isLoading: false, isError: false, data: [] },
          goalsFixture: 'empty',
        }),
      )
    case 'today-partial-error':
      return withLanguage(
        base({
          safeToSpend: ERROR_SAFE_TO_SPEND,
          transactions: { isLoading: false, isError: true, data: [] },
        }),
      )
    case 'today-loading':
      return withLanguage(
        base({
          safeToSpend: LOADING_SAFE_TO_SPEND,
          accounts: { isLoading: true, isError: false, data: [] },
          transactions: { isLoading: true, isError: false, data: [] },
          goalsFixture: 'hidden',
        }),
      )
    case 'today-long':
      return withLanguage(
        base({
          safeToSpend: safeToSpendFixture(RON_ACCOUNTS, LONG_BILLS),
          transactions: { isLoading: false, isError: false, data: LONG_TRANSACTIONS },
        }),
      )
    case 'today-complete':
    default:
      return withLanguage(base())
  }
}
