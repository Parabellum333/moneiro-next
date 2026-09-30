import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import i18n from '@/i18n'
import { renderWithProviders } from '@/test/render'
import { expectNoA11yViolations } from '@/test/a11y'
import { buildCalendarItems } from '../billCalendar'
import { forecastCashflow } from '../cashflowForecast'
import { CashflowForecastCard } from './CashflowForecastCard'

/** Track C, CI-A3 — the balance forecast card in the Plans calendar. */

const TODAY = '2026-10-10'

const forecasts = forecastCashflow({
  today: TODAY,
  accounts: [
    { id: 'card', currency: 'MDL', balance: '3000.0000', is_liability: false, is_archived: false, available_for_spending: true },
    { id: 'eur', currency: 'EUR', balance: '200.0000', is_liability: false, is_archived: false, available_for_spending: true },
  ],
  items: buildCalendarItems({
    today: TODAY,
    rules: [
      { id: 'rent', kind: 'expense', amount: '4500.0000', currency: 'MDL', merchant: 'Chirie', category_id: null, account_id: 'card' },
      { id: 'sub', kind: 'expense', amount: '10.0000', currency: 'EUR', merchant: 'Netflix', category_id: null, account_id: 'eur' },
    ],
    occurrences: [
      { id: 'o1', rule_id: 'rent', due_date: '2026-10-15', status: 'planned', transaction_id: null },
      { id: 'o2', rule_id: 'sub', due_date: '2026-10-20', status: 'planned', transaction_id: null },
    ],
    debts: [],
  }),
})

const renderCard = (over: Partial<Parameters<typeof CashflowForecastCard>[0]> = {}) =>
  renderWithProviders(
    <CashflowForecastCard
      forecasts={forecasts}
      language="en"
      isLoading={false}
      isError={false}
      onRetry={vi.fn()}
      {...over}
    />,
  )

describe('CashflowForecastCard', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
  })

  it('warns about the first shortfall in words, per currency', () => {
    renderCard()
    expect(screen.getByRole('heading', { name: 'Balance forecast' })).toBeInTheDocument()
    expect(screen.getByText('The projected balance goes negative')).toBeInTheDocument()
    expect(screen.getByText(/On Oct 15, 2026 the projected balance reaches -?MDL\s?-?1,500\.00/)).toBeInTheDocument()
  })

  it('states the lowest point when the balance stays positive', () => {
    renderCard()
    expect(screen.getByText(/Lowest point: €190\.00 on Oct 20, 2026/)).toBeInTheDocument()
  })

  it('explains an empty forecast and recovers from errors', () => {
    const { unmount } = renderCard({ forecasts: [] })
    expect(screen.getByText(/Mark an account as available for spending/)).toBeInTheDocument()
    unmount()
    const onRetry = vi.fn()
    renderCard({ isError: true, onRetry })
    fireEvent.click(screen.getByRole('button', { name: /retry|try again/i }))
    expect(onRetry).toHaveBeenCalled()
  })

  it('has no blocking accessibility findings', async () => {
    await i18n.changeLanguage('ro')
    const { container } = renderCard({ language: 'ro' })
    await expectNoA11yViolations(container, 'plans:forecast')
  })
})
