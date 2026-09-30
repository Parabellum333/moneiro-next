import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import i18n from '@/i18n'
import { renderWithProviders } from '@/test/render'
import { expectNoA11yViolations } from '@/test/a11y'
import { computeSpendingPace } from '@/features/planning/spendingPace'
import { SpendingPaceCard } from './SpendingPaceCard'

/** Track C, CI-A6 — the Today spending-pace card. */

const rows = [
  { reportDate: '2026-09-05', currency: 'MDL', expenseAmount: '300.0000' },
  { reportDate: '2026-10-02', currency: 'MDL', expenseAmount: '500.0000' },
  { reportDate: '2026-10-08', currency: 'MDL', expenseAmount: '200.0000' },
]

const pace = (budgetPlanned: string | null) =>
  computeSpendingPace({ today: '2026-10-10', currency: 'MDL', rows, budgetPlanned })

describe('SpendingPaceCard', () => {
  it('states every charted number in words', async () => {
    await i18n.changeLanguage('en')
    renderWithProviders(
      <SpendingPaceCard pace={pace(null)} language="en" isLoading={false} isError={false} />,
    )
    expect(screen.getByRole('heading', { level: 2, name: 'Spending pace' })).toBeInTheDocument()
    expect(screen.getByText('Spent so far (day 10)')).toBeInTheDocument()
    expect(screen.getByText(/700\.00/)).toBeInTheDocument()
    expect(screen.getByText(/400\.00 more than last month by the same day/)).toBeInTheDocument()
    // 700 / 10 * 31 = 2,170
    expect(screen.getByText(/2,170\.00/)).toBeInTheDocument()
    expect(screen.queryByText(/Budget:/)).toBeNull()
  })

  it('shows the budget status in words when a budget exists', async () => {
    await i18n.changeLanguage('en')
    const { unmount } = renderWithProviders(
      <SpendingPaceCard pace={pace('2000.0000')} language="en" isLoading={false} isError={false} />,
    )
    expect(screen.getByText('Heading over')).toBeInTheDocument()
    unmount()
    renderWithProviders(
      <SpendingPaceCard pace={pace('500.0000')} language="en" isLoading={false} isError={false} />,
    )
    expect(screen.getByText('Over budget')).toBeInTheDocument()
  })

  it('renders loading and error states with a retry', async () => {
    await i18n.changeLanguage('en')
    const onRetry = vi.fn()
    const { container, unmount } = renderWithProviders(
      <SpendingPaceCard pace={undefined} language="en" isLoading isError={false} />,
    )
    expect(container.querySelector('[data-today-state="loading"]')).not.toBeNull()
    unmount()
    renderWithProviders(
      <SpendingPaceCard pace={undefined} language="en" isLoading={false} isError onRetry={onRetry} />,
    )
    fireEvent.click(screen.getByRole('button', { name: /retry|try again/i }))
    expect(onRetry).toHaveBeenCalled()
  })

  it('has no blocking accessibility findings', async () => {
    await i18n.changeLanguage('ro')
    const { container } = renderWithProviders(
      <SpendingPaceCard pace={pace('2000.0000')} language="ro" isLoading={false} isError={false} />,
    )
    await expectNoA11yViolations(container, 'today:pace')
  })
})
