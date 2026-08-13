import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { SavingsGoalView } from '../model'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}))

const reserveMock = vi.fn().mockResolvedValue('e1')
const releaseMock = vi.fn().mockResolvedValue('e2')
vi.mock('../usePlanning', () => ({
  useReserveFunds: () => ({ mutateAsync: reserveMock, isPending: false }),
  useReleaseFunds: () => ({ mutateAsync: releaseMock, isPending: false }),
}))

const mockUseProfileToday = vi.fn(() => '2026-07-10')
vi.mock('@/features/profile/useProfileToday', () => ({
  useProfileToday: () => mockUseProfileToday(),
}))

import { GoalReserveModal } from './GoalReserveModal'

const goal = { id: 'g1', currency: 'RON', funding_mode: 'virtual_reserve' } as SavingsGoalView

describe('GoalReserveModal', () => {
  beforeEach(() => {
    reserveMock.mockClear()
    releaseMock.mockClear()
    mockUseProfileToday.mockReset().mockReturnValue('2026-07-10')
  })

  it('reserves with the correct payload', async () => {
    render(<GoalReserveModal open onClose={vi.fn()} goal={goal} mode="reserve" accountOptions={[{ value: 'a1', label: 'A1' }]} />)
    fireEvent.change(screen.getByLabelText('savings:goal.amount'), { target: { value: '300' } })
    await userEvent.click(screen.getByRole('button', { name: 'savings:goal.reserveNow' }))
    await waitFor(() => expect(reserveMock).toHaveBeenCalledTimes(1))
    expect(reserveMock).toHaveBeenCalledWith({ goalId: 'g1', accountId: 'a1', amount: '300', occurredAt: '2026-07-10', note: null })
  })

  it('Premium 1.0 Gate 1b — stamps occurredAt with whatever day useProfileToday() (the household\'s own reporting day) resolves to, not a fixed value', async () => {
    mockUseProfileToday.mockReturnValue('2026-11-30')
    render(<GoalReserveModal open onClose={vi.fn()} goal={goal} mode="reserve" accountOptions={[{ value: 'a1', label: 'A1' }]} />)
    fireEvent.change(screen.getByLabelText('savings:goal.amount'), { target: { value: '50' } })
    await userEvent.click(screen.getByRole('button', { name: 'savings:goal.reserveNow' }))
    await waitFor(() => expect(reserveMock).toHaveBeenCalledTimes(1))
    expect(reserveMock).toHaveBeenCalledWith(expect.objectContaining({ occurredAt: '2026-11-30' }))
  })

  it('requires a positive amount', async () => {
    render(<GoalReserveModal open onClose={vi.fn()} goal={goal} mode="reserve" accountOptions={[{ value: 'a1', label: 'A1' }]} />)
    await userEvent.click(screen.getByRole('button', { name: 'savings:goal.reserveNow' }))
    expect(screen.getByText('savings:goal.err.amountRequired')).toBeInTheDocument()
    expect(reserveMock).not.toHaveBeenCalled()
  })

  it('rejects releasing more than is reserved (client pre-check)', async () => {
    render(<GoalReserveModal open onClose={vi.fn()} goal={goal} mode="release" accountOptions={[{ value: 'a1', label: 'A1', reserved: '200' }]} />)
    fireEvent.change(screen.getByLabelText('savings:goal.amount'), { target: { value: '300' } })
    await userEvent.click(screen.getByRole('button', { name: 'savings:goal.release' }))
    expect(screen.getByText('savings:goal.err.releaseTooMuch')).toBeInTheDocument()
    expect(releaseMock).not.toHaveBeenCalled()
  })

  it('maps an over-reserve DB error to a clear message', async () => {
    reserveMock.mockRejectedValueOnce({ message: 'the reservation exceeds the available balance on this account' })
    render(<GoalReserveModal open onClose={vi.fn()} goal={goal} mode="reserve" accountOptions={[{ value: 'a1', label: 'A1' }]} />)
    fireEvent.change(screen.getByLabelText('savings:goal.amount'), { target: { value: '999' } })
    await userEvent.click(screen.getByRole('button', { name: 'savings:goal.reserveNow' }))
    expect(await screen.findByText('savings:goal.err.reserveTooMuch')).toBeInTheDocument()
  })
})
