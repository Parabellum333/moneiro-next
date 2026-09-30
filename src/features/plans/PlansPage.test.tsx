import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import i18n from '@/i18n'
import { renderWithProviders } from '@/test/render'
import { expectNoA11yViolations } from '@/test/a11y'

/** Track C, CI-C8 — hiding Plans tabs is display-only and reversible. */

vi.mock('@/features/finance/useFinance', () => ({ useHousehold: () => ({ data: null }) }))
vi.mock('@/features/planning/components/OverviewTab', () => ({ OverviewTab: () => <p>OverviewTab</p> }))
vi.mock('@/features/planning/components/RecurringTab', () => ({ RecurringTab: () => <p>RecurringTab</p> }))
vi.mock('@/features/planning/components/BudgetTab', () => ({ BudgetTab: () => <p>BudgetTab</p> }))
vi.mock('@/features/planning/components/DebtsTab', () => ({ DebtsTab: () => <p>DebtsTab</p> }))
vi.mock('@/features/planning/components/GoalsTab', () => ({ GoalsTab: () => <p>GoalsTab</p> }))
vi.mock('@/features/planning/components/SavingsTab', () => ({ SavingsTab: () => <p>SavingsTab</p> }))
vi.mock('@/features/planning/components/CalendarTab', () => ({ CalendarTab: () => <p>CalendarTab</p> }))

import { PlansPage } from './PlansPage'

describe('PlansPage — customizable tabs', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
  })

  it('shows every tab by default and hides one from the customize dialog', () => {
    renderWithProviders(<PlansPage />)
    expect(screen.getAllByRole('tab')).toHaveLength(7)
    fireEvent.click(screen.getByRole('button', { name: 'Customize' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Debts' }))
    expect(screen.queryByRole('tab', { name: 'Debts' })).toBeNull()
    expect(screen.getAllByRole('tab')).toHaveLength(6)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Debts' }))
    expect(screen.getByRole('tab', { name: 'Debts' })).toBeInTheDocument()
  })

  it('never offers to hide Overview or Calendar', () => {
    renderWithProviders(<PlansPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Customize' }))
    expect(screen.getAllByRole('checkbox')).toHaveLength(5)
    expect(screen.queryByRole('checkbox', { name: 'Overview' })).toBeNull()
  })

  it('has no blocking accessibility findings', async () => {
    await i18n.changeLanguage('ro')
    const { container } = renderWithProviders(<PlansPage />)
    await expectNoA11yViolations(container, 'plans:page')
  })
})
