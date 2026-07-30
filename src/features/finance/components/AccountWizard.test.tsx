import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'

// t returns its key so assertions are language-independent.
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}))

const gate = vi.hoisted(() => ({
  checkActiveCount: vi.fn(() => true),
  handleError: vi.fn(() => false),
  dialogProps: null as Record<string, unknown> | null,
}))
vi.mock('@/features/billing/usePlanLimitGate', () => ({
  usePlanLimitGate: () => gate,
}))
vi.mock('@/features/billing/components/PlanLimitDialog', () => ({
  PlanLimitDialog: (props: { feature: string }) => <div data-testid="plan-limit-dialog">{props.feature}</div>,
}))

const stubMutation = () => ({ mutateAsync: vi.fn(), isPending: false, isError: false })
const financeMocks = vi.hoisted(() => ({
  accountsData: { data: [] as { id: string; is_archived: boolean }[] },
  useCreateAccount: vi.fn(),
  useCreateAccountWithDebt: vi.fn(),
  useCreateAccountWithSavings: vi.fn(),
}))
vi.mock('../useFinance', () => ({
  useCreateAccount: financeMocks.useCreateAccount,
  useCreateAccountWithDebt: financeMocks.useCreateAccountWithDebt,
  useCreateAccountWithSavings: financeMocks.useCreateAccountWithSavings,
  useAccounts: () => financeMocks.accountsData,
}))

// Keep the currency list tiny and independent of the i18n runtime.
vi.mock('@/features/onboarding/options', () => ({
  currencyOptions: () => [{ value: 'RON', label: 'RON' }],
}))

import { AccountWizard } from './AccountWizard'

beforeEach(() => {
  gate.checkActiveCount.mockReset().mockReturnValue(true)
  gate.handleError.mockReset().mockReturnValue(false)
  gate.dialogProps = null
  financeMocks.accountsData.data = []
  financeMocks.useCreateAccount.mockReset().mockReturnValue(stubMutation())
  financeMocks.useCreateAccountWithDebt.mockReset().mockReturnValue(stubMutation())
  financeMocks.useCreateAccountWithSavings.mockReset().mockReturnValue(stubMutation())
})

function renderWizard() {
  render(
    <MemoryRouter>
      <AccountWizard open onClose={vi.fn()} defaultCurrency="RON" />
    </MemoryRouter>,
  )
}

describe('AccountWizard adaptivity', () => {
  it('shows the eight account types on the first step', () => {
    renderWizard()
    expect(screen.getByText('money:wizard.chooseType')).toBeInTheDocument()
    for (const tp of ['cash', 'checking', 'savings', 'card', 'loan', 'investment', 'ewallet', 'other']) {
      expect(screen.getByRole('button', { name: `money:accountType.${tp}` })).toBeInTheDocument()
    }
  })

  it('labels the balance as "amount owed" for a debt type (positive input, negative internally)', async () => {
    renderWizard()
    await userEvent.click(screen.getByRole('button', { name: 'money:accountType.card' }))
    await userEvent.click(screen.getByRole('button', { name: 'money:wizard.next' }))
    expect(screen.getByText('money:wizard.amountOwed')).toBeInTheDocument()
    expect(screen.queryByText('money:account.initialBalance')).not.toBeInTheDocument()
  })

  it('labels the balance normally for an asset type', async () => {
    renderWizard()
    await userEvent.click(screen.getByRole('button', { name: 'money:accountType.cash' }))
    await userEvent.click(screen.getByRole('button', { name: 'money:wizard.next' }))
    expect(screen.getByText('money:account.initialBalance')).toBeInTheDocument()
    expect(screen.queryByText('money:wizard.amountOwed')).not.toBeInTheDocument()
  })

  it('asks asset-or-debt only for the "other" type', async () => {
    renderWizard()
    expect(screen.queryByText('money:wizard.otherKind')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'money:accountType.other' }))
    expect(screen.getByText('money:wizard.otherKind')).toBeInTheDocument()
  })

  it('reveals savings term fields on the terms step', async () => {
    renderWizard()
    await userEvent.click(screen.getByRole('button', { name: 'money:accountType.savings' }))
    await userEvent.click(screen.getByRole('button', { name: 'money:wizard.next' }))
    await userEvent.type(screen.getByLabelText('money:account.name'), 'Emergency')
    await userEvent.click(screen.getByRole('button', { name: 'money:wizard.next' }))
    expect(screen.getByText('money:wizard.savingsKind')).toBeInTheDocument()
    expect(screen.getByText('money:wizard.apy')).toBeInTheDocument()
  })
})

async function walkToReview(user: ReturnType<typeof userEvent.setup>, name = 'Wallet') {
  await user.click(screen.getByRole('button', { name: 'money:accountType.cash' }))
  await user.click(screen.getByRole('button', { name: 'money:wizard.next' })) // type → situation
  await user.type(screen.getByLabelText('money:account.name'), name)
  await user.click(screen.getByRole('button', { name: 'money:wizard.next' })) // situation → terms
  await user.click(screen.getByRole('button', { name: 'money:wizard.next' })) // terms → review
}

describe('AccountWizard — entitlement limit gate (6A.3b)', () => {
  it('client pre-check: an obviously-impossible create is blocked before the mutation ever runs', async () => {
    const mutateAsync = vi.fn()
    financeMocks.useCreateAccount.mockReturnValue({ mutateAsync, isPending: false, isError: false })
    gate.checkActiveCount.mockReturnValue(false)
    const user = userEvent.setup()
    renderWizard()
    await walkToReview(user)
    await user.click(screen.getByRole('button', { name: 'common:save' }))

    expect(gate.checkActiveCount).toHaveBeenCalledWith('accounts', 0)
    expect(mutateAsync).not.toHaveBeenCalled()
  })

  it('counts only non-archived accounts toward the pre-check', async () => {
    financeMocks.accountsData.data = [
      { id: 'a1', is_archived: false },
      { id: 'a2', is_archived: true },
      { id: 'a3', is_archived: false },
    ]
    const user = userEvent.setup()
    renderWizard()
    await walkToReview(user)
    await user.click(screen.getByRole('button', { name: 'common:save' }))

    expect(gate.checkActiveCount).toHaveBeenCalledWith('accounts', 2)
  })

  it('server-side rejection opens the dialog even though the client pre-check allowed the action (stale cache / another tab)', async () => {
    const rejection = { code: 'MN001', message: 'entitlement_limit_exceeded' }
    const mutateAsync = vi.fn().mockRejectedValue(rejection)
    gate.handleError.mockReturnValue(true)
    financeMocks.useCreateAccount.mockReturnValue({ mutateAsync, isPending: false, isError: false })

    const user = userEvent.setup()
    renderWizard()
    await walkToReview(user)
    await user.click(screen.getByRole('button', { name: 'common:save' }))

    expect(mutateAsync).toHaveBeenCalled()
    await waitFor(() => expect(gate.handleError).toHaveBeenCalledWith(rejection))
  })

  it('an unrelated mutation error keeps using the existing generic error handling (never confused for the entitlement limit)', async () => {
    const mutateAsync = vi.fn().mockRejectedValue(new Error('network down'))
    gate.handleError.mockReturnValue(false)
    financeMocks.useCreateAccount.mockReturnValue({ mutateAsync, isPending: false, isError: true })

    const user = userEvent.setup()
    renderWizard()
    await walkToReview(user)
    await user.click(screen.getByRole('button', { name: 'common:save' }))

    await waitFor(() => expect(gate.handleError).toHaveBeenCalled())
    expect(screen.queryByTestId('plan-limit-dialog')).not.toBeInTheDocument()
    expect(screen.getByText('common:saveError')).toBeInTheDocument()
  })
})
