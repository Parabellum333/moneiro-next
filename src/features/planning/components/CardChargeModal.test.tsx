import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AccountView } from '@/features/finance/model'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}))

// Mocking `useProfile` (a *different* module from `useProfileToday.ts`) lets
// the real `useProfileToday`/`useProfileTodayField` compose through it — see
// the Gate 1d note in useSafeToSpend.test.tsx: overriding `useProfileToday`
// itself here wouldn't work, since `useProfileTodayField`'s internal call to
// `useProfileToday` is a same-module reference `importOriginal`+spread can't
// intercept.
const mockUseProfile = vi.fn<() => { data: { timezone: string } | undefined; isLoading: boolean }>(() => ({ data: { timezone: 'UTC' }, isLoading: false }))
vi.mock('@/features/profile/useProfile', () => ({
  useProfile: () => mockUseProfile(),
}))

const charge = vi.hoisted(() => ({
  mutateAsync: vi.fn(async () => {}),
  isPending: false,
  isError: false,
}))
vi.mock('../usePlanning', () => ({
  useRecordCardCharge: () => charge,
}))

import { CardChargeModal } from './CardChargeModal'

const account: AccountView = {
  id: 'card-1', name: 'Visa', type: 'card', currency: 'RON', initial_balance: '0',
  institution: null, include_in_net_worth: true, is_liability: true,
  available_for_spending: false, is_archived: false, balance: '-100', overdraft_limit: null,
}

function renderModal() {
  const onClose = vi.fn()
  render(<CardChargeModal open onClose={onClose} account={account} />)
  return { onClose }
}

const dateField = () => screen.getByLabelText('common:dueDate')
const amountField = () => screen.getByLabelText('debts:debtPay.amount')
const saveButton = () => screen.getByRole('button', { name: 'debts:debtPay.recordCharge' })

beforeEach(() => {
  charge.mutateAsync = vi.fn(async () => {})
  charge.isPending = false
  charge.isError = false
  mockUseProfile.mockReset().mockReturnValue({ data: { timezone: 'UTC' }, isLoading: false })
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.setSystemTime(new Date('2026-06-15T11:00:00.000Z'))
})

afterEach(() => {
  vi.useRealTimers()
})

describe('CardChargeModal — Premium 1.0 Gate 1d (charge date defaults from profile timezone)', () => {
  it('defaults chargeDate to the household reporting day from profiles.timezone, not a fixed/browser value', () => {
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
    const { rerender } = render(<CardChargeModal open onClose={vi.fn()} account={account} />)
    expect(dateField()).toHaveValue('2026-06-15')

    mockUseProfile.mockReturnValue({ data: { timezone: 'Pacific/Kiritimati' }, isLoading: false })
    rerender(<CardChargeModal open onClose={vi.fn()} account={account} />)
    await waitFor(() => expect(dateField()).toHaveValue('2026-06-16'))
  })

  it('never overwrites the date once the user has edited it, even if the profile resolves afterwards', () => {
    const { rerender } = render(<CardChargeModal open onClose={vi.fn()} account={account} />)
    fireEvent.change(dateField(), { target: { value: '2020-01-01' } })

    mockUseProfile.mockReturnValue({ data: { timezone: 'Pacific/Kiritimati' }, isLoading: false })
    rerender(<CardChargeModal open onClose={vi.fn()} account={account} />)
    expect(dateField()).toHaveValue('2020-01-01')
  })

  it('submits the (possibly edited) date as chargeDate — the RPC payload otherwise unchanged', async () => {
    const user = userEvent.setup({ delay: null })
    renderModal()
    await user.type(amountField(), '25')
    fireEvent.change(dateField(), { target: { value: '2026-01-05' } })
    await user.click(saveButton())

    await waitFor(() => expect(charge.mutateAsync).toHaveBeenCalledTimes(1))
    expect(charge.mutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        cardAccountId: 'card-1',
        chargeKind: 'interest',
        amount: '25',
        chargeDate: '2026-01-05',
      }),
    )
  })
})
