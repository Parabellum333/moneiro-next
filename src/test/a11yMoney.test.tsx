import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18n from '@/i18n'
import { renderWithProviders } from './render'
import { expectNoA11yViolations } from './a11y'
import type { AccountView, CategoryView, TransactionView } from '@/features/finance/model'
import { MoneyView } from '@/features/money/MoneyView'
import { EMPTY_FILTERS } from '@/features/money/transactionFilters'
import { MONEY_MASTER_DETAIL_QUERY } from '@/features/money/moneyContract'
import { setMatchingMediaQueries } from './matchMedia'

/**
 * Premium 1.0 Gate 9a — structural a11y for Money, scanned as the real,
 * fully-populated page: both tabs, the account master-detail, the search and
 * filter controls, and the transaction list. `MoneyView` is prop-driven, so
 * the whole surface renders from synthetic data with no query mocking.
 *
 * The two jsdom-only rule exceptions (`color-contrast`, `target-size`) are
 * documented in `docs/ui-quality-guardrails.md`; both run for real against
 * this same surface in `e2e/accessibility.spec.ts`.
 */

// Track C, CI-C1 — no categorization rules in this surface.
// Track C, CI-C13 — no usage data here: categories keep their given order.
// Track C, CI-C2 — no tags in this surface.
vi.mock('@/features/finance/components/ReviewInboxButton', () => ({ ReviewInboxButton: () => null }))
vi.mock('@/features/finance/useTransactionTags', () => ({
  useTransactionTags: () => ({ data: undefined }),
  useSaveTransactionTags: () => ({ mutateAsync: async () => {} }),
}))
vi.mock('@/features/finance/useCategoryUsage', () => ({ useCategoryUsage: () => ({ data: undefined }) }))
vi.mock('@/features/finance/useCategorizationRules', () => ({
  useCategorizationRules: () => ({ data: [] }),
}))
vi.mock('@/features/finance/useFinance', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/finance/useFinance')>()
  const inert = () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false, isError: false })
  return {
    ...actual,
    useArchiveTransaction: inert,
    useRestoreTransaction: inert,
    useCreateIncomeExpense: inert,
    useUpdateIncomeExpense: inert,
    useUpdateAdjustment: inert,
    useCreateTransfer: inert,
    useUpdateTransfer: inert,
  }
})
vi.mock('@/features/profile/useProfile', () => ({
  useProfile: () => ({ data: { base_currency: 'RON' } }),
}))
vi.mock('@/features/fx/components/FxRateSelector', () => ({ FxRateSelector: () => null }))
vi.mock('@/features/finance/components/AccountWizard', () => ({ AccountWizard: () => null }))

const account = (
  over: Partial<AccountView> & Pick<AccountView, 'id' | 'name' | 'currency' | 'balance'>,
): AccountView => ({
  type: 'checking', initial_balance: '0', institution: 'Bank', include_in_net_worth: true,
  is_liability: false, available_for_spending: true, is_archived: false, overdraft_limit: null,
  ...over,
})

const ACCOUNTS: AccountView[] = [
  account({ id: 'acc-1', name: 'Everyday', currency: 'RON', balance: '4250.0000' }),
  account({ id: 'acc-2', name: 'Euro pot', currency: 'EUR', balance: '900.0000', type: 'savings' }),
  account({ id: 'acc-3', name: 'Credit card', currency: 'RON', balance: '-250.0000', type: 'card', is_liability: true }),
]

const CATEGORIES: CategoryView[] = [
  { id: 'cat-1', key: 'groceries', name: null, kind: 'expense', is_default: true, is_essential: true, is_archived: false },
  { id: 'cat-2', key: 'salary', name: null, kind: 'income', is_default: true, is_essential: false, is_archived: false },
]

const TRANSACTIONS: TransactionView[] = [
  {
    id: 't1', type: 'expense', status: 'cleared', source: 'manual', account_id: 'acc-1',
    category_id: 'cat-1', amount: '125.5000', currency: 'RON', to_account_id: null, to_amount: null,
    to_currency: null, merchant: 'Kaufland', description: null, occurred_at: '2026-08-15',
    base_amount: '125.5000', is_archived: false,
  },
  {
    id: 't2', type: 'income', status: 'cleared', source: 'manual', account_id: 'acc-1',
    category_id: 'cat-2', amount: '4200.0000', currency: 'RON', to_account_id: null, to_amount: null,
    to_currency: null, merchant: 'Salary', description: null, occurred_at: '2026-08-10',
    base_amount: '4200.0000', is_archived: false,
  },
]

const READY = { isLoading: false, isError: false }

/**
 * Gate 9b-e-e-b — the transactions prop is the PAGINATED state now, and the
 * filter state is owned by the container. The default here is a complete,
 * single-page result; individual tests override it to scan a specific state.
 */
function page(over: Partial<Parameters<typeof MoneyView>[0]['transactions']> = {}) {
  const rows = over.rows ?? (TRANSACTIONS as unknown as Parameters<typeof MoneyView>[0]['transactions']['rows'])
  const hasNextPage = over.hasNextPage ?? false
  return {
    isLoading: false,
    isError: false,
    isNextPageError: false,
    isFetchingNextPage: false,
    fetchNextPage: () => undefined,
    ...over,
    rows,
    loadedCount: rows.length,
    hasNextPage,
    pageCount: rows.length > 0 ? 1 : 0,
    endReached: rows.length > 0 && !hasNextPage,
  }
}

function renderMoney(over: Partial<Parameters<typeof MoneyView>[0]> = {}) {
  return renderWithProviders(
    <MoneyView
      activeTab="accounts"
      onTabChange={vi.fn()}
      selectedAccountId="acc-1"
      onSelectAccount={vi.fn()}
      accounts={{ ...READY, data: ACCOUNTS }}
      transactions={page()}
      showArchivedTransactions={false}
      onShowArchivedTransactionsChange={vi.fn()}
      filters={EMPTY_FILTERS}
      onFiltersChange={vi.fn()}
      currencyOptions={['EUR', 'RON']}
      categories={CATEGORIES}
      language="en"
      defaultCurrency="RON"
      showAdvancedTools
      {...over}
    />,
  )
}

beforeAll(async () => {
  await i18n.changeLanguage('en')
})

// Scan the desktop master-detail shape; the linear (narrow) shape is covered
// in AccountsTab.test.tsx and in the Chromium scans.
let restoreMedia = () => {}
beforeEach(() => {
  restoreMedia = setMatchingMediaQueries([MONEY_MASTER_DETAIL_QUERY])
})
afterEach(() => {
  restoreMedia()
})

describe('a11y — Money', () => {
  it('has no blocking findings on the Accounts tab, with a selected account', async () => {
    const { container } = renderMoney()
    // Present in both panes (the list row and the selected-account summary).
    expect(screen.getAllByText('Everyday').length).toBeGreaterThan(0)
    await expectNoA11yViolations(container, 'page:Money')
  })

  it('has no blocking findings on the Transactions tab', async () => {
    const { container } = renderMoney({ activeTab: 'transactions' })
    expect(screen.getByTestId('txn-search')).toBeInTheDocument()
    await expectNoA11yViolations(container, 'page:Money')
  })

  it('has no blocking findings with the filter panel open', async () => {
    const user = userEvent.setup()
    const { container } = renderMoney({ activeTab: 'transactions' })
    await user.click(screen.getByTestId('txn-filters-toggle'))
    expect(screen.getByTestId('txn-filter-account')).toBeInTheDocument()
    await expectNoA11yViolations(container, 'page:Money')
  })

  it('has no blocking findings in the empty and error states', async () => {
    const empty = renderMoney({ accounts: { ...READY, data: [] }, transactions: page({ rows: [] }) })
    await expectNoA11yViolations(empty.container, 'page:Money')
    empty.unmount()

    const failed = renderMoney({
      activeTab: 'transactions',
      transactions: page({ rows: [], isError: true }),
    })
    await expectNoA11yViolations(failed.container, 'page:Money')
  })

  it('keeps a gapless h1 → h2 → h3 heading outline', () => {
    renderMoney()
    const levels = Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, h6')).map((h) =>
      Number(h.tagName[1]),
    )
    expect(levels[0]).toBe(1)
    expect(levels.filter((l) => l === 1)).toHaveLength(1)
    for (let i = 1; i < levels.length; i++) {
      expect(levels[i]! - levels[i - 1]!, `heading level jumped at index ${i}`).toBeLessThanOrEqual(1)
    }
  })

  it('labels every search and filter control, and names the account list', async () => {
    const user = userEvent.setup()
    renderMoney({ activeTab: 'transactions' })
    expect(screen.getByLabelText(i18n.t('money:money.transactionsSearchLabel'))).toBeInTheDocument()

    await user.click(screen.getByTestId('txn-filters-toggle'))
    for (const key of [
      'money:money.filterAccount',
      'money:money.filterCategory',
      'money:money.filterType',
      'money:money.filterCurrency',
      'money:money.filterFrom',
      'money:money.filterTo',
    ] as const) {
      expect(screen.getByLabelText(i18n.t(key))).toBeInTheDocument()
    }
  })

  it('exposes the tabs with a real tablist and a named region for the secondary links', () => {
    renderMoney()
    expect(screen.getByRole('tablist', { name: i18n.t('money:money.title') })).toBeInTheDocument()
    expect(
      screen.getByRole('region', { name: i18n.t('money:money.secondaryTitle') }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('list', { name: i18n.t('money:money.accountsListLabel') }),
    ).toBeInTheDocument()
  })

  it('never conveys the selected account by colour alone', () => {
    renderMoney({ selectedAccountId: 'acc-2' })
    const row = screen.getByTestId('account-row-acc-2')
    expect(row).toHaveAttribute('aria-current', 'true')
    expect(row.textContent).toContain(i18n.t('money:money.accountSelected'))
  })
})
