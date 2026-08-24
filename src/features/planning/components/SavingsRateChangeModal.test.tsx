import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

const mutateAsync = vi.fn().mockResolvedValue(undefined)
vi.mock('../usePlanning', () => ({
  useAddSavingsRatePeriod: () => ({ mutateAsync, isPending: false }),
}))

import { SavingsRateChangeModal } from './SavingsRateChangeModal'

const base = {
  open: true,
  onClose: vi.fn(),
  householdId: 'household-1',
  savingsDetailId: 'savings-detail-1',
  startDate: '2026-01-01',
  existingEffectiveFroms: [] as string[],
}

beforeEach(() => {
  mutateAsync.mockClear()
  base.onClose.mockClear()
})

describe('SavingsRateChangeModal — bounded history prerequisite', () => {
  it('does not accept a rate until every existing date page is loaded', async () => {
    const onLoadMoreHistory = vi.fn()
    render(
      <SavingsRateChangeModal
        {...base}
        historyComplete={false}
        onLoadMoreHistory={onLoadMoreHistory}
      />,
    )

    expect(screen.getByRole('button', { name: 'debts:contract.rateChange.add' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'debts:debtPay.loadMore' }))
    expect(onLoadMoreHistory).toHaveBeenCalledTimes(1)
  })

  it('offers an honest retry when the first rate-history page failed', async () => {
    const onRetryHistory = vi.fn()
    render(
      <SavingsRateChangeModal
        {...base}
        historyComplete={false}
        historyError
        onRetryHistory={onRetryHistory}
      />,
    )

    expect(screen.getByText('common:loadError')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'common:retry' }))
    expect(onRetryHistory).toHaveBeenCalledTimes(1)
  })

  it('submits unchanged once the complete bounded history is known', async () => {
    render(<SavingsRateChangeModal {...base} historyComplete />)
    fireEvent.change(screen.getByLabelText('debts:contract.rateChange.effectiveFrom'), {
      target: { value: '2026-08-01' },
    })
    fireEvent.change(screen.getByLabelText('debts:contract.rateChange.newApr'), {
      target: { value: '4.25' },
    })
    await userEvent.click(screen.getByRole('button', { name: 'debts:contract.rateChange.add' }))

    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1))
    expect(mutateAsync).toHaveBeenCalledWith(expect.objectContaining({
      householdId: 'household-1', savingsDetailId: 'savings-detail-1',
      effectiveFrom: '2026-08-01', annualRate: '4.25',
    }))
  })
})
