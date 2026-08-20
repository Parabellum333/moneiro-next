import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18n from '@/i18n'
import { renderWithProviders } from '@/test/render'
import type { AccountView, TransactionView } from '@/features/finance/model'
import { setMatchingMediaQueries } from '@/test/matchMedia'
import { MONEY_MASTER_DETAIL_QUERY, MONEY_TABS, isMoneyTab } from './moneyContract'

/**
 * Premium 1.0 Gate 9a — the Money CONTAINER: which tab it shows, how tab and
 * account selection live in the URL, and that one failed query degrades only
 * its own tab.
 */

const holder = vi.hoisted(() => ({
  accounts: { data: [] as AccountView[], isLoading: false, isPending: false, isError: false },
  /**
   * Gate 9b-e-e-b — the container reads a PAGINATED hook now, so the fixture
   * is the shape that hook returns. `data`/`isPending` belonged to a single
   * query and no longer exist here.
   */
  transactions: {
    rows: [] as TransactionView[],
    loadedCount: 0,
    hasNextPage: false,
    endReached: true,
    pageCount: 1,
    isLoading: false,
    isError: false,
    isNextPageError: false,
    isFetchingNextPage: false,
    fetchNextPage: () => undefined,
  },
}))

vi.mock('@/features/finance/useFinance', () => ({
  useAccounts: () => holder.accounts,
  useCategories: () => ({ data: [] }),
  useHousehold: () => ({ data: 'household-1' }),
  useArchiveTransaction: () => ({ mutate: vi.fn(), isPending: false }),
}))
vi.mock('./useTransactionsPage', () => ({
  useTransactionsPage: () => holder.transactions,
  useTransactionCurrencies: () => ({ data: ['RON'] }),
}))
vi.mock('@/features/profile/useProfile', () => ({
  useProfile: () => ({ data: { base_currency: 'RON' } }),
}))
vi.mock('@/features/finance/components/AccountWizard', () => ({
  AccountWizard: () => null,
}))
vi.mock('@/features/finance/components/TransactionFormModal', () => ({
  TransactionFormModal: ({ open }: { open: boolean }) =>
    open ? <div role="dialog" aria-label="transaction form" /> : null,
}))

const { MoneyPage } = await import('./MoneyPage')

const ACCOUNT: AccountView = {
  id: 'acc-1', name: 'Everyday', type: 'checking', currency: 'RON', initial_balance: '0',
  institution: null, include_in_net_worth: true, is_liability: false,
  available_for_spending: true, is_archived: false, balance: '1500.0000', overdraft_limit: null,
}
const ACCOUNT_2: AccountView = { ...ACCOUNT, id: 'acc-2', name: 'Euro pot', currency: 'EUR', balance: '800.0000' }

const TXN: TransactionView = {
  id: 't1', type: 'expense', status: 'cleared', source: 'manual', account_id: 'acc-1',
  category_id: null, amount: '25.0000', currency: 'RON', to_account_id: null, to_amount: null,
  to_currency: null, merchant: 'Kaufland', description: null, occurred_at: '2026-08-18',
  base_amount: '25.0000', is_archived: false,
}

const render = (path = '/app/money') => renderWithProviders(<MoneyPage />, { initialPath: path })

beforeAll(async () => {
  await i18n.changeLanguage('en')
})

// Gate 9a.1 — these suites assert the desktop master-detail behaviour, so
// they run at a width where the panel exists.
let restoreMedia = () => {}
afterEach(() => {
  restoreMedia()
  restoreMedia = () => {}
})

beforeEach(() => {
  restoreMedia = setMatchingMediaQueries([MONEY_MASTER_DETAIL_QUERY])
  holder.accounts = { data: [ACCOUNT, ACCOUNT_2], isLoading: false, isPending: false, isError: false }
  holder.transactions = {
    rows: [TXN],
    loadedCount: [TXN].length,
    hasNextPage: false,
    endReached: true,
    pageCount: 1,
    isLoading: false,
    isError: false,
    isNextPageError: false,
    isFetchingNextPage: false,
    fetchNextPage: () => undefined,
  }
})

describe('MoneyPage — tabs', () => {
  it('exposes exactly the approved tabs — Debts and Savings stay in Plans', () => {
    render()
    const tablist = screen.getByRole('tablist', { name: i18n.t('money:money.title') })
    expect(within(tablist).getAllByRole('tab').map((el) => el.textContent)).toEqual([
      i18n.t('money:money.tabAccounts'),
      i18n.t('money:money.tabTransactions'),
    ])
    expect(MONEY_TABS).toEqual(['accounts', 'transactions'])
  })

  it('defaults to Accounts, so every existing link to /app/money lands where it always did', () => {
    render('/app/money')
    expect(screen.getByRole('tab', { name: i18n.t('money:money.tabAccounts') })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    expect(screen.getByRole('list', { name: i18n.t('money:money.accountsListLabel') })).toBeInTheDocument()
  })

  it('opens the Transactions tab from a deep link', () => {
    render('/app/money?tab=transactions')
    expect(
      screen.getByRole('tab', { name: i18n.t('money:money.tabTransactions') }),
    ).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('txn-search')).toBeInTheDocument()
  })

  it('falls back to Accounts for an unknown tab value rather than rendering nothing', () => {
    render('/app/money?tab=not-a-tab')
    expect(screen.getByRole('tab', { name: i18n.t('money:money.tabAccounts') })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    expect(isMoneyTab('not-a-tab')).toBe(false)
  })

  it('switches tabs on click', async () => {
    const user = userEvent.setup()
    render()
    await user.click(screen.getByRole('tab', { name: i18n.t('money:money.tabTransactions') }))
    expect(screen.getByTestId('txn-search')).toBeInTheDocument()
  })
})

describe('MoneyPage — account selection lives in the URL', () => {
  it('restores the selected account from a deep link (refresh-safe)', () => {
    render('/app/money?tab=accounts&account=acc-2')
    const row = screen.getByTestId('account-row-acc-2')
    expect(row).toHaveAttribute('aria-current', 'true')
    expect(within(screen.getByTestId('account-preview')).getByText('Euro pot')).toBeInTheDocument()
  })

  it('records a new selection in the URL when a row is chosen', async () => {
    const user = userEvent.setup()
    render('/app/money')
    await user.click(screen.getByTestId('account-row-acc-2'))
    expect(screen.getByTestId('account-row-acc-2')).toHaveAttribute('aria-current', 'true')
  })

  it('drops a stale account selection when leaving the Accounts tab', async () => {
    const user = userEvent.setup()
    render('/app/money?tab=accounts&account=acc-2')
    await user.click(screen.getByRole('tab', { name: i18n.t('money:money.tabTransactions') }))
    await user.click(screen.getByRole('tab', { name: i18n.t('money:money.tabAccounts') }))
    expect(screen.getByTestId('account-preview-empty')).toBeInTheDocument()
  })
})

describe('MoneyPage — partial failure', () => {
  it('keeps Accounts fully usable when the transactions query failed', async () => {
    const user = userEvent.setup()
    holder.transactions = {
    rows: [],
    loadedCount: [].length,
    hasNextPage: false,
    endReached: true,
    pageCount: 1,
    isLoading: false,
    isError: true,
    isNextPageError: false,
    isFetchingNextPage: false,
    fetchNextPage: () => undefined,
  }
    render('/app/money')

    expect(screen.getByText('Everyday')).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: i18n.t('money:money.tabTransactions') }))
    expect(screen.getByText(i18n.t('money:money.sectionErrorTitle'))).toBeInTheDocument()
  })

  it('keeps Transactions fully usable when the accounts query failed', () => {
    holder.accounts = { data: [], isLoading: false, isPending: false, isError: true }
    render('/app/money?tab=transactions')
    expect(screen.getByTestId('txn-search')).toBeInTheDocument()
    expect(screen.getByText('Kaufland')).toBeInTheDocument()
  })

  it('never shows an empty state for a failed accounts query', () => {
    holder.accounts = { data: [], isLoading: false, isPending: false, isError: true }
    render('/app/money')
    expect(screen.queryByText(i18n.t('money:account.emptyTitle'))).not.toBeInTheDocument()
    expect(screen.getByText(i18n.t('money:money.sectionErrorTitle'))).toBeInTheDocument()
  })
})

describe('MoneyPage — secondary destinations', () => {
  it('links to Categories, Statements and the Converter without rebuilding them', () => {
    render()
    const section = screen.getByRole('region', { name: i18n.t('money:money.secondaryTitle') })
    expect(
      within(section)
        .getAllByRole('link')
        .map((a) => a.getAttribute('href')),
    ).toEqual(['/app/money/categories', '/app/money/statements', '/app/money/converter'])
  })
})

describe('MoneyPage — structure', () => {
  it('renders exactly one h1 and a gapless heading outline', () => {
    render()
    const levels = Array.from(document.querySelectorAll('h1, h2, h3, h4')).map((h) =>
      Number(h.tagName[1]),
    )
    expect(levels.filter((l) => l === 1)).toHaveLength(1)
    for (let i = 1; i < levels.length; i++) {
      expect(levels[i]! - levels[i - 1]!).toBeLessThanOrEqual(1)
    }
  })
})
