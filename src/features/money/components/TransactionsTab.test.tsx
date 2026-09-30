import { describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18n from '@/i18n'
import { renderWithProviders } from '@/test/render'
import type { AccountView, CategoryView } from '@/features/finance/model'
import type { PagedTransaction } from '../transactionsPageService'
import type { TransactionsPagination } from '../useTransactionsPage'
import { EMPTY_FILTERS, UNCATEGORIZED } from '../transactionFilters'
import type { TransactionFilterState } from '../transactionFilters'
import { TransactionsTab } from './TransactionsTab'

/**
 * Premium 1.0 Gate 9a — the list, the filters, the reset.
 * Premium 1.0 Gate 9b-e-e-b — and now every distinct paginated state.
 *
 * The six STRUCTURAL filters are no longer applied here, so this suite does
 * not test them here either: they are proved against real PostgreSQL. What is
 * tested is that the tab renders the right state for each shape the hook can
 * report, that the text filter's limitation is stated honestly while pages
 * remain, and that no total is ever invented.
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
  over: Partial<PagedTransaction> & Pick<PagedTransaction, 'id'>,
): PagedTransaction => ({
  type: 'expense', status: 'cleared', source: 'manual', account_id: 'acc-1',
  category_id: 'cat-1', amount: '25.0000', currency: 'RON', to_account_id: null,
  to_amount: null, to_currency: null, merchant: 'Kaufland', description: null,
  occurred_at: '2026-08-18', created_at: '2026-08-18T09:00:00.000Z',
  base_amount: '25.0000', is_archived: false,
  ...over,
})

const ROWS: PagedTransaction[] = [
  txn({ id: 't1', merchant: 'Kaufland', occurred_at: '2026-08-18' }),
  txn({ id: 't2', merchant: 'Metrorex', category_id: 'cat-2', occurred_at: '2026-08-15' }),
  txn({ id: 't3', merchant: 'Salariu', type: 'income', category_id: null, amount: '4200.0000', occurred_at: '2026-08-10' }),
  txn({ id: 't4', merchant: 'Zbor Paris', account_id: 'acc-2', currency: 'EUR', amount: '210.0000', category_id: null, occurred_at: '2026-07-20' }),
]

const fetchNextPage = vi.fn()

function pagination(over: Partial<TransactionsPagination> = {}): TransactionsPagination {
  const rows = over.rows ?? ROWS
  const hasNextPage = over.hasNextPage ?? false
  const pageCount = over.pageCount ?? (rows.length > 0 ? 1 : 0)
  return {
    isLoading: false,
    isError: false,
    isNextPageError: false,
    isFetchingNextPage: false,
    fetchNextPage,
    ...over,
    rows,
    loadedCount: rows.length,
    hasNextPage,
    pageCount,
    endReached: pageCount > 0 && !hasNextPage,
  }
}

function render(
  over: {
    pagination?: TransactionsPagination
    filters?: TransactionFilterState
    showArchived?: boolean
  } = {},
) {
  const onFiltersChange = vi.fn()
  const onShowArchivedChange = vi.fn()
  const utils = renderWithProviders(
    <TransactionsTab
      pagination={over.pagination ?? pagination()}
      showArchived={over.showArchived ?? false}
      onShowArchivedChange={onShowArchivedChange}
      filters={over.filters ?? EMPTY_FILTERS}
      onFiltersChange={onFiltersChange}
      accounts={accounts}
      categories={categories}
      currencyOptions={['EUR', 'RON', 'USD']}
      language="ro"
    />,
  )
  return { ...utils, onFiltersChange, onShowArchivedChange }
}

const summary = () => screen.getByTestId('txn-results-summary')
const state = (name: string) => document.querySelector(`[data-money-state="${name}"]`)
const loadMore = () => document.querySelector('[data-txn-action]')
const root = () => document.querySelector('[data-txn-loaded-count]')!

describe('TransactionsTab — the distinct load states', () => {
  it('renders the initial loading state and nothing else', () => {
    render({ pagination: pagination({ rows: [], isLoading: true, pageCount: 0 }) })
    expect(state('loading')).not.toBeNull()
    expect(screen.queryByTestId('txn-results-summary')).toBeNull()
  })

  it('renders an initial error, with no rows and no fabricated empty state', () => {
    render({ pagination: pagination({ rows: [], isError: true, pageCount: 0 }) })
    expect(state('error')).not.toBeNull()
    expect(state('empty')).toBeNull()
    expect(loadMore()).toBeNull()
  })

  it('distinguishes a database-empty household from a filtered result', () => {
    render({ pagination: pagination({ rows: [], pageCount: 0 }) })
    expect(state('empty')).not.toBeNull()
    expect(state('structural-filter-empty')).toBeNull()
  })

  it('renders structural-filter-empty when a filter is active and nothing came back', () => {
    render({
      pagination: pagination({ rows: [], pageCount: 0 }),
      filters: { ...EMPTY_FILTERS, type: 'income' },
    })
    expect(state('structural-filter-empty')).not.toBeNull()
    expect(state('empty')).toBeNull()
  })
})

describe('TransactionsTab — archived recovery surface', () => {
  it('requests the archived view from an always-reachable control', async () => {
    const user = userEvent.setup()
    const { onShowArchivedChange } = render()
    await user.click(screen.getByTestId('money-toggle-archived-transactions'))
    expect(onShowArchivedChange).toHaveBeenCalledWith(true)
  })

  it('retries the failed first page without fabricating an empty result', async () => {
    const retry = vi.fn()
    render({ pagination: pagination({ rows: [], isError: true, pageCount: 0, retry }) })
    await userEvent.click(screen.getByRole('button', { name: i18n.t('common:retry') }))
    expect(retry).toHaveBeenCalledOnce()
    expect(state('empty')).toBeNull()
  })

  it('renders a truthful archived-empty state and a way back to active rows', async () => {
    const user = userEvent.setup()
    const { onShowArchivedChange } = render({
      showArchived: true,
      pagination: pagination({ rows: [], pageCount: 0 }),
    })
    expect(state('archived-empty')).not.toBeNull()
    expect(state('empty')).toBeNull()
    await user.click(screen.getByTestId('money-toggle-archived-transactions'))
    expect(onShowArchivedChange).toHaveBeenCalledWith(false)
  })

  it('shows archived rows without active filters or an add action', () => {
    const archived = ROWS.map((row) => ({ ...row, is_archived: true }))
    const { container } = render({ showArchived: true, pagination: pagination({ rows: archived }) })
    expect(container.querySelector('[data-txn-lifecycle-view="archived"]')).not.toBeNull()
    expect(screen.queryByTestId('money-add-transaction')).toBeNull()
    expect(screen.queryByLabelText(i18n.t('money:money.transactionsSearchLabel'))).toBeNull()
    expect(screen.getAllByRole('button', { name: i18n.t('money:txn.restore') })).toHaveLength(4)
  })
})

describe('TransactionsTab — Load more', () => {
  it('offers Load more exactly while a next page exists', () => {
    render({ pagination: pagination({ hasNextPage: true }) })
    expect(loadMore()).not.toBeNull()
    expect(loadMore()!.getAttribute('data-txn-action')).toBe('load-more')
  })

  it('removes Load more once the end is reached', () => {
    render({ pagination: pagination({ hasNextPage: false }) })
    expect(loadMore()).toBeNull()
  })

  it('calls fetchNextPage on click', async () => {
    fetchNextPage.mockClear()
    const user = userEvent.setup()
    render({ pagination: pagination({ hasNextPage: true }) })
    await user.click(loadMore() as HTMLElement)
    expect(fetchNextPage).toHaveBeenCalledTimes(1)
  })

  it('keeps the control in the DOM while the next page loads, marked busy', () => {
    render({ pagination: pagination({ hasNextPage: true, isFetchingNextPage: true }) })
    const button = loadMore()!
    expect(button).not.toBeNull()
    expect(button.getAttribute('aria-busy')).toBe('true')
  })

  it('shows a next-page error beside the button and keeps every loaded row', () => {
    render({ pagination: pagination({ hasNextPage: true, isNextPageError: true }) })
    expect(state('next-page-error')).not.toBeNull()
    // The section error must NOT be used for a next-page failure.
    expect(state('error')).toBeNull()
    expect(screen.getByText('Kaufland')).toBeTruthy()
    expect(loadMore()!.getAttribute('data-txn-action')).toBe('retry')
  })

  it('has no infinite scroll and no numbered pages', () => {
    const { container } = render({ pagination: pagination({ hasNextPage: true }) })
    expect(container.querySelector('[data-testid*="sentinel"]')).toBeNull()
    expect(container.querySelector('nav[aria-label*="agin"]')).toBeNull()
  })
})

describe('TransactionsTab — the count is loaded, never total', () => {
  it('says "loaded" while pages remain', () => {
    render({ pagination: pagination({ hasNextPage: true }) })
    expect(summary().textContent).toContain(i18n.t('money:money.loadedSoFar', { count: 4 }))
  })

  it('only says "all N that match" once the end is reached', () => {
    render({ pagination: pagination({ hasNextPage: false }) })
    expect(summary().textContent).toContain(i18n.t('money:money.allLoaded', { count: 4 }))
  })

  it('announces the count politely', () => {
    render({ pagination: pagination({ hasNextPage: true }) })
    expect(summary().getAttribute('aria-live')).toBe('polite')
    expect(summary().getAttribute('role')).toBe('status')
  })
})

/**
 * Gate 9b-e-g — the search moved into the database, so the states that existed
 * to describe its old, partial reach are gone. These tests replace them, and
 * the first two are the ones that would catch a regression to the old model:
 * the tab must not re-invent a "partial" answer, and must not re-add a
 * disclaimer about history it can now actually see.
 */
describe('TransactionsTab — the search is server-side and says so by saying nothing', () => {
  it('adds no scope caveat while pages remain — the search already saw them', () => {
    render({
      pagination: pagination({ hasNextPage: true }),
      filters: { ...EMPTY_FILTERS, text: 'kaufland' },
    })
    const text = summary().textContent ?? ''
    expect(text).not.toMatch(/încărcate\. Pot exista|transactions loaded\. There may be/)
  })

  it('marks itself as server-side, so the harness and e2e can assert the model', () => {
    render({ filters: { ...EMPTY_FILTERS, text: 'kaufland' } })
    expect(root().getAttribute('data-txn-search-server-side')).toBe('true')
  })

  it('reports a search miss as ABSOLUTE even while pages remain', () => {
    render({
      pagination: pagination({ hasNextPage: true, rows: [] }),
      filters: { ...EMPTY_FILTERS, text: 'nu exista nicaieri' },
    })
    expect(state('search-empty')).not.toBeNull()
    // The states that described a partial search must not come back.
    expect(state('text-empty-partial')).toBeNull()
    expect(state('text-empty-complete')).toBeNull()
  })

  it('reports a search miss as ABSOLUTE when everything is loaded too', () => {
    render({
      pagination: pagination({ hasNextPage: false, rows: [] }),
      filters: { ...EMPTY_FILTERS, text: 'nu exista nicaieri' },
    })
    expect(state('search-empty')).not.toBeNull()
    expect(loadMore()).toBeNull()
  })

  it('distinguishes a search miss from an unfiltered empty household', () => {
    render({ pagination: pagination({ rows: [] }), filters: EMPTY_FILTERS })
    expect(state('empty')).not.toBeNull()
    expect(state('search-empty')).toBeNull()
  })

  it('distinguishes a search miss from a structural-filter miss', () => {
    render({
      pagination: pagination({ rows: [] }),
      filters: { ...EMPTY_FILTERS, type: 'income' },
    })
    expect(state('structural-filter-empty')).not.toBeNull()
    expect(state('search-empty')).toBeNull()
  })

  it('renders exactly the rows the query returned, without narrowing them again', () => {
    // Every row comes back even though none of them contains this term: the
    // database decided what matched, and second-guessing it here could only
    // ever hide rows it said were matches.
    render({ filters: { ...EMPTY_FILTERS, text: 'zzz-not-in-any-row' } })
    expect(screen.getByText('Salariu')).toBeTruthy()
    expect(screen.getByText('Kaufland')).toBeTruthy()
    expect(root().getAttribute('data-txn-rendered-count')).toBe('4')
  })

  it('reports the loaded count, which is now also the matched count', () => {
    render({ filters: { ...EMPTY_FILTERS, text: 'salariu' } })
    expect(summary().textContent).toContain(i18n.t('money:money.allLoaded', { count: 4 }))
  })
})

describe('TransactionsTab — filter options come from the contract, not the rows', () => {
  /** The advanced filters live behind the bar's own expand toggle. */
  async function expandFilters(user: ReturnType<typeof userEvent.setup>) {
    const toggle = document.querySelector('[aria-expanded="false"]')
    if (toggle) await user.click(toggle as HTMLElement)
  }

  it('offers all four transaction types even though the rows have two', async () => {
    const user = userEvent.setup()
    render()
    await expandFilters(user)
    const select = screen.getByLabelText(i18n.t('money:money.filterType')) as HTMLSelectElement
    const values = [...select.options].map((o) => o.value).filter(Boolean)
    expect(values).toEqual(['expense', 'income', 'transfer', 'adjustment'])
  })

  it('offers a currency that appears in NO loaded row', async () => {
    const user = userEvent.setup()
    render()
    await expandFilters(user)
    const select = screen.getByLabelText(i18n.t('money:money.filterCurrency')) as HTMLSelectElement
    const values = [...select.options].map((o) => o.value).filter(Boolean)
    // USD is offered by the household-scoped list even though no loaded row
    // uses it — the exact case `currenciesIn(transactions)` could not serve.
    expect(values).toContain('USD')
  })

  it('reports a filter change up rather than owning it', async () => {
    const user = userEvent.setup()
    const { onFiltersChange } = render()
    await expandFilters(user)
    await user.selectOptions(screen.getByLabelText(i18n.t('money:money.filterType')), 'income')
    expect(onFiltersChange).toHaveBeenCalled()
  })

  it('offers the uncategorized sentinel as its own option', async () => {
    const user = userEvent.setup()
    render()
    await expandFilters(user)
    const select = screen.getByLabelText(i18n.t('money:money.filterCategory')) as HTMLSelectElement
    expect([...select.options].map((o) => o.value)).toContain(UNCATEGORIZED)
  })
})

describe('TransactionsTab — exposed state, for the capture run and the a11y scan', () => {
  it('publishes the loaded, rendered and page counts', () => {
    const { container } = render({ pagination: pagination({ hasNextPage: true }) })
    const root = container.querySelector('[data-txn-loaded-count]')!
    expect(root.getAttribute('data-txn-loaded-count')).toBe('4')
    expect(root.getAttribute('data-txn-rendered-count')).toBe('4')
    expect(root.getAttribute('data-txn-has-next-page')).toBe('true')
    expect(root.getAttribute('data-txn-end-reached')).toBe('false')
  })

  it('reports rendered EQUAL to loaded — the browser narrows nothing now', () => {
    const { container } = render({ filters: { ...EMPTY_FILTERS, text: 'salariu' } })
    const root = container.querySelector('[data-txn-loaded-count]')!
    // Before Gate 9b-e-g these could differ: the query loaded 4 and the
    // browser filter left 1 standing. The database now returns exactly the
    // matches, so a difference between the two would mean rows were being
    // hidden after the database said they matched.
    expect(root.getAttribute('data-txn-loaded-count')).toBe('4')
    expect(root.getAttribute('data-txn-rendered-count')).toBe('4')
  })
})
