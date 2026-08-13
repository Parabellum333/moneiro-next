import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AccountView } from '@/features/finance/model'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}))

const mutateAsync = vi.fn().mockResolvedValue('id')
vi.mock('../usePlanning', () => ({
  useRecordSavingsInterest: () => ({ mutateAsync, isPending: false, isError: false }),
}))

const mockUseProfileToday = vi.fn(() => '2026-07-10')
vi.mock('@/features/profile/useProfileToday', () => ({
  useProfileToday: () => mockUseProfileToday(),
}))

import { RecordInterestModal } from './RecordInterestModal'

const account = { id: 'acc1', currency: 'RON' } as AccountView

function setup() {
  render(<RecordInterestModal open onClose={vi.fn()} account={account} />)
}

describe('RecordInterestModal', () => {
  beforeEach(() => {
    mutateAsync.mockClear()
    mockUseProfileToday.mockReset().mockReturnValue('2026-07-10')
  })

  it('records a simple net amount as gross with no tax or fee', async () => {
    setup()
    fireEvent.change(screen.getByLabelText('savings:interest.net'), { target: { value: '85' } })
    await userEvent.click(screen.getByRole('button', { name: 'common:save' }))
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1))
    expect(mutateAsync).toHaveBeenCalledWith({
      savingsAccountId: 'acc1',
      grossAmount: '85',
      withholdingAmount: '0',
      feeAmount: '0',
      eventDate: '2026-07-10',
      note: null,
    })
  })

  it('Premium 1.0 Gate 1b — defaults eventDate to whatever useProfileToday() (the household\'s own reporting day) resolves to, and the user can still edit it', async () => {
    mockUseProfileToday.mockReturnValue('2026-11-30')
    setup()
    expect(screen.getByLabelText('common:dueDate')).toHaveValue('2026-11-30')
    fireEvent.change(screen.getByLabelText('common:dueDate'), { target: { value: '2026-11-15' } })
    fireEvent.change(screen.getByLabelText('savings:interest.net'), { target: { value: '20' } })
    await userEvent.click(screen.getByRole('button', { name: 'common:save' }))
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1))
    expect(mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ eventDate: '2026-11-15' }))
  })

  it('computes the live net in advanced mode (gross − tax − fee)', async () => {
    setup()
    await userEvent.click(screen.getByRole('button', { name: 'savings:interest.advanced' }))
    fireEvent.change(screen.getByLabelText('savings:interest.gross'), { target: { value: '100' } })
    fireEvent.change(screen.getByLabelText('savings:interest.withholding'), { target: { value: '10' } })
    fireEvent.change(screen.getByLabelText('savings:interest.fee'), { target: { value: '5' } })
    expect(screen.getByTestId('live-net').textContent).toContain('85')
    await userEvent.click(screen.getByRole('button', { name: 'common:save' }))
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1))
    expect(mutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({ grossAmount: '100', withholdingAmount: '10', feeAmount: '5' }),
    )
  })

  it('rejects a negative net (tax + fee exceed the gross)', async () => {
    setup()
    await userEvent.click(screen.getByRole('button', { name: 'savings:interest.advanced' }))
    fireEvent.change(screen.getByLabelText('savings:interest.gross'), { target: { value: '10' } })
    fireEvent.change(screen.getByLabelText('savings:interest.withholding'), { target: { value: '20' } })
    await userEvent.click(screen.getByRole('button', { name: 'common:save' }))
    expect(screen.getByText('savings:interest.err.netNegative')).toBeInTheDocument()
    expect(mutateAsync).not.toHaveBeenCalled()
  })
})
