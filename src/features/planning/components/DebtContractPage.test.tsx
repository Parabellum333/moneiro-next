import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

/**
 * Premium 1.0 Gate 6 — behavioral coverage for the BackLink/PageHeader
 * migration (this page had no prior test file). Focused on the migrated
 * controls' contract, not full page business logic.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}))

vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>()
  return { ...actual, useParams: () => ({ accountId: 'a1' }) }
})

const finance = vi.hoisted(() => ({
  accountsData: [] as Record<string, unknown>[],
}))
vi.mock('@/features/finance/useFinance', () => ({
  useAccounts: () => ({ data: finance.accountsData, isLoading: false, isPending: false }),
  useHouseholdRole: () => ({ data: 'owner' }),
}))
vi.mock('../usePlanning', () => ({
  useDebts: () => ({ data: [] }),
  // DebtPaymentHistory (rendered inside a Section below the header) and
  // ContractModal (rendered inert/closed) both call these unconditionally
  // — each has its own dedicated behavioral suite.
  useArchiveDebtPayment: () => ({ mutate: vi.fn(), isPending: false }),
  useRestoreDebtPayment: () => ({ mutate: vi.fn(), isPending: false }),
  useSaveDebtContract: () => ({ mutate: vi.fn(), isPending: false }),
}))
vi.mock('../usePlanningHistory', () => ({
  useDebtRatePeriodsPage: () => ({
    rows: [], endReached: true, isLoading: false, isError: false,
    isNextPageError: false, hasNextPage: false, isFetchingNextPage: false,
    fetchNextPage: vi.fn(), retry: vi.fn(),
  }),
}))

// Gate 10-b — the payment history is its own bounded query now, in its own
// module. This suite is about the archive controls, not about paging, so the
// module is stubbed at its boundary rather than through TanStack.
vi.mock('../useDebtPayments', () => ({
  useDebtPaymentsPage: () => ({
    rows: [],
    loadedCount: 0,
    hasNextPage: false,
    endReached: true,
    pageCount: 1,
    isLoading: false,
    isError: false,
    isNextPageError: false,
    isFetchingNextPage: false,
    fetchNextPage: vi.fn(),
    retry: vi.fn(),
  }),
  useDebtPaymentTotals: () => ({
    data: {
      principalPaid: '0.0000',
      interestPaid: '0.0000',
      feePaid: '0.0000',
      totalPaid: '0.0000',
      sourceCurrency: null,
      sourceCurrencyCount: 0,
      principalPaidDebt: '0.0000',
      debtCurrency: null,
      scheduledFulfilledCount: 0,
      paymentCount: 0,
      archivedCount: 0,
    },
    isLoading: false,
    isError: false,
  }),
}))

import { DebtContractPage } from './DebtContractPage'

/**
 * Gate 12-b — these containers now read the display mode. Advanced is the
 * product exactly as it shipped before this gate, so mocking it here keeps
 * every assertion in this file measuring what it always measured. The mode's
 * own behaviour is covered in `src/features/displayMode/`.
 */
vi.mock('@/features/displayMode/useDisplayMode', () => ({
  useDisplayMode: () => ({
    mode: 'advanced' as const,
    isSimple: false,
    isAdvanced: true,
    setMode: vi.fn(),
    isVisible: () => true,
    isPending: false,
    error: null,
  }),
}))


function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/app/plans/debt/a1']}>
      <DebtContractPage />
    </MemoryRouter>,
  )
}

describe('DebtContractPage — BackLink (not-found branch)', () => {
  it('renders a real link back to the debts tab with the correct destination and accessible name', () => {
    finance.accountsData = []
    renderPage()
    const link = screen.getByRole('link', { name: 'debts:contract.backToDebts' })
    expect(link.tagName).toBe('A')
    expect(link).toHaveAttribute('href', '/app/plans?tab=debts')
  })

  it('is keyboard-focusable', () => {
    finance.accountsData = []
    renderPage()
    const link = screen.getByRole('link', { name: 'debts:contract.backToDebts' })
    link.focus()
    expect(link).toHaveFocus()
  })
})

describe('DebtContractPage — PageHeader (found branch)', () => {
  const account = {
    id: 'a1', name: 'Car loan', type: 'loan', currency: 'RON',
    initial_balance: '0', institution: 'Test Bank', include_in_net_worth: true,
    is_liability: true, available_for_spending: false, is_archived: false,
    balance: '-5000.00', overdraft_limit: null,
  }

  it('renders exactly one h1 with the account name, plus the BackLink, no duplicate heading', () => {
    finance.accountsData = [account]
    renderPage()
    const headings = screen.getAllByRole('heading', { level: 1 })
    expect(headings).toHaveLength(1)
    expect(headings[0]).toHaveTextContent('Car loan')
    screen.getByRole('link', { name: 'debts:contract.backToDebts' })
  })

  it('renders the contract action as a real button with an accessible name', () => {
    finance.accountsData = [account]
    renderPage()
    const action = screen.getByRole('button', { name: 'debts:contract.addContract' })
    expect(action.tagName).toBe('BUTTON')
  })
})
