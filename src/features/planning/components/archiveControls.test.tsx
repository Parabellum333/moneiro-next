import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithProviders } from '@/test/render'
import type { AccountView, SavingsDetailView } from '@/features/finance/model'
import type { DebtDetailView } from '../model'

// Shared mutable state for the mocked hooks. `vi.hoisted` guarantees it exists
// before the (hoisted) `vi.mock` factories run.
const h = vi.hoisted(() => ({
  accounts: [] as unknown[],
  debts: [] as unknown[],
  savings: [] as unknown[],
  interestTotals: [] as unknown[],
  archiveDebtMutate: vi.fn(),
  archiveSavingsMutate: vi.fn(),
  debtPending: false,
  savingsPending: false,
}))

// t returns its key so assertions are language-independent.
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}))

vi.mock('../usePlanning', () => ({
  useDebts: () => ({ data: h.debts, isLoading: false }),
  useArchiveDebt: () => ({ mutate: h.archiveDebtMutate, isPending: h.debtPending }),
  useArchiveDebtPayment: () => ({ mutate: vi.fn(), isPending: false }),
  useRestoreDebtPayment: () => ({ mutate: vi.fn(), isPending: false }),
  useArchiveSavingsInterest: () => ({ mutate: vi.fn(), isPending: false }),
  useRestoreSavingsInterest: () => ({ mutate: vi.fn(), isPending: false }),
}))
vi.mock('../usePlanningHistory', () => ({
  useSavingsInterestTotals: () => ({ data: h.interestTotals, isLoading: false, isError: false }),
  useSavingsInterestEventsPage: () => ({
    rows: [], isLoading: false, isError: false, isNextPageError: false,
    hasNextPage: false, isFetchingNextPage: false, fetchNextPage: vi.fn(), retry: vi.fn(),
  }),
  useSavingsRatePeriodsPage: () => ({ rows: [] }),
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

vi.mock('@/features/finance/useFinance', () => ({
  useAccounts: () => ({ data: h.accounts, isLoading: false }),
  useSavings: () => ({ data: h.savings, isLoading: false }),
  useHouseholdRole: () => ({ data: 'owner' }),
  useArchiveSavings: () => ({ mutate: h.archiveSavingsMutate, isPending: h.savingsPending }),
}))

// Child modals are not under test; they pull their own data layers.
vi.mock('./DebtFormModal', () => ({ DebtFormModal: () => null }))
vi.mock('./DebtPaymentModal', () => ({ DebtPaymentModal: () => null }))
vi.mock('./CardChargeModal', () => ({ CardChargeModal: () => null }))
vi.mock('./RecordInterestModal', () => ({ RecordInterestModal: () => null }))
vi.mock('./SavingsRateChangeModal', () => ({ SavingsRateChangeModal: () => null }))
vi.mock('./SavingsSimulatorModal', () => ({ SavingsSimulatorModal: () => null }))
vi.mock('@/features/finance/components/TransferFormModal', () => ({
  TransferFormModal: () => null,
}))

import { DebtsTab } from './DebtsTab'
import { SavingsTab } from './SavingsTab'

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


// --- Fixtures ---------------------------------------------------------------

const loanAccount = {
  id: 'acc-loan',
  name: 'Car loan',
  type: 'loan',
  currency: 'RON',
  is_liability: true,
  is_archived: false,
  balance: '-12000.0000',
} as AccountView

/** A liability account with no row in debt_details — nothing to archive. */
const bareCardAccount = {
  id: 'acc-card',
  name: 'Store card',
  type: 'card',
  currency: 'RON',
  is_liability: true,
  is_archived: false,
  balance: '-500.0000',
} as AccountView

const debtRow = {
  id: 'debt-detail-1',
  household_id: 'hh-1',
  account_id: 'acc-loan',
  apr: '9.5000',
  min_payment: null,
  strategy: 'avalanche',
  contract_status: 'complete',
  is_archived: false,
} as DebtDetailView

const savingsAccount = {
  id: 'acc-savings',
  name: 'Rainy day',
  type: 'savings',
  currency: 'RON',
  is_liability: false,
  is_archived: false,
  balance: '5000.0000',
} as AccountView

/** A savings account with no row in savings_details — no product to archive. */
const bareSavingsAccount = {
  id: 'acc-savings-bare',
  name: 'Loose change',
  type: 'savings',
  currency: 'RON',
  is_liability: false,
  is_archived: false,
  balance: '100.0000',
} as AccountView

const savingsDetail = {
  id: 'savings-detail-1',
  household_id: 'hh-1',
  account_id: 'acc-savings',
  apy: '4.2500',
  rate_kind: 'APY',
  rate_type: 'fixed',
  interest_method: 'compound',
  compounding: 'monthly',
  term_months: null,
  maturity_date: null,
  auto_renewal: false,
  contract_status: 'complete',
  is_archived: false,
} as SavingsDetailView

const dialog = () => screen.getByRole('dialog')
const confirmIn = (name: string) => within(dialog()).getByRole('button', { name })

beforeEach(() => {
  h.accounts = []
  h.debts = []
  h.savings = []
  h.interestTotals = []
  h.debtPending = false
  h.savingsPending = false
  h.archiveDebtMutate.mockReset()
  h.archiveSavingsMutate.mockReset()
})

describe('DebtsTab — archiving a debt setup (F-05)', () => {
  it('offers the archive control only for a liability that has a debt row', () => {
    h.accounts = [loanAccount, bareCardAccount]
    h.debts = [debtRow]
    renderWithProviders(<DebtsTab />)

    // Both liability accounts are listed…
    expect(screen.getByText('Car loan')).toBeInTheDocument()
    expect(screen.getByText('Store card')).toBeInTheDocument()
    // …but only the configured one can be archived, and the control is keyed
    // by the debt_details id, not the account id.
    expect(screen.getByTestId('debt-archive-debt-detail-1')).toBeInTheDocument()
    expect(screen.queryByTestId('debt-archive-acc-loan')).not.toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'debts:debt.archive' })).toHaveLength(1)
  })

  it('asks for confirmation and archives nothing when the user cancels', async () => {
    h.accounts = [loanAccount]
    h.debts = [debtRow]
    renderWithProviders(<DebtsTab />)

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await userEvent.click(screen.getByTestId('debt-archive-debt-detail-1'))

    expect(within(dialog()).getByText('debts:debt.archiveTitle')).toBeInTheDocument()
    expect(within(dialog()).getByText('debts:debt.archiveConfirm')).toBeInTheDocument()

    await userEvent.click(within(dialog()).getByRole('button', { name: 'common:cancel' }))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(h.archiveDebtMutate).not.toHaveBeenCalled()
  })

  it('archives the debt_details id — never the account id — on confirm', async () => {
    h.accounts = [loanAccount]
    h.debts = [debtRow]
    renderWithProviders(<DebtsTab />)

    await userEvent.click(screen.getByTestId('debt-archive-debt-detail-1'))
    await userEvent.click(confirmIn('debts:debt.archive'))

    expect(h.archiveDebtMutate).toHaveBeenCalledTimes(1)
    // archiveDebt() updates debt_details, so the argument must be that row's id.
    expect(h.archiveDebtMutate.mock.calls[0]![0]).toBe('debt-detail-1')
    expect(h.archiveDebtMutate.mock.calls[0]![0]).not.toBe('acc-loan')
  })

  it('disables the confirm button while the archive mutation is pending', async () => {
    h.accounts = [loanAccount]
    h.debts = [debtRow]
    h.debtPending = true
    renderWithProviders(<DebtsTab />)

    await userEvent.click(screen.getByTestId('debt-archive-debt-detail-1'))

    const confirm = confirmIn('debts:debt.archive')
    expect(confirm).toBeDisabled()
    expect(confirm).toHaveAttribute('aria-busy', 'true')
    // Cancel is locked too, so the dialog cannot be dismissed mid-flight.
    expect(within(dialog()).getByRole('button', { name: 'common:cancel' })).toBeDisabled()
    expect(h.archiveDebtMutate).not.toHaveBeenCalled()
  })
})

describe('SavingsTab — archiving a savings product (F-05)', () => {
  it('renders real interest from the whole-history server summary', () => {
    h.accounts = [savingsAccount]
    h.savings = [savingsDetail]
    h.interestTotals = [{
      savings_account_id: 'acc-savings', currency: 'RON', gross_amount: '90.0000',
      withholding_amount: '10.0000', fee_amount: '2.2222', net_amount: '77.7778', event_count: 250,
    }]

    renderWithProviders(<SavingsTab />)

    expect(screen.getByText(/77[.,]78/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'savings:savings.interestHistory' })).toBeInTheDocument()
  })

  it('offers the archive control only for an account that has a savings product', () => {
    h.accounts = [savingsAccount, bareSavingsAccount]
    h.savings = [savingsDetail]
    renderWithProviders(<SavingsTab />)

    expect(screen.getByText('Rainy day')).toBeInTheDocument()
    expect(screen.getByText('Loose change')).toBeInTheDocument()
    expect(screen.getByTestId('savings-archive-savings-detail-1')).toBeInTheDocument()
    expect(
      screen.getAllByRole('button', { name: 'savings:savings.archiveProduct' }),
    ).toHaveLength(1)
  })

  it('archives the savings_details id on confirm, and nothing on cancel', async () => {
    h.accounts = [savingsAccount]
    h.savings = [savingsDetail]
    renderWithProviders(<SavingsTab />)

    await userEvent.click(screen.getByTestId('savings-archive-savings-detail-1'))
    expect(within(dialog()).getByText('savings:savings.archiveProductTitle')).toBeInTheDocument()
    await userEvent.click(within(dialog()).getByRole('button', { name: 'common:cancel' }))
    expect(h.archiveSavingsMutate).not.toHaveBeenCalled()

    await userEvent.click(screen.getByTestId('savings-archive-savings-detail-1'))
    await userEvent.click(confirmIn('savings:savings.archiveProduct'))

    expect(h.archiveSavingsMutate).toHaveBeenCalledTimes(1)
    expect(h.archiveSavingsMutate.mock.calls[0]![0]).toBe('savings-detail-1')
    expect(h.archiveSavingsMutate.mock.calls[0]![0]).not.toBe('acc-savings')
  })

  it('disables the confirm button while the archive mutation is pending', async () => {
    h.accounts = [savingsAccount]
    h.savings = [savingsDetail]
    h.savingsPending = true
    renderWithProviders(<SavingsTab />)

    await userEvent.click(screen.getByTestId('savings-archive-savings-detail-1'))

    const confirm = confirmIn('savings:savings.archiveProduct')
    expect(confirm).toBeDisabled()
    expect(confirm).toHaveAttribute('aria-busy', 'true')
    expect(within(dialog()).getByRole('button', { name: 'common:cancel' })).toBeDisabled()
    expect(h.archiveSavingsMutate).not.toHaveBeenCalled()
  })
})
