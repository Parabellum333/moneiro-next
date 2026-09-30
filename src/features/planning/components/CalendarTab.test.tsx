import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, within } from '@testing-library/react'
import i18n from '@/i18n'
import { renderWithProviders } from '@/test/render'
import { expectNoA11yViolations } from '@/test/a11y'
import type { AccountView } from '@/features/finance/model'
import { buildCalendarItems } from '../billCalendar'
import { CalendarView } from './CalendarTab'
import type { CalendarViewProps } from './CalendarTab'

/** Track C, CI-A1 — the Plans calendar view, rendered from synthetic data. */

const TODAY = '2026-10-10'

const items = buildCalendarItems({
  today: TODAY,
  rules: [
    { id: 'rent', kind: 'expense', amount: '4500.0000', currency: 'MDL', merchant: 'Chirie', category_id: null },
    { id: 'salary', kind: 'income', amount: '20000.0000', currency: 'MDL', merchant: 'Salariu', category_id: null },
    { id: 'netflix', kind: 'expense', amount: '9.9900', currency: 'EUR', merchant: 'Netflix', category_id: null },
  ],
  occurrences: [
    { id: 'o1', rule_id: 'rent', due_date: '2026-10-10', status: 'planned', transaction_id: null },
    { id: 'o2', rule_id: 'salary', due_date: '2026-10-25', status: 'planned', transaction_id: null },
    { id: 'o3', rule_id: 'netflix', due_date: '2026-10-10', status: 'planned', transaction_id: null },
    { id: 'o4', rule_id: 'rent', due_date: '2026-10-05', status: 'planned', transaction_id: null },
  ],
  debts: [
    { id: 'd1', account_id: 'loan', next_payment_date: '2026-10-15', scheduled_payment: '1500.0000', currency: 'MDL', is_archived: false },
  ],
})

const loan: AccountView = {
  id: 'loan',
  name: 'Credit auto',
  type: 'loan',
  currency: 'MDL',
  initial_balance: '0',
  institution: null,
  include_in_net_worth: true,
  is_liability: true,
  available_for_spending: false,
  is_archived: false,
  overdraft_limit: null,
  balance: '-50000.0000',
} as AccountView

function renderView(over: Partial<CalendarViewProps> = {}) {
  const props: CalendarViewProps = {
    today: TODAY,
    month: '2026-10',
    selectedDay: TODAY,
    items,
    categories: [],
    accounts: [loan],
    language: 'ro',
    canGoBack: false,
    canGoForward: true,
    isLoading: false,
    isError: false,
    onRetry: vi.fn(),
    onMonthChange: vi.fn(),
    onSelectDay: vi.fn(),
    ...over,
  }
  const view = renderWithProviders(<CalendarView {...props} />)
  return { ...view, props }
}

describe('CalendarView', () => {
  it('renders a Monday-first month grid with one button per day', async () => {
    await i18n.changeLanguage('ro')
    renderView()
    const grid = screen.getByRole('table')
    expect(within(grid).getAllByRole('columnheader')).toHaveLength(7)
    expect(within(grid).getAllByRole('button')).toHaveLength(35)
  })

  it('lists the selected day in each item own currency, never summed across currencies', async () => {
    await i18n.changeLanguage('ro')
    renderView()
    const dayList = screen.getByRole('heading', { level: 3, name: /10 octombrie 2026/i }).parentElement!
    expect(within(dayList).getByText('Chirie')).toBeInTheDocument()
    expect(within(dayList).getByText('Netflix')).toBeInTheDocument()
    expect(within(dayList).getByText(/4\.500,00/)).toBeInTheDocument()
    expect(within(dayList).getByText(/9,99/)).toBeInTheDocument()
  })

  it('shows month totals per currency with debts counted as outgoing', async () => {
    await i18n.changeLanguage('en')
    renderView({ language: 'en' })
    const totals = screen.getByRole('heading', { name: 'Total this month' }).parentElement!
    const rows = within(totals).getAllByRole('term').map((dt) => dt.textContent)
    expect(rows).toEqual(['EUR', 'MDL'])
    // MDL out = rent 4,500 (overdue, still open) + rent 4,500 + loan 1,500.
    expect(within(totals).getByText(/10,500\.00/)).toBeInTheDocument()
  })

  it('labels a debt by its account and flags overdue items in words', async () => {
    await i18n.changeLanguage('en')
    renderView({ language: 'en', selectedDay: '2026-10-15' })
    expect(screen.getByText('Credit auto')).toBeInTheDocument()
    renderView({ language: 'en', selectedDay: '2026-10-05' })
    expect(screen.getAllByText('Overdue').length).toBeGreaterThan(0)
  })

  it('selects a day and navigates months within the allowed range', async () => {
    await i18n.changeLanguage('en')
    const { props } = renderView({ language: 'en' })
    fireEvent.click(screen.getByRole('button', { name: /October 25, 2026/ }))
    expect(props.onSelectDay).toHaveBeenCalledWith('2026-10-25')
    expect(screen.getByRole('button', { name: 'Previous month' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Next month' }))
    expect(props.onMonthChange).toHaveBeenCalledWith('2026-11')
  })

  it('shows an empty state for a day with nothing planned', async () => {
    await i18n.changeLanguage('en')
    renderView({ language: 'en', selectedDay: '2026-10-20' })
    expect(screen.getByText('Nothing planned on this day')).toBeInTheDocument()
  })

  it('renders loading and error states instead of a partial calendar', async () => {
    await i18n.changeLanguage('en')
    const loading = renderView({ isLoading: true })
    expect(loading.container.querySelector('table')).toBeNull()
    loading.unmount()
    const { props } = renderView({ language: 'en', isError: true })
    fireEvent.click(screen.getByRole('button', { name: /retry|try again/i }))
    expect(props.onRetry).toHaveBeenCalled()
  })

  it('has no blocking accessibility findings', async () => {
    await i18n.changeLanguage('ro')
    const { container } = renderView()
    await expectNoA11yViolations(container, 'plans:calendar')
  })
})
