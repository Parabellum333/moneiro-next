import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithProviders } from '@/test/render'

// t returns its key so assertions are language-independent.
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}))

const mockUseProfile = vi.fn<() => { data: { base_currency: string; timezone: string } | undefined; isLoading: boolean }>(() => ({ data: { base_currency: 'RON', timezone: 'UTC' }, isLoading: false }))
vi.mock('@/features/profile/useProfile', () => ({
  useProfile: () => mockUseProfile(),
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
  FxRateSelector: (props: { lockReference?: boolean }) => (
    <div data-testid="fx-selector" data-locked={String(props.lockReference ?? 'unset')} />
  ),
}))

const modeState = vi.hoisted(() => ({ mode: 'advanced' as 'simple' | 'advanced' }))
vi.mock('@/features/displayMode/useDisplayMode', () => ({
  // The modal only ever queries `fx.rateSourceChoice`; Advanced preserves the
  // choice, Simple locks the reference path.
  useDisplayMode: () => ({
    mode: modeState.mode,
    isSimple: modeState.mode === 'simple',
    isVisible: () => modeState.mode === 'advanced',
  }),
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
  modeState.mode = 'advanced'
  createTransfer.mutateAsync = vi.fn<WriteFn>(async () => {})
  createTransfer.isPending = false
  createTransfer.isError = false
  updateTransfer.mutateAsync = vi.fn<WriteFn>(async () => {})
  updateTransfer.isPending = false
  updateTransfer.isError = false
  mockUseProfile.mockReset().mockReturnValue({ data: { base_currency: 'RON', timezone: 'UTC' }, isLoading: false })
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

describe('TransferFormModal — Premium 1.0 Gate 1d (create-mode date defaults from profile timezone)', () => {
  it('defaults occurredAt to the household reporting day from profiles.timezone, not a fixed/browser value', () => {
    mockUseProfile.mockReturnValue({ data: { base_currency: 'RON', timezone: 'Pacific/Kiritimati' }, isLoading: false })
    renderModal(null)
    expect((dateField() as HTMLInputElement).value).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('the default date remains fully editable', () => {
    renderModal(null)
    fireEvent.change(dateField(), { target: { value: '2020-03-15' } })
    expect(dateField()).toHaveValue('2020-03-15')
  })

  it('self-corrects the untouched default once the profile finishes loading, without resetting any other field the user already typed', async () => {
    mockUseProfile.mockReturnValue({ data: undefined, isLoading: true })
    const onClose = vi.fn()
    const { rerender } = renderWithProviders(
      <TransferFormModal open onClose={onClose} accounts={accounts} txn={null} />,
    )
    await userEvent.type(fromAmountField(), '42')

    mockUseProfile.mockReturnValue({ data: { base_currency: 'RON', timezone: 'Pacific/Kiritimati' }, isLoading: false })
    rerender(<TransferFormModal open onClose={onClose} accounts={accounts} txn={null} />)

    await waitFor(() => expect(fromAmountField()).toHaveValue('42'))
  })

  it('never overwrites the date once the user has edited it, even if the profile resolves afterwards', async () => {
    mockUseProfile.mockReturnValue({ data: undefined, isLoading: true })
    const onClose = vi.fn()
    const { rerender } = renderWithProviders(
      <TransferFormModal open onClose={onClose} accounts={accounts} txn={null} />,
    )
    fireEvent.change(dateField(), { target: { value: '2020-01-01' } })
    expect(dateField()).toHaveValue('2020-01-01')

    mockUseProfile.mockReturnValue({ data: { base_currency: 'RON', timezone: 'Pacific/Kiritimati' }, isLoading: false })
    rerender(<TransferFormModal open onClose={onClose} accounts={accounts} txn={null} />)
    expect(dateField()).toHaveValue('2020-01-01')
  })

  it('editing an existing transfer never changes its own stored date, regardless of the profile timezone', () => {
    mockUseProfile.mockReturnValue({ data: { base_currency: 'RON', timezone: 'Pacific/Kiritimati' }, isLoading: false })
    renderModal(transfer)
    expect(dateField()).toHaveValue('2026-05-08')
  })

  it('a caller-supplied initialValues.occurredAt (e.g. "use this contribution") is respected as a fixed prefill and never overwritten by the profile day', () => {
    mockUseProfile.mockReturnValue({ data: { base_currency: 'RON', timezone: 'Pacific/Kiritimati' }, isLoading: false })
    const onClose = vi.fn()
    renderWithProviders(
      <TransferFormModal
        open
        onClose={onClose}
        accounts={accounts}
        txn={null}
        initialValues={{ occurredAt: '2025-11-20' }}
      />,
    )
    expect(dateField()).toHaveValue('2025-11-20')
  })
})

describe('TransferFormModal — Gate 35 rate-source choice visibility', () => {
  const crossAccounts: AccountView[] = [
    { ...anAccount, id: 'a1', name: 'Cont curent', currency: 'RON' },
    { ...anAccount, id: 'a3', name: 'Cont EUR', currency: 'EUR' },
  ]
  const renderCrossCurrency = () => {
    renderWithProviders(
      <TransferFormModal open onClose={vi.fn()} accounts={crossAccounts} txn={null} />,
    )
  }

  it('locks the reference path in Simple — the transfer stays, the choice goes', () => {
    modeState.mode = 'simple'
    renderCrossCurrency()
    expect(screen.getByTestId('fx-selector')).toHaveAttribute('data-locked', 'true')
    expect(saveButton()).toBeEnabled()
  })

  it('keeps the full source choice in Advanced', () => {
    modeState.mode = 'advanced'
    renderCrossCurrency()
    expect(screen.getByTestId('fx-selector')).toHaveAttribute('data-locked', 'false')
  })
})
