import { beforeAll, describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18n from '@/i18n'
import { formatIsoDate } from '@/i18n/format'
import { renderWithProviders } from '@/test/render'
import type { AccountView, CategoryView, TransactionView } from '@/features/finance/model'
import { computeSafeToSpend } from '@/features/planning/safeToSpend'
import type { SafeToSpend, BillItem } from '@/features/planning/useSafeToSpend'
import { GoalsTodayView } from '@/features/planning/components/GoalsTodayCard'
import { TodayDashboard } from './TodayDashboard'
import type { TodayDashboardProps } from './TodayDashboard'
import { RECENT_TRANSACTIONS_LIMIT, OBLIGATIONS_LIMIT } from './todayModel'

/**
 * Premium 1.0 Gate 8a — the Today dashboard view, driven entirely by props.
 *
 * Every Safe-to-Spend figure below comes from the real `computeSafeToSpend()`
 * so no test can pin behaviour to a number production would not produce.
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

const RON_ACCOUNT = account({
  id: 'acc-ron',
  name: 'Everyday',
  currency: 'RON',
  balance: '5000.0000',
  available_for_spending: true,
})
const EUR_ACCOUNT = account({
  id: 'acc-eur',
  name: 'Euro',
  currency: 'EUR',
  balance: '800.0000',
  available_for_spending: true,
})

const CATEGORIES: CategoryView[] = [
  { id: 'cat-housing', key: 'housing', name: null, kind: 'expense', is_default: true, is_essential: true, is_archived: false },
]

const bill = (over: Partial<BillItem> & Pick<BillItem, 'occurrenceId' | 'dueDate'>): BillItem => ({
  ruleId: 'rule',
  status: 'planned',
  categoryId: 'cat-housing',
  amount: '100.0000',
  currency: 'RON',
  merchant: 'Landlord',
  ...over,
})

const txn = (
  over: Partial<TransactionView> & Pick<TransactionView, 'id' | 'merchant'>,
): TransactionView => ({
  type: 'expense',
  status: 'cleared',
  source: 'manual',
  account_id: 'acc-ron',
  category_id: null,
  amount: '25.0000',
  currency: 'RON',
  to_account_id: null,
  to_amount: null,
  to_currency: null,
  description: null,
  occurred_at: TODAY,
  base_amount: '25.0000',
  is_archived: false,
  ...over,
})

function safeToSpend(over: Partial<SafeToSpend> = {}, bills: BillItem[] = []): SafeToSpend {
  const result = computeSafeToSpend({
    baseCurrency: 'RON',
    today: TODAY,
    accounts: [RON_ACCOUNT].map((a) => ({
      id: a.id,
      currency: a.currency,
      balance: a.balance,
      is_liability: a.is_liability,
      is_archived: a.is_archived,
      available_for_spending: a.available_for_spending,
    })),
    nextIncomeDueDate: '2026-09-05',
    budgetReserves: [],
    recurringBills: bills.map((b) => ({
      category_id: b.categoryId,
      due_date: b.dueDate,
      amount: b.amount,
      currency: b.currency,
    })),
    scheduledDebtPayments: [],
  })
  return {
    isLoading: false,
    isError: false,
    base: 'RON',
    today: TODAY,
    horizonEnd: result.horizonEnd,
    nextIncomeDueDate: '2026-09-05',
    hasAccounts: true,
    result,
    upcomingBills: bills,
    overdueCount: bills.filter((b) => b.status === 'overdue').length,
    hasVariableRateDue: false,
    ...over,
  }
}

function props(over: Partial<TodayDashboardProps> = {}): TodayDashboardProps {
  return {
    displayName: 'Ana',
    today: TODAY,
    language: 'en',
    safeToSpend: safeToSpend(),
    accounts: { isLoading: false, isError: false, data: [RON_ACCOUNT] },
    showAdvancedTools: true,
    transactions: { isLoading: false, isError: false, items: [txn({ id: 't1', merchant: 'Bakery' })], hasMore: false },
    categories: CATEGORIES,
    showDocuments: false,
    goals: <GoalsTodayView primary={null} progress={null} deposit={null} showEmpty />,
    ...over,
  }
}

const render = (over: Partial<TodayDashboardProps> = {}) =>
  renderWithProviders(<TodayDashboard {...props(over)} />)

beforeAll(async () => {
  await i18n.changeLanguage('en')
})

describe('TodayDashboard — complete overview', () => {
  it('renders every required section: safe-to-spend, balances, shortcuts, obligations, goals, recent', () => {
    render({
      safeToSpend: safeToSpend({}, [bill({ occurrenceId: 'occ-1', dueDate: '2026-08-25' })]),
    })

    expect(screen.getByRole('heading', { level: 1, name: i18n.t('money:today.title') })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: i18n.t('planning:safeToSpend.title') })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: i18n.t('money:today.balancesTitle') })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: i18n.t('money:today.shortcutsTitle') })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: i18n.t('money:today.obligationsTitle') })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: i18n.t('money:today.recentTitle') })).toBeInTheDocument()
    // The goals slot rendered its real empty state, not nothing.
    expect(screen.getByText(i18n.t('money:today.goalsEmptyTitle'))).toBeInTheDocument()
  })

  it('shows the exact Safe-to-Spend value the engine returned, formatted in the base currency', () => {
    const s = safeToSpend()
    render({ safeToSpend: s })
    expect(s.result!.safeToSpend).toBe('5000.0000')
    const hero = screen
      .getByRole('heading', { level: 2, name: i18n.t('planning:safeToSpend.title') })
      .parentElement!
    expect(within(hero).getByText('RON 5,000.00')).toBeInTheDocument()
  })

  it('greets by name when one exists, and neutrally when it does not', () => {
    const { unmount } = render({ displayName: 'Ana' })
    expect(screen.getByText(i18n.t('money:today.greetingNamed', { name: 'Ana' }))).toBeInTheDocument()
    unmount()

    render({ displayName: null })
    expect(screen.getByText(i18n.t('money:today.greetingNeutral'))).toBeInTheDocument()
  })

  it('lists the upcoming obligation with its own due date, currency and merchant', () => {
    render({
      safeToSpend: safeToSpend({}, [
        bill({ occurrenceId: 'occ-1', dueDate: '2026-08-25', amount: '2400.0000', merchant: 'Landlord' }),
      ]),
    })
    const section = screen.getByRole('region', { name: i18n.t('money:today.obligationsTitle') })
    expect(within(section).getByText('Landlord')).toBeInTheDocument()
    // Localized, never the raw ISO day (Gate 8a.1).
    expect(within(section).getByText('Aug 25, 2026')).toBeInTheDocument()
    expect(within(section).queryByText('2026-08-25')).not.toBeInTheDocument()
    expect(within(section).getByText('RON 2,400.00')).toBeInTheDocument()
  })

  it('marks an overdue obligation in words, not only by colour', () => {
    render({
      safeToSpend: safeToSpend({}, [
        bill({ occurrenceId: 'occ-1', dueDate: '2026-08-01', status: 'overdue' }),
      ]),
    })
    const section = screen.getByRole('region', { name: i18n.t('money:today.obligationsTitle') })
    expect(within(section).getByText(i18n.t('money:today.obligationsOverdue'))).toBeInTheDocument()
  })

  it('offers only shortcuts to routes that really exist, and points the add action at the global + button', () => {
    render({ showDocuments: true })
    const section = screen.getByRole('region', { name: i18n.t('money:today.shortcutsTitle') })
    const hrefs = within(section)
      .getAllByRole('link')
      .map((a) => a.getAttribute('href'))
    expect(hrefs).toEqual([
      '/app/money',
      '/app/plans?tab=recurring',
      '/app/plans?tab=goals',
      '/app/money/statements',
      '/app/money/converter',
      '/app/documents',
    ])
    expect(within(section).getByText(i18n.t('money:today.shortcutsAddNote'))).toBeInTheDocument()
  })

  it('hides the Documents shortcut when the receipts feature flag is off', () => {
    render({ showDocuments: false })
    const section = screen.getByRole('region', { name: i18n.t('money:today.shortcutsTitle') })
    expect(
      within(section)
        .getAllByRole('link')
        .map((a) => a.getAttribute('href')),
    ).not.toContain('/app/documents')
  })
})

describe('TodayDashboard — timezone', () => {
  it('renders the household day it was given, never the browser day', () => {
    render({ today: '2026-01-02', language: 'en' })
    const line = screen.getByTestId('today-date-line')
    expect(line.textContent).toContain('January 2, 2026')
    expect(line.textContent).not.toContain('2026-08')
  })

  it('formats that same household day in the active UI language', () => {
    render({ today: '2026-01-02', language: 'ro' })
    expect(screen.getByTestId('today-date-line').textContent).toContain('2 ianuarie 2026')
  })

  it('uses the horizon the engine computed for the obligations period line', () => {
    const s = safeToSpend({}, [bill({ occurrenceId: 'occ-1', dueDate: '2026-08-25' })])
    render({ safeToSpend: s })
    const section = screen.getByRole('region', { name: i18n.t('money:today.obligationsTitle') })
    expect(
      within(section).getByText(
        i18n.t('money:today.obligationsNote', { date: formatIsoDate(s.horizonEnd, 'en') }),
      ),
    ).toBeInTheDocument()
    // The engine's own horizon is still the raw ISO value — only its display
    // is localized.
    expect(s.horizonEnd).toBe('2026-09-05')
  })
})

describe('TodayDashboard — multiple currencies', () => {
  it('shows one labelled total per currency and never a combined figure', () => {
    render({ accounts: { isLoading: false, isError: false, data: [RON_ACCOUNT, EUR_ACCOUNT] } })
    const section = screen.getByRole('region', { name: i18n.t('money:today.balancesTitle') })

    expect(within(section).getByText('EUR')).toBeInTheDocument()
    expect(within(section).getByText('RON')).toBeInTheDocument()
    expect(within(section).getAllByText('€800.00').length).toBeGreaterThan(0)
    expect(within(section).getAllByText('RON 5,000.00').length).toBeGreaterThan(0)
    // 5800 in either currency would mean the two had been added together.
    expect(within(section).queryByText(/5,800/)).not.toBeInTheDocument()
  })

  it('states the per-currency policy in words as soon as a second currency exists', () => {
    const { unmount } = render({
      accounts: { isLoading: false, isError: false, data: [RON_ACCOUNT, EUR_ACCOUNT] },
    })
    expect(screen.getByTestId('today-multi-currency-note')).toBeInTheDocument()
    unmount()

    render({ accounts: { isLoading: false, isError: false, data: [RON_ACCOUNT] } })
    expect(screen.queryByTestId('today-multi-currency-note')).not.toBeInTheDocument()
  })

  it('keeps a foreign obligation in its own currency', () => {
    render({
      safeToSpend: safeToSpend({}, [
        bill({ occurrenceId: 'occ-eur', dueDate: '2026-08-27', amount: '45.0000', currency: 'EUR', merchant: 'Subscription' }),
      ]),
    })
    const section = screen.getByRole('region', { name: i18n.t('money:today.obligationsTitle') })
    expect(within(section).getByText('€45.00')).toBeInTheDocument()
  })

  it('keeps a foreign transaction in its own currency in the recent list', () => {
    render({
      transactions: {
        isLoading: false,
        isError: false,
        items: [txn({ id: 't-eur', merchant: 'Flight', amount: '210.0000', currency: 'EUR' })],
        hasMore: false,
      },
    })
    const section = screen.getByRole('region', { name: i18n.t('money:today.recentTitle') })
    expect(within(section).getByText(/€210\.00/)).toBeInTheDocument()
  })
})

describe('TodayDashboard — local alerts', () => {
  it('renders the alerts section with a real destination when a condition holds', () => {
    render({ safeToSpend: safeToSpend({ nextIncomeDueDate: null }) })
    const section = screen.getByRole('region', { name: i18n.t('money:today.alertsTitle') })
    expect(within(section).getByText(i18n.t('money:today.alertNoIncomeTitle'))).toBeInTheDocument()
    expect(
      within(section).getByRole('link', { name: i18n.t('money:today.alertGoToRecurring') }),
    ).toHaveAttribute('href', '/app/plans?tab=recurring')
  })

  it('renders no alerts section at all when nothing is wrong', () => {
    render()
    expect(
      screen.queryByRole('region', { name: i18n.t('money:today.alertsTitle') }),
    ).not.toBeInTheDocument()
  })

  it('announces a danger-level alert through a live region (role=alert), not colour', () => {
    const withDeficit = safeToSpend({}, [
      bill({ occurrenceId: 'occ-big', dueDate: '2026-08-25', amount: '9000.0000', categoryId: null }),
    ])
    expect(withDeficit.result!.deficit).not.toBe('0.0000')
    render({ safeToSpend: withDeficit })
    const section = screen.getByRole('region', { name: i18n.t('money:today.alertsTitle') })
    const alert = within(section).getByRole('alert')
    expect(within(alert).getByText(i18n.t('money:today.alertDeficitTitle'))).toBeInTheDocument()
  })
})

describe('TodayDashboard — states', () => {
  it('shows an empty state per section for a household with accounts but no other data', () => {
    render({
      safeToSpend: safeToSpend({ upcomingBills: [] }),
      accounts: { isLoading: false, isError: false, data: [] },
      transactions: { isLoading: false, isError: false, items: [], hasMore: false },
    })
    expect(screen.getByText(i18n.t('money:today.balancesEmptyTitle'))).toBeInTheDocument()
    expect(screen.getByText(i18n.t('money:today.obligationsEmptyTitle'))).toBeInTheDocument()
    expect(screen.getByText(i18n.t('money:today.recentEmptyTitle'))).toBeInTheDocument()
    expect(screen.getByText(i18n.t('money:today.goalsEmptyTitle'))).toBeInTheDocument()
  })

  it('keeps every other section usable when Safe-to-Spend and transactions both fail', () => {
    render({
      safeToSpend: safeToSpend({ isError: true, result: undefined }),
      transactions: { isLoading: false, isError: true, items: [], hasMore: false },
    })

    // The two failed sections say so, distinctly from an empty state.
    expect(screen.getAllByText(i18n.t('money:today.sectionErrorTitle')).length).toBe(2)
    expect(screen.queryByText(i18n.t('money:today.recentEmptyTitle'))).not.toBeInTheDocument()
    expect(screen.queryByText(i18n.t('money:today.obligationsEmptyTitle'))).not.toBeInTheDocument()

    // …and the sections that did load are still fully rendered.
    const balances = screen.getByRole('region', { name: i18n.t('money:today.balancesTitle') })
    expect(within(balances).getAllByText('RON 5,000.00').length).toBeGreaterThan(0)
    expect(screen.getByRole('heading', { level: 2, name: i18n.t('money:today.shortcutsTitle') })).toBeInTheDocument()
  })

  it('never invents alerts from a failed Safe-to-Spend query', () => {
    render({ safeToSpend: safeToSpend({ isError: true, result: undefined, nextIncomeDueDate: null }) })
    expect(
      screen.queryByRole('region', { name: i18n.t('money:today.alertsTitle') }),
    ).not.toBeInTheDocument()
  })

  it('shows a loading placeholder per pending section, and no empty state', () => {
    render({
      safeToSpend: safeToSpend({ isLoading: true, result: undefined }),
      accounts: { isLoading: true, isError: false, data: [] },
      transactions: { isLoading: true, isError: false, items: [], hasMore: false },
    })
    expect(screen.queryByText(i18n.t('money:today.balancesEmptyTitle'))).not.toBeInTheDocument()
    expect(screen.queryByText(i18n.t('money:today.recentEmptyTitle'))).not.toBeInTheDocument()
    expect(screen.queryByText(i18n.t('money:today.sectionErrorTitle'))).not.toBeInTheDocument()
  })

  it('keeps cached sections visible after a background refresh error and retries them', async () => {
    const retryAccounts = vi.fn()
    const retryTransactions = vi.fn()
    render({
      accounts: {
        isLoading: false,
        isError: false,
        hasStaleError: true,
        data: [RON_ACCOUNT],
        onRetry: retryAccounts,
      },
      transactions: {
        isLoading: false,
        isError: false,
        hasStaleError: true,
        items: [txn({ id: 'cached', merchant: 'Cached bakery' })],
        hasMore: false,
        onRetry: retryTransactions,
      },
    })

    expect(screen.getByText('Cached bakery')).toBeVisible()
    expect(screen.getAllByText('RON 5,000.00').length).toBeGreaterThan(0)
    await userEvent.click(screen.getByRole('button', { name: i18n.t('common:retry') }))
    expect(retryAccounts).toHaveBeenCalledOnce()
    expect(retryTransactions).toHaveBeenCalledOnce()
  })
})

describe('TodayDashboard — explicit limits', () => {
  it('caps the recent list and says how many are shown', () => {
    const many = Array.from({ length: RECENT_TRANSACTIONS_LIMIT + 4 }, (_, i) =>
      txn({ id: `t-${i}`, merchant: `Merchant ${i}` }),
    )
    // Gate 9b-e-f-b — the query cannot return more than the cap any more, so
    // this is the DEFENSIVE path: `hasMore` is false and the note still has to
    // appear, because dropping rows is itself proof that more exist.
    render({ transactions: { isLoading: false, isError: false, items: many, hasMore: false } })
    const section = screen.getByRole('region', { name: i18n.t('money:today.recentTitle') })
    expect(within(section).getAllByRole('listitem')).toHaveLength(RECENT_TRANSACTIONS_LIMIT)
    expect(
      within(section).getByText(
        i18n.t('money:today.recentTruncated', { shown: RECENT_TRANSACTIONS_LIMIT }),
      ),
    ).toBeInTheDocument()
  })

  /**
   * Gate 9b-e-f-b — the case a length-based note got wrong. A household whose
   * entire history is exactly six transactions has nothing older, and the old
   * `totalAvailable > shown` comparison could only say so by accident.
   */
  it('shows exactly the cap with NO truncation note when nothing older exists', () => {
    const exact = Array.from({ length: RECENT_TRANSACTIONS_LIMIT }, (_, i) =>
      txn({ id: `t-${i}`, merchant: `Merchant ${i}` }),
    )
    render({ transactions: { isLoading: false, isError: false, items: exact, hasMore: false } })
    const section = screen.getByRole('region', { name: i18n.t('money:today.recentTitle') })
    expect(within(section).getAllByRole('listitem')).toHaveLength(RECENT_TRANSACTIONS_LIMIT)
    expect(screen.queryByTestId('today-recent-truncated')).not.toBeInTheDocument()
  })

  it('shows the truncation note when the sentinel proved older rows exist', () => {
    const exact = Array.from({ length: RECENT_TRANSACTIONS_LIMIT }, (_, i) =>
      txn({ id: `t-${i}`, merchant: `Merchant ${i}` }),
    )
    render({ transactions: { isLoading: false, isError: false, items: exact, hasMore: true } })
    expect(screen.getByTestId('today-recent-truncated')).toBeInTheDocument()
  })

  it.each([1, 3, 5])('shows all %i rows and no note below the cap', (count) => {
    const some = Array.from({ length: count }, (_, i) => txn({ id: `t-${i}`, merchant: `M${i}` }))
    render({ transactions: { isLoading: false, isError: false, items: some, hasMore: false } })
    const section = screen.getByRole('region', { name: i18n.t('money:today.recentTitle') })
    expect(within(section).getAllByRole('listitem')).toHaveLength(count)
    expect(screen.queryByTestId('today-recent-truncated')).not.toBeInTheDocument()
  })

  it('offers no Load more control — Today is a fixed summary, not a second list', () => {
    render({
      transactions: {
        isLoading: false,
        isError: false,
        items: [txn({ id: 't1', merchant: 'Bakery' })],
        hasMore: true,
      },
    })
    const section = screen.getByRole('region', { name: i18n.t('money:today.recentTitle') })
    expect(within(section).queryAllByRole('button', { name: /load more|încarcă/i })).toHaveLength(0)
    expect(section.querySelector('[data-txn-action]')).toBeNull()
  })

  it('links to the Money TRANSACTIONS tab, with a label that names the destination', () => {
    render()
    const section = screen.getByRole('region', { name: i18n.t('money:today.recentTitle') })
    const link = within(section).getByRole('link', {
      name: i18n.t('money:today.viewAllTransactions'),
    })
    expect(link).toHaveAttribute('href', '/app/money?tab=transactions')
  })

  it('caps the obligations list and says how many of how many are shown', () => {
    const many = Array.from({ length: OBLIGATIONS_LIMIT + 2 }, (_, i) =>
      bill({ occurrenceId: `occ-${i}`, dueDate: `2026-08-${String(19 + i).padStart(2, '0')}`, merchant: `Bill ${i}` }),
    )
    render({ safeToSpend: safeToSpend({}, many) })
    const section = screen.getByRole('region', { name: i18n.t('money:today.obligationsTitle') })
    expect(
      within(section).getByText(
        i18n.t('money:today.obligationsTruncated', {
          shown: OBLIGATIONS_LIMIT,
          total: OBLIGATIONS_LIMIT + 2,
        }),
      ),
    ).toBeInTheDocument()
  })

  it('shows no truncation note when nothing was cut', () => {
    render()
    expect(screen.queryByText(/Showing/)).not.toBeInTheDocument()
  })
})

describe('TodayDashboard — Gate 8a.1: no raw ISO dates reach the UI', () => {
  const ISO_DAY = /\b\d{4}-\d{2}-\d{2}\b/

  it('renders no bare YYYY-MM-DD anywhere in a fully populated English dashboard', () => {
    const { container } = render({
      language: 'en',
      safeToSpend: safeToSpend({}, [
        bill({ occurrenceId: 'occ-1', dueDate: '2026-08-25' }),
        bill({ occurrenceId: 'occ-2', dueDate: '2026-08-12', status: 'overdue' }),
      ]),
      goals: (
        <GoalsTodayView
          primary={null}
          progress={null}
          deposit={{ accountName: 'Term deposit', maturityDate: '2026-10-02' }}
          showEmpty
        />
      ),
    })
    expect(container.textContent ?? '').not.toMatch(ISO_DAY)
  })

  it('renders no bare YYYY-MM-DD anywhere in the same dashboard in Romanian', () => {
    const { container } = render({
      language: 'ro',
      safeToSpend: safeToSpend({}, [bill({ occurrenceId: 'occ-1', dueDate: '2026-08-25' })]),
    })
    const text = container.textContent ?? ''
    expect(text).not.toMatch(ISO_DAY)
    expect(text).toContain('25 aug. 2026')
  })

  it('localizes the Safe-to-Spend horizon, the next-income date and the deposit maturity', () => {
    render({
      language: 'en',
      goals: (
        <GoalsTodayView
          primary={null}
          progress={null}
          deposit={{ accountName: 'Term deposit', maturityDate: '2026-10-02' }}
          showEmpty
        />
      ),
    })
    // Horizon + next income live in the Safe-to-Spend card, maturity in goals.
    expect(screen.getAllByText(/Sep 5, 2026/).length).toBeGreaterThan(0)
    expect(screen.getByText('Oct 2, 2026')).toBeInTheDocument()
  })

  it('shows the SAME household day whatever the browser timezone reports', () => {
    const original = process.env.TZ
    const rendered: string[] = []
    for (const zone of ['Pacific/Kiritimati', 'Pacific/Midway', 'UTC']) {
      process.env.TZ = zone
      const { unmount } = render({ today: '2026-01-01', language: 'ro' })
      rendered.push(screen.getByTestId('today-date-line').textContent ?? '')
      unmount()
    }
    process.env.TZ = original
    expect(new Set(rendered).size).toBe(1)
    expect(rendered[0]).toContain('1 ianuarie 2026')
  })
})
