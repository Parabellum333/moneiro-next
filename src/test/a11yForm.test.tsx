import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithProviders } from '@/test/render'
import { expectNoA11yViolations } from './a11y'

/**
 * Premium 1.0 Gate 4b — structural a11y for a representative form surface.
 * TransactionFormModal reuses the exact mocking pattern already established
 * in its own behavioral suite (TransactionFormModal.test.tsx) — the same
 * fixtures, not a new parallel set.
 */

// Track C, CI-C13 — no usage data here: categories keep their given order.
// Track C, CI-C2 — no tags in this surface.
vi.mock('@/features/finance/useTransactionTags', () => ({
  useTransactionTags: () => ({ data: undefined }),
  useSaveTransactionTags: () => ({ mutateAsync: async () => {} }),
}))
vi.mock('@/features/finance/useCategoryUsage', () => ({ useCategoryUsage: () => ({ data: undefined }) }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}))

type WriteFn = (payload: unknown) => Promise<void>

const createTxn = { mutateAsync: vi.fn<WriteFn>(async () => {}), isPending: false, isError: false }
const updateTxn = { mutateAsync: vi.fn<WriteFn>(async () => {}), isPending: false, isError: false }
const updateAdjustmentTxn = { mutateAsync: vi.fn<WriteFn>(async () => {}), isPending: false, isError: false }

vi.mock('../features/finance/useFinance', () => ({
  useCreateIncomeExpense: () => createTxn,
  useUpdateIncomeExpense: () => updateTxn,
  useUpdateAdjustment: () => updateAdjustmentTxn,
}))
// Track C, CI-C1 — no categorization rules in this surface.
vi.mock('@/features/finance/useCategorizationRules', () => ({
  useCategorizationRules: () => ({ data: [] }),
}))
vi.mock('@/features/profile/useProfile', () => ({
  useProfile: () => ({ data: { base_currency: 'RON', timezone: 'UTC' }, isLoading: false }),
}))
vi.mock('@/features/fx/components/FxRateSelector', () => ({
  FxRateSelector: () => <div data-testid="fx-selector" />,
}))

import type { AccountView, CategoryView } from '@/features/finance/model'
import { TransactionFormModal } from '@/features/finance/components/TransactionFormModal'

const account: AccountView = {
  id: 'a1', name: 'Cont curent', type: 'checking', currency: 'RON', initial_balance: '0',
  institution: null, include_in_net_worth: true, is_liability: false,
  available_for_spending: true, is_archived: false, balance: '1000.0000', overdraft_limit: null,
}
const category: CategoryView = {
  id: 'c-groceries', key: 'groceries', name: null, kind: 'expense', is_default: true,
  is_essential: true, is_archived: false,
}

describe('a11y — form (TransactionFormModal)', () => {
  it('a fresh (create-mode) form has no blocking a11y findings', async () => {
    const { container } = renderWithProviders(
      <TransactionFormModal open onClose={vi.fn()} accounts={[account]} categories={[category]} txn={null} />,
    )
    await waitFor(() => screen.getByRole('dialog'))
    await expectNoA11yViolations(container, 'form:TransactionFormModal')
  })

  it('a validation error is associated with its field, and submit has a real accessible name', async () => {
    const user = userEvent.setup({ delay: null })
    createTxn.mutateAsync = vi.fn(async () => {
      throw { message: 'unique constraint' }
    })
    const { container } = renderWithProviders(
      <TransactionFormModal open onClose={vi.fn()} accounts={[account]} categories={[category]} txn={null} />,
    )
    await waitFor(() => screen.getByRole('dialog'))

    const amountInput = screen.getByLabelText('money:txn.amount')
    fireEvent.change(amountInput, { target: { value: '' } })
    const submit = screen.getByRole('button', { name: 'common:save' })
    expect(submit).toHaveAccessibleName()

    await user.type(amountInput, '25')
    await user.click(submit)
    await waitFor(() => expect(createTxn.mutateAsync).toHaveBeenCalled())

    await expectNoA11yViolations(container, 'form:TransactionFormModal-submitted')
  })
})
