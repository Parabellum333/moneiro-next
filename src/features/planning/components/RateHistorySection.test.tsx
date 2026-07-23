import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { DebtDetailView, DebtRatePeriodView } from '../model'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}))

const mutateAsync = vi.fn().mockResolvedValue('new-id')
vi.mock('../usePlanning', () => ({
  useAddRatePeriod: () => ({ mutateAsync, isPending: false }),
}))

import { RateHistorySection } from './RateHistorySection'

function debt(over: Partial<DebtDetailView> = {}): DebtDetailView {
  return {
    id: 'debt-1',
    household_id: 'hh-1',
    interest_rate_type: 'variable',
    start_date: '2026-01-15',
    ...over,
  } as unknown as DebtDetailView
}

const periods: DebtRatePeriodView[] = [
  {
    id: 'p1',
    debt_detail_id: 'debt-1',
    effective_from: '2026-01-15',
    annual_rate: '9.500000',
    source: 'contract',
    note: null,
  },
]

const addButton = () =>
  screen.queryByRole('button', { name: 'planning.contract.addRateChange' })

function renderSection(over: Partial<React.ComponentProps<typeof RateHistorySection>> = {}) {
  render(<RateHistorySection debt={debt()} periods={periods} canWrite {...over} />)
}

describe('RateHistorySection', () => {
  beforeEach(() => mutateAsync.mockClear())

  it('offers the add action for a variable-rate contract a member can write', () => {
    renderSection()
    expect(addButton()).toBeInTheDocument()
    // The "future estimates only" assumption is shown.
    expect(
      screen.getByText('planning.contract.rateChange.lastRateAssumption'),
    ).toBeInTheDocument()
  })

  it('hides the add action for a fixed-rate contract', () => {
    renderSection({ debt: debt({ interest_rate_type: 'fixed' }) })
    expect(addButton()).not.toBeInTheDocument()
  })

  it('hides the add action from a viewer', () => {
    renderSection({ canWrite: false })
    expect(addButton()).not.toBeInTheDocument()
  })

  it('still offers the action (and an empty-state) with no history yet', () => {
    renderSection({ periods: [] })
    expect(screen.getByText('planning.contract.noRateHistory')).toBeInTheDocument()
    expect(addButton()).toBeInTheDocument()
  })

  it('opens the modal and records a rate change with the correct payload', async () => {
    renderSection()
    await userEvent.click(addButton()!)
    // The modal (its title) is now visible.
    expect(screen.getByText('planning.contract.rateChange.title')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('planning.contract.rateChange.newApr'), {
      target: { value: '10.25' },
    })
    fireEvent.change(screen.getByLabelText('planning.contract.rateChange.effectiveFrom'), {
      target: { value: '2026-07-01' },
    })
    await userEvent.click(
      screen.getByRole('button', { name: 'planning.contract.rateChange.add' }),
    )

    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1))
    expect(mutateAsync).toHaveBeenCalledWith({
      debtDetailId: 'debt-1',
      effectiveFrom: '2026-07-01',
      annualRate: '10.25',
      source: 'lender_notice',
      note: null,
    })
  })
})
