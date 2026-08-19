import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

/**
 * Premium 1.0 Gate 9b-d-a — the CONTAINER's ledger wiring.
 *
 * `AccountDetailPage` is where the account, the bounded page of transactions
 * and the model meet. These tests assert the three things only the container
 * can get wrong: which account it replays, that a failed ledger read leaves
 * the rest of the page usable, and that the figure it ends on is the figure
 * the database already publishes.
 */

const state = vi.hoisted(() => ({
  account: {
    id: 'a1',
    name: 'Fixture current account',
    type: 'checking',
    currency: 'RON',
    initial_balance: '100.0000',
    institution: null,
    include_in_net_worth: true,
    is_liability: false,
    available_for_spending: true,
    is_archived: false,
    balance: '190.0000',
    overdraft_limit: null,
  } as Record<string, unknown>,
  ledger: {
    rows: [] as Record<string, unknown>[],
    limit: 100,
    loadedCount: 0,
    isTruncated: false,
  },
  ledgerError: false,
  ledgerLoading: false,
}))

vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>()
  return { ...actual, useParams: () => ({ accountId: 'a1' }), useNavigate: () => vi.fn() }
})

const inertMutation = { mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false, isError: false, reset: vi.fn() }

vi.mock('@/features/finance/useFinance', () => ({
  useAccounts: () => ({ data: [state.account], isLoading: false, isPending: false }),
  useArchiveAccount: () => ({ mutate: vi.fn(), isPending: false }),
  useSavings: () => ({ data: [] }),
  useCategories: () => ({ data: [{ id: 'cat-1', key: null, name: 'Groceries' }] }),
  // AccountEditModal is rendered (closed) by this page and calls these
  // unconditionally; each has its own dedicated suite.
  useUpdateAccount: () => inertMutation,
  useUpdateAccountWithDebt: () => inertMutation,
  useUpdateAccountWithSavings: () => inertMutation,
  useHousehold: () => ({ data: 'hh-1' }),
}))

vi.mock('@/features/planning/usePlanning', () => ({ useDebts: () => ({ data: [] }) }))

vi.mock('./useLedger', () => ({
  useAccountLedger: () => ({
    data: state.ledger,
    isLoading: state.ledgerLoading,
    isPending: state.ledgerLoading,
    isError: state.ledgerError,
  }),
}))

const { AccountDetailPage } = await import('./AccountDetailPage')
const { balanceMatchesCanonical, buildLedgerView } = await import('./ledgerModel')

function txn(over: Record<string, unknown> = {}) {
  return {
    id: 'tx-1',
    type: 'expense',
    status: 'cleared',
    source: 'manual',
    account_id: 'a1',
    category_id: 'cat-1',
    amount: '10.0000',
    currency: 'RON',
    to_account_id: null,
    to_amount: null,
    to_currency: null,
    merchant: null,
    description: 'Fixture row',
    occurred_at: '2026-03-01',
    created_at: '2026-03-01T00:00:00.000Z',
    base_amount: null,
    is_archived: false,
    ...over,
  }
}

function renderPage() {
  return render(
    <MemoryRouter>
      <AccountDetailPage />
    </MemoryRouter>,
  )
}

const section = () => document.querySelector('[data-ledger-section]') as HTMLElement

describe('AccountDetailPage — the ledger section', () => {
  it('renders on the account page, under its own heading', () => {
    state.ledger = { rows: [], limit: 100, loadedCount: 0, isTruncated: false }
    state.ledgerError = false
    state.ledgerLoading = false
    renderPage()
    expect(section()).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Account history' })).toBeInTheDocument()
    // Still exactly one h1 — the account name.
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  })

  it('replays THIS account, and lands on the balance the database publishes', () => {
    state.ledger = {
      rows: [
        txn({ id: 'b', type: 'income', amount: '100.0000', occurred_at: '2026-03-02' }),
        txn({ id: 'a', type: 'expense', amount: '10.0000', occurred_at: '2026-03-01' }),
      ],
      limit: 100,
      loadedCount: 2,
      isTruncated: false,
    }
    state.ledgerError = false
    renderPage()

    // 100 opening − 10 + 100 = 190, which is `account.balance` above.
    const balances = [...document.querySelectorAll('[data-ledger-running]')].map((el) =>
      el.getAttribute('data-ledger-running'),
    )
    expect(balances).toContain('190.0000')

    // And the same claim, checked the way the capture report checks it.
    const view = buildLedgerView({
      list: state.ledger as never,
      accountId: 'a1',
      initialBalance: '100.0000',
    })
    expect(balanceMatchesCanonical(view, state.account.balance as string)).toBe(true)
  })

  it('a failed ledger read leaves the account details usable — a PARTIAL failure', () => {
    state.ledger = { rows: [], limit: 100, loadedCount: 0, isTruncated: false }
    state.ledgerError = true
    renderPage()

    // The ledger says it failed…
    expect(screen.getByRole('alert')).toHaveTextContent('The account history could not be loaded.')
    // …and everything above it still works: the name, the balance, the actions.
    expect(screen.getByRole('heading', { level: 1, name: 'Fixture current account' })).toBeInTheDocument()
    expect(screen.getByText(/190([.,]00)?\s*RON|RON\s*190/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /edit/i })).toBeInTheDocument()
  })

  it('shows the loading state without claiming the history is empty', () => {
    state.ledgerError = false
    state.ledgerLoading = true
    renderPage()
    expect(section().getAttribute('data-ledger-state')).toBe('loading')
    expect(document.querySelector('[data-ledger-rows]')).toBeNull()
    state.ledgerLoading = false
  })

  it('resolves the counterparty account name from the accounts it already has', () => {
    state.ledger = {
      rows: [
        txn({
          id: 'tx-transfer',
          type: 'transfer',
          category_id: null,
          account_id: 'a1',
          to_account_id: 'a2',
          amount: '25.0000',
          to_amount: '25.0000',
          to_currency: 'RON',
        }),
      ],
      limit: 100,
      loadedCount: 1,
      isTruncated: false,
    }
    state.ledgerError = false
    renderPage()
    // 'a2' is not in the accounts list, so the page must NOT invent a name.
    expect(screen.getByText('Transfer out')).toBeInTheDocument()
  })
})
