import { describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import i18n from '@/i18n'
import { renderWithProviders } from './render'
import { expectNoA11yViolations } from './a11y'
import type { AccountView, CategoryView, TransactionView } from '@/features/finance/model'
import { computeSafeToSpend } from '@/features/planning/safeToSpend'
import type { SafeToSpend, BillItem } from '@/features/planning/useSafeToSpend'
import { GoalsTodayView } from '@/features/planning/components/GoalsTodayCard'
import { TodayDashboard } from '@/features/today/TodayDashboard'

/**
 * Premium 1.0 Gate 8a — structural a11y for the Today dashboard, scanned as
 * the real, fully-populated view (Safe-to-Spend, alerts, balances,
 * shortcuts, obligations, goals, recent transactions) rather than with its
 * cards stubbed out: `TodayDashboard` is prop-driven, so the whole page can
 * be rendered from synthetic data with no query mocking at all.
 *
 * The two jsdom-only rule exceptions (`color-contrast`, `target-size`) are
 * documented in `docs/ui-quality-guardrails.md`; both are covered for real in
 * `e2e/accessibility.spec.ts`, which scans this same surface in Chromium.
 */

const TODAY = '2026-08-18'

const account = (
  over: Partial<AccountView> & Pick<AccountView, 'id' | 'currency' | 'balance'>,
): AccountView => ({
  name: 'Account',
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

const ACCOUNTS: AccountView[] = [
  account({ id: 'acc-ron', name: 'Everyday', currency: 'RON', balance: '4250.0000', available_for_spending: true }),
  account({ id: 'acc-eur', name: 'Euro', currency: 'EUR', balance: '900.0000', available_for_spending: true }),
]

const CATEGORIES: CategoryView[] = [
  { id: 'cat-housing', key: 'housing', name: null, kind: 'expense', is_default: true, is_essential: true, is_archived: false },
]

const BILLS: BillItem[] = [
  { occurrenceId: 'occ-1', ruleId: 'r1', dueDate: '2026-08-12', status: 'overdue', categoryId: 'cat-housing', amount: '120.0000', currency: 'RON', merchant: 'Gym' },
  { occurrenceId: 'occ-2', ruleId: 'r2', dueDate: '2026-08-25', status: 'planned', categoryId: 'cat-housing', amount: '2400.0000', currency: 'RON', merchant: 'Rent' },
]

const TRANSACTIONS: TransactionView[] = [
  {
    id: 'txn-1', type: 'expense', status: 'cleared', source: 'manual', account_id: 'acc-ron',
    category_id: null, amount: '125.5000', currency: 'RON', to_account_id: null, to_amount: null,
    to_currency: null, merchant: 'Kaufland', description: null, occurred_at: '2026-08-15',
    base_amount: '125.5000', is_archived: false,
  },
]

const RESULT = computeSafeToSpend({
  baseCurrency: 'RON',
  today: TODAY,
  accounts: ACCOUNTS.map((a) => ({
    id: a.id,
    currency: a.currency,
    balance: a.balance,
    is_liability: a.is_liability,
    is_archived: a.is_archived,
    available_for_spending: a.available_for_spending,
  })),
  nextIncomeDueDate: '2026-09-05',
  budgetReserves: [],
  recurringBills: BILLS.map((b) => ({
    category_id: b.categoryId,
    due_date: b.dueDate,
    amount: b.amount,
    currency: b.currency,
  })),
  scheduledDebtPayments: [],
})

const SAFE_TO_SPEND: SafeToSpend = {
  isLoading: false,
  isError: false,
  base: 'RON',
  today: TODAY,
  horizonEnd: RESULT.horizonEnd,
  nextIncomeDueDate: '2026-09-05',
  hasAccounts: true,
  result: RESULT,
  upcomingBills: BILLS,
  overdueCount: 1,
  hasVariableRateDue: false,
}

function renderDashboard(safeToSpend: SafeToSpend = SAFE_TO_SPEND) {
  return renderWithProviders(
    <TodayDashboard
      displayName="Ana"
      today={TODAY}
      language="en"
      safeToSpend={safeToSpend}
      accounts={{ isLoading: false, isError: false, data: ACCOUNTS }}
      transactions={{ isLoading: false, isError: false, items: TRANSACTIONS, hasMore: true }}
      categories={CATEGORIES}
      showDocuments
      showAdvancedTools
      goals={<GoalsTodayView primary={null} progress={null} deposit={null} showEmpty />}
    />,
  )
}

describe('a11y — Today dashboard', () => {
  it('renders the populated dashboard with no blocking a11y findings', async () => {
    const { container } = renderDashboard()
    expect(screen.getByText('Kaufland')).toBeInTheDocument()
    await expectNoA11yViolations(container, 'page:Today')
  })

  it('keeps a gapless h1 → h2 heading outline across every section', () => {
    renderDashboard()
    const levels = Array.from(
      document.querySelectorAll('h1, h2, h3, h4, h5, h6'),
    ).map((h) => Number(h.tagName[1]))

    expect(levels[0]).toBe(1)
    expect(levels.filter((l) => l === 1)).toHaveLength(1)
    for (let i = 1; i < levels.length; i++) {
      expect(levels[i]! - levels[i - 1]!, `heading level jumped at index ${i}`).toBeLessThanOrEqual(1)
    }
  })

  it('labels every section landmark with its own visible heading', () => {
    renderDashboard()
    for (const key of [
      'money:today.alertsTitle',
      'money:today.balancesTitle',
      'money:today.shortcutsTitle',
      'money:today.obligationsTitle',
      'money:today.recentTitle',
    ] as const) {
      expect(screen.getByRole('region', { name: i18n.t(key) })).toBeInTheDocument()
    }
  })

  it('has no blocking a11y findings in the partial-failure state either', async () => {
    const { container } = renderDashboard({ ...SAFE_TO_SPEND, isError: true, result: undefined })
    await expectNoA11yViolations(container, 'page:Today')
  })
})
