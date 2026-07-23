import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

// t returns its key so assertions are language-independent.
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}))

const stubMutation = () => ({ mutateAsync: vi.fn(), isPending: false, isError: false })
vi.mock('../useFinance', () => ({
  useCreateAccount: () => stubMutation(),
  useCreateAccountWithDebt: () => stubMutation(),
  useCreateAccountWithSavings: () => stubMutation(),
}))

// Keep the currency list tiny and independent of the i18n runtime.
vi.mock('@/features/onboarding/options', () => ({
  currencyOptions: () => [{ value: 'RON', label: 'RON' }],
}))

import { AccountWizard } from './AccountWizard'

function renderWizard() {
  render(<AccountWizard open onClose={vi.fn()} defaultCurrency="RON" />)
}

describe('AccountWizard adaptivity', () => {
  it('shows the eight account types on the first step', () => {
    renderWizard()
    expect(screen.getByText('finance.wizard.chooseType')).toBeInTheDocument()
    for (const tp of ['cash', 'checking', 'savings', 'card', 'loan', 'investment', 'ewallet', 'other']) {
      expect(screen.getByRole('button', { name: `finance.accountType.${tp}` })).toBeInTheDocument()
    }
  })

  it('labels the balance as "amount owed" for a debt type (positive input, negative internally)', async () => {
    renderWizard()
    await userEvent.click(screen.getByRole('button', { name: 'finance.accountType.card' }))
    await userEvent.click(screen.getByRole('button', { name: 'finance.wizard.next' }))
    expect(screen.getByText('finance.wizard.amountOwed')).toBeInTheDocument()
    expect(screen.queryByText('finance.account.initialBalance')).not.toBeInTheDocument()
  })

  it('labels the balance normally for an asset type', async () => {
    renderWizard()
    await userEvent.click(screen.getByRole('button', { name: 'finance.accountType.cash' }))
    await userEvent.click(screen.getByRole('button', { name: 'finance.wizard.next' }))
    expect(screen.getByText('finance.account.initialBalance')).toBeInTheDocument()
    expect(screen.queryByText('finance.wizard.amountOwed')).not.toBeInTheDocument()
  })

  it('asks asset-or-debt only for the "other" type', async () => {
    renderWizard()
    expect(screen.queryByText('finance.wizard.otherKind')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'finance.accountType.other' }))
    expect(screen.getByText('finance.wizard.otherKind')).toBeInTheDocument()
  })

  it('reveals savings term fields on the terms step', async () => {
    renderWizard()
    await userEvent.click(screen.getByRole('button', { name: 'finance.accountType.savings' }))
    await userEvent.click(screen.getByRole('button', { name: 'finance.wizard.next' }))
    await userEvent.type(screen.getByLabelText('finance.account.name'), 'Emergency')
    await userEvent.click(screen.getByRole('button', { name: 'finance.wizard.next' }))
    expect(screen.getByText('finance.wizard.savingsKind')).toBeInTheDocument()
    expect(screen.getByText('finance.wizard.apy')).toBeInTheDocument()
  })
})
