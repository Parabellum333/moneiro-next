import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithProviders } from '@/test/render'

// t returns its key so assertions are language-independent.
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}))

type WriteFn = (payload: unknown) => Promise<void>

const createTransfer = {
  mutateAsync: vi.fn<WriteFn>(async () => {}),
  isPending: false,
  isError: false,
}
const updateTransfer = {
  mutateAsync: vi.fn<WriteFn>(async () => {}),
  isPending: false,
  isError: false,
}

vi.mock('../useFinance', () => ({
  useCreateTransfer: () => createTransfer,
  useUpdateTransfer: () => updateTransfer,
}))
vi.mock('@/features/fx/components/FxRateSelector', () => ({
  FxRateSelector: () => <div data-testid="fx-selector" />,
}))

import type { AccountView, TransactionView } from '../model'
import { TransferFormModal } from './TransferFormModal'

const anAccount: AccountView = {
  id: 'a1',
  name: 'Cont curent',
  type: 'checking',
  currency: 'RON',
  initial_balance: '0.0000',
  institution: null,
  include_in_net_worth: true,
  is_liability: false,
  available_for_spending: true,
  is_archived: false,
  balance: '1000.0000',
  overdraft_limit: null,
}

const accounts: AccountView[] = [
  { ...anAccount, id: 'a1', name: 'Cont curent', currency: 'RON' },
  { ...anAccount, id: 'a2', name: 'Economii', currency: 'RON', type: 'savings' },
]

const transfer: TransactionView = {
  id: 't-tr-1',
  type: 'transfer',
  status: 'cleared',
  source: 'manual',
  account_id: 'a1',
  category_id: null,
  amount: '200.0000',
  currency: 'RON',
  to_account_id: 'a2',
  to_amount: '200.0000',
  to_currency: 'RON',
  merchant: null,
  description: 'Spre economii',
  occurred_at: '2026-05-08',
  base_amount: '200.0000',
  is_archived: false,
}

function renderModal(txn: TransactionView | null = null) {
  const onClose = vi.fn()
  renderWithProviders(
    <TransferFormModal open onClose={onClose} accounts={accounts} txn={txn} />,
  )
  return { onClose }
}

const fromAmountField = () => screen.getByLabelText('money:transfer.amount')
const dateField = () => screen.getByLabelText('money:txn.date')
const saveButton = () => screen.getByRole('button', { name: 'common:save' })

beforeEach(() => {
  createTransfer.mutateAsync = vi.fn<WriteFn>(async () => {})
  createTransfer.isPending = false
  createTransfer.isError = false
  updateTransfer.mutateAsync = vi.fn<WriteFn>(async () => {})
  updateTransfer.isPending = false
  updateTransfer.isError = false
})

describe('TransferFormModal — feedback after editing (F-05)', () => {
  it('shows the saved feedback after a successful edit, exactly once', async () => {
    const { onClose } = renderModal(transfer)

    fireEvent.change(dateField(), { target: { value: '2026-05-09' } })
    await userEvent.click(saveButton())

    await waitFor(() => expect(updateTransfer.mutateAsync).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(await screen.findAllByText('money:txn.saved')).toHaveLength(1)
  })

  it('shows no feedback when the update fails, and the modal stays open', async () => {
    updateTransfer.mutateAsync = vi
      .fn<WriteFn>()
      .mockRejectedValue({ message: 'a reconciled transaction cannot change type, date or archived state' })
    const { onClose } = renderModal(transfer)

    await userEvent.click(saveButton())

    expect(await screen.findByText('money:txn.lockedReconciled')).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.queryByText('money:txn.saved')).not.toBeInTheDocument()
  })

  it('shows no feedback for a fresh create (only an edit is "updated")', async () => {
    renderModal(null)

    await userEvent.type(fromAmountField(), '50')
    fireEvent.change(dateField(), { target: { value: '2026-05-09' } })
    await userEvent.click(saveButton())

    await waitFor(() => expect(createTransfer.mutateAsync).toHaveBeenCalledTimes(1))
    expect(screen.queryByText('money:txn.saved')).not.toBeInTheDocument()
  })
})
