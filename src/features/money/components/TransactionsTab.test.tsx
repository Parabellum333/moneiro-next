import { beforeAll, describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18n from '@/i18n'
import { renderWithProviders } from '@/test/render'
import type { AccountView, CategoryView, TransactionView } from '@/features/finance/model'
import { TRANSACTIONS_QUERY_LIMIT } from '../moneyContract'
import { TransactionsTab } from './TransactionsTab'

/**
 * Premium 1.0 Gate 9a — Money → Transactions: the list, the search, every
 * filter, the reset, and the strict separation between "no transactions" and
 * "nothing matched".
 */

// The real edit/archive modals mount their own hooks; the list's own behaviour
// is covered exhaustively in TransactionList.test.tsx, so this suite keeps the
// write plumbing inert and focuses on the tab.
vi.mock('@/features/finance/useFinance', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/finance/useFinance')>()
  const inert = () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false, isError: false })
  return {
    ...actual,
    useArchiveTransaction: inert,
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

const accounts: AccountView[] = [
  {
    id: 'acc-1', name: 'Everyday', type: 'checking', currency: 'RON', initial_balance: '0',
    institution: null, include_in_net_worth: true, is_liability: false,
    available_for_spending: true, is_archived: false, balance: '1000.0000', overdraft_limit: null,
  },
  {
    id: 'acc-2', name: 'Euro pot', type: 'savings', currency: 'EUR', initial_balance: '0',
    institution: null, include_in_net_worth: true, is_liability: false,
    available_for_spending: false, is_archived: false, balance: '500.0000', overdraft_limit: null,
  },
]

const categories: CategoryView[] = [
  { id: 'cat-1', key: 'groceries', name: null, kind: 'expense', is_default: true, is_essential: true, is_archived: false },
  { id: 'cat-2', key: 'transport', name: null, kind: 'expense', is_default: true, is_essential: false, is_archived: false },
]

const txn = (
  over: Partial<TransactionView> & Pick<TransactionView, 'id'>,
): TransactionView => ({
  type: 'expense', status: 'cleared', source: 'manual', account_id: 'acc-1',
  category_id: 'cat-1', amount: '25.0000', currency: 'RON', to_account_id: null,
  to_amount: null, to_currency: null, merchant: 'Kaufland', description: null,
  occurred_at: '2026-08-18', base_amount: '25.0000', is_archived: false,
  ...over,
})

const TRANSACTIONS: TransactionView[] = [
  txn({ id: 't1', merchant: 'Kaufland', occurred_at: '2026-08-18' }),
  txn({ id: 't2', merchant: 'Metrorex', category_id: 'cat-2', occurred_at: '2026-08-15' }),
  txn({ id: 't3', merchant: 'Salariu', type: 'income', category_id: null, amount: '4200.0000', occurred_at: '2026-08-10' }),
  txn({ id: 't4', merchant: 'Zbor Paris', account_id: 'acc-2', currency: 'EUR', amount: '210.0000', category_id: null, occurred_at: '2026-07-20' }),
]

function render(over: Partial<Parameters<typeof TransactionsTab>[0]> = {}) {
  return renderWithProviders(
    <TransactionsTab
      transactions={TRANSACTIONS}
      accounts={accounts}
      categories={categories}
      language="en"
      isLoading={false}
      isError={false}
      {...over}
    />,
  )
}

const summary = () => screen.getByTestId('txn-results-summary')
const rows = () => screen.queryAllByTestId(/^txn-edit-/).map((el) => el.getAttribute('data-testid'))

async function openFilters(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByTestId('txn-filters-toggle'))
}

beforeAll(async () => {
  await i18n.changeLanguage('en')
})

describe('TransactionsTab — list', () => {
  it('renders every loaded transaction with its own merchant and currency', () => {
    render()
    expect(screen.getByText('Kaufland')).toBeInTheDocument()
    expect(screen.getByText('Metrorex')).toBeInTheDocument()
    expect(screen.getByText(/€210\.00/)).toBeInTheDocument()
    expect(rows()).toHaveLength(4)
  })

  it('states the result count and the exact set it searched', () => {
    render()
    expect(summary().textContent).toContain(i18n.t('money:money.resultsCount', { count: 4 }))
    expect(summary().textContent).toContain(
      i18n.t('money:money.scopeNoteFull', { count: 4 }),
    )
  })

  it('says it searched only the most recent page once the query cap is reached', () => {
    const many = Array.from({ length: TRANSACTIONS_QUERY_LIMIT }, (_, i) =>
      txn({ id: `t-${i}`, merchant: `Merchant ${i}` }),
    )
    render({ transactions: many })
    expect(summary().textContent).toContain(
      i18n.t('money:money.scopeNote', { count: TRANSACTIONS_QUERY_LIMIT }),
    )
    expect(summary().textContent).not.toContain(i18n.t('money:money.scopeNoteFull', { count: TRANSACTIONS_QUERY_LIMIT }))
  })

  it('renders dates localized, never as raw ISO', () => {
    const { container } = render()
    expect(container.textContent ?? '').not.toMatch(/\b\d{4}-\d{2}-\d{2}\b/)
    expect(screen.getByText(/Aug 18, 2026/)).toBeInTheDocument()
  })
})

describe('TransactionsTab — search', () => {
  it('narrows the list and updates the announced count', async () => {
    const user = userEvent.setup()
    render()
    await user.type(screen.getByTestId('txn-search'), 'metro')

    expect(rows()).toHaveLength(1)
    expect(screen.getByText('Metrorex')).toBeInTheDocument()
    expect(summary().textContent).toContain(i18n.t('money:money.resultsCount', { count: 1 }))
  })

  it('announces results through a live region, so a screen reader hears the new count', () => {
    render()
    expect(summary()).toHaveAttribute('role', 'status')
    expect(summary()).toHaveAttribute('aria-live', 'polite')
  })

  it('is reachable and operable from the keyboard alone', async () => {
    const user = userEvent.setup()
    render()
    const search = screen.getByTestId('txn-search')
    await user.click(search)
    await user.keyboard('kauf')
    expect(search).toHaveFocus()
    expect(rows()).toHaveLength(1)
  })

  it('has a real label, not a placeholder standing in for one', () => {
    render()
    expect(
      screen.getByLabelText(i18n.t('money:money.transactionsSearchLabel')),
    ).toBeInTheDocument()
  })
})

describe('TransactionsTab — filters', () => {
  it('filters by account', async () => {
    const user = userEvent.setup()
    render()
    await openFilters(user)
    await user.selectOptions(screen.getByTestId('txn-filter-account'), 'acc-2')
    expect(rows()).toHaveLength(1)
    expect(screen.getByText('Zbor Paris')).toBeInTheDocument()
  })

  it('filters by category, including a real "without a category" choice', async () => {
    const user = userEvent.setup()
    render()
    await openFilters(user)

    await user.selectOptions(screen.getByTestId('txn-filter-category'), 'cat-2')
    expect(rows()).toHaveLength(1)

    await user.selectOptions(
      screen.getByTestId('txn-filter-category'),
      screen.getByRole('option', { name: i18n.t('money:money.filterUncategorized') }),
    )
    expect(rows()).toHaveLength(2)
  })

  it('filters by type', async () => {
    const user = userEvent.setup()
    render()
    await openFilters(user)
    await user.selectOptions(screen.getByTestId('txn-filter-type'), 'income')
    expect(rows()).toHaveLength(1)
    expect(screen.getByText('Salariu')).toBeInTheDocument()
  })

  it('filters by currency, offering only currencies really present', async () => {
    const user = userEvent.setup()
    render()
    await openFilters(user)
    const select = screen.getByTestId('txn-filter-currency')
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual([
      i18n.t('money:money.filterAll'),
      'EUR',
      'RON',
    ])
    await user.selectOptions(select, 'EUR')
    expect(rows()).toHaveLength(1)
  })

  it('filters by date range', async () => {
    const user = userEvent.setup()
    render()
    await openFilters(user)
    await user.type(screen.getByTestId('txn-filter-from'), '2026-08-01')
    expect(rows()).toHaveLength(3)
    await user.type(screen.getByTestId('txn-filter-to'), '2026-08-16')
    expect(rows()).toHaveLength(2)
  })

  it('combines filters with AND', async () => {
    const user = userEvent.setup()
    render()
    await openFilters(user)
    await user.selectOptions(screen.getByTestId('txn-filter-account'), 'acc-1')
    await user.selectOptions(screen.getByTestId('txn-filter-type'), 'income')
    expect(rows()).toHaveLength(1)
    expect(screen.getByText('Salariu')).toBeInTheDocument()
  })

  it('shows how many filters are active and resets every one of them', async () => {
    const user = userEvent.setup()
    render()
    await openFilters(user)
    await user.selectOptions(screen.getByTestId('txn-filter-account'), 'acc-1')
    await user.selectOptions(screen.getByTestId('txn-filter-type'), 'expense')
    expect(screen.getByTestId('txn-filters-toggle').textContent).toContain(
      i18n.t('money:money.filtersActive', { count: 2 }),
    )

    await user.click(screen.getByTestId('txn-filters-reset'))
    expect(rows()).toHaveLength(4)
    expect(screen.queryByTestId('txn-filters-reset')).not.toBeInTheDocument()
  })

  it('exposes the filter panel as a real disclosure', async () => {
    const user = userEvent.setup()
    render()
    const toggle = screen.getByTestId('txn-filters-toggle')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await openFilters(user)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
  })
})

describe('TransactionsTab — empty states are never confused', () => {
  it('shows the zero-transactions state, with no filter bar at all', () => {
    render({ transactions: [] })
    expect(screen.getByText(i18n.t('money:money.transactionsEmptyTitle'))).toBeInTheDocument()
    expect(screen.queryByTestId('txn-search')).not.toBeInTheDocument()
    expect(screen.queryByTestId('txn-results-summary')).not.toBeInTheDocument()
  })

  it('shows a DIFFERENT state when filters matched nothing, and offers a reset', async () => {
    const user = userEvent.setup()
    render()
    await user.type(screen.getByTestId('txn-search'), 'zzzz')

    expect(screen.getByText(i18n.t('money:money.filteredEmptyTitle'))).toBeInTheDocument()
    expect(screen.queryByText(i18n.t('money:money.transactionsEmptyTitle'))).not.toBeInTheDocument()
    expect(summary().textContent).toContain(i18n.t('money:money.resultsCount', { count: 0 }))
    expect(
      screen.getAllByRole('button', { name: i18n.t('money:money.filtersReset') }).length,
    ).toBeGreaterThan(0)
  })

  it('reports an error distinctly from an empty list', () => {
    render({ isError: true, transactions: [] })
    expect(screen.getByText(i18n.t('money:money.sectionErrorTitle'))).toBeInTheDocument()
    expect(screen.queryByText(i18n.t('money:money.transactionsEmptyTitle'))).not.toBeInTheDocument()
  })

  it('shows placeholders while loading, never an empty state', () => {
    render({ isLoading: true, transactions: [] })
    expect(screen.queryByText(i18n.t('money:money.transactionsEmptyTitle'))).not.toBeInTheDocument()
    expect(screen.queryByText(i18n.t('money:money.sectionErrorTitle'))).not.toBeInTheDocument()
  })
})

describe('TransactionsTab — create', () => {
  it('opens the SAME transaction form the global Add flow uses', async () => {
    const user = userEvent.setup()
    render()
    await user.click(screen.getByTestId('money-add-transaction'))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })

  it('cannot invite a transaction when there is no account to record it against', () => {
    render({ accounts: [], transactions: [] })
    expect(screen.queryByTestId('money-add-transaction')).not.toBeInTheDocument()
  })
})
