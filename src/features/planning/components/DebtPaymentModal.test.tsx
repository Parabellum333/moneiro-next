import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AccountView } from '@/features/finance/model'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}))

// Same rationale as CardChargeModal.test.tsx: mock the lower-layer
// `useProfile`, not `useProfileToday` itself, so the real
// `useProfileTodayField` composes through it correctly.
const mockUseProfile = vi.fn<() => { data: { timezone: string } | undefined; isLoading: boolean }>(() => ({ data: { timezone: 'UTC' }, isLoading: false }))
vi.mock('@/features/profile/useProfile', () => ({
  useProfile: () => mockUseProfile(),
}))

const record = vi.hoisted(() => ({
  mutateAsync: vi.fn(async () => {}),
  isPending: false,
  isError: false,
}))
vi.mock('../usePlanning', () => ({
  useRecordDebtPayment: () => record,
}))

import { DebtPaymentModal } from './DebtPaymentModal'

const debtAccount: AccountView = {
  id: 'loan-1', name: 'Auto loan', type: 'loan', currency: 'RON', initial_balance: '0',
  institution: null, include_in_net_worth: true, is_liability: true,
  available_for_spending: false, is_archived: false, balance: '-5000.0000', overdraft_limit: null,
}
const source: AccountView = {
  id: 'chk-1', name: 'Checking', type: 'checking', currency: 'RON', initial_balance: '0',
  institution: null, include_in_net_worth: true, is_liability: false,
  available_for_spending: true, is_archived: false, balance: '10000.0000', overdraft_limit: null,
}
const accounts = [debtAccount, source]

function renderModal() {
  const onClose = vi.fn()
  render(
    <DebtPaymentModal
      open
      onClose={onClose}
      account={debtAccount}
      debt={null}
      accounts={accounts}
      intent="extra"
    />,
  )
  return { onClose }
}

const dateField = () => screen.getByLabelText('common:dueDate')
const totalField = () => screen.getByLabelText('debts:debtPay.total')
const confirmButton = () => screen.getByRole('button', { name: 'debts:debtPay.confirm' })

beforeEach(() => {
  record.mutateAsync = vi.fn(async () => {})
  record.isPending = false
  record.isError = false
  mockUseProfile.mockReset().mockReturnValue({ data: { timezone: 'UTC' }, isLoading: false })
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.setSystemTime(new Date('2026-06-15T11:00:00.000Z'))
})

afterEach(() => {
  vi.useRealTimers()
})

describe('DebtPaymentModal — Premium 1.0 Gate 1d (payment date defaults from profile timezone)', () => {
  it('defaults paymentDate to the household reporting day from profiles.timezone, not a fixed/browser value', () => {
    mockUseProfile.mockReturnValue({ data: { timezone: 'Pacific/Kiritimati' }, isLoading: false })
    renderModal()
    // 11:00 UTC on 2026-06-15 is already 2026-06-16 in Pacific/Kiritimati (UTC+14).
    expect(dateField()).toHaveValue('2026-06-16')
  })

  it('the default date remains fully editable', () => {
    renderModal()
    fireEvent.change(dateField(), { target: { value: '2020-03-15' } })
    expect(dateField()).toHaveValue('2020-03-15')
  })

  it('self-corrects the untouched default once the profile finishes loading', async () => {
    mockUseProfile.mockReturnValue({ data: undefined, isLoading: true })
    const { rerender } = render(
      <DebtPaymentModal open onClose={vi.fn()} account={debtAccount} debt={null} accounts={accounts} intent="extra" />,
    )
    expect(dateField()).toHaveValue('2026-06-15')

    mockUseProfile.mockReturnValue({ data: { timezone: 'Pacific/Kiritimati' }, isLoading: false })
    rerender(
      <DebtPaymentModal open onClose={vi.fn()} account={debtAccount} debt={null} accounts={accounts} intent="extra" />,
    )
    await waitFor(() => expect(dateField()).toHaveValue('2026-06-16'))
  })

  it('never overwrites the date once the user has edited it, even if the profile resolves afterwards', () => {
    const { rerender } = render(
      <DebtPaymentModal open onClose={vi.fn()} account={debtAccount} debt={null} accounts={accounts} intent="extra" />,
    )
    fireEvent.change(dateField(), { target: { value: '2020-01-01' } })

    mockUseProfile.mockReturnValue({ data: { timezone: 'Pacific/Kiritimati' }, isLoading: false })
    rerender(
      <DebtPaymentModal open onClose={vi.fn()} account={debtAccount} debt={null} accounts={accounts} intent="extra" />,
    )
    expect(dateField()).toHaveValue('2020-01-01')
  })

  it('submits the (possibly edited) date as paymentDate — the interest/principal formula unaffected', async () => {
    const user = userEvent.setup({ delay: null })
    renderModal()
    await user.type(totalField(), '200')
    fireEvent.change(dateField(), { target: { value: '2026-01-05' } })
    await user.click(confirmButton())

    await waitFor(() => expect(record.mutateAsync).toHaveBeenCalledTimes(1))
    expect(record.mutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        debtAccountId: 'loan-1',
        sourceAccountId: 'chk-1',
        paymentDate: '2026-01-05',
        totalSourceAmount: '200',
        principalSourceAmount: '200.0000',
      }),
    )
  })
})
