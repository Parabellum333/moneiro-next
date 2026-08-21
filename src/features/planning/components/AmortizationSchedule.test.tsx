import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ScheduleRow } from '../domain/amortizationEngine'

/**
 * Premium 1.0 Gate 10-b — the amortization schedule renders in increments.
 *
 * The engine is proved elsewhere; nothing here recomputes a figure. What is
 * tested is the claim the table makes about ITSELF: that it shows 24 rows of a
 * 360-row schedule and says so, that each press adds exactly 24, and that the
 * complete-schedule line appears only when the schedule really is complete.
 *
 * The failure this prevents is a quiet one. A table that renders 24 of 360 and
 * says nothing reads as a 24-instalment loan.
 */
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: Record<string, unknown>) =>
      o ? `${k}:${JSON.stringify(o)}` : k,
    i18n: { language: 'en' },
  }),
}))

const { AmortizationSchedule } = await import('./AmortizationSchedule')
const { AMORTIZATION_VISIBLE_ROWS } = await import('../debtPagination')

function schedule(count: number): ScheduleRow[] {
  return Array.from({ length: count }, (_, i) => ({
    number: i + 1,
    date: `2026-${String((i % 12) + 1).padStart(2, '0')}-15`,
    openingBalance: '100000.0000',
    principal: '250.0000',
    interest: '100.0000',
    fee: '0.0000',
    totalPayment: '350.0000',
    closingBalance: '99750.0000',
    status: i === 0 ? 'paid' : i === 1 ? 'due' : 'projected',
  })) as ScheduleRow[]
}

const rowsOnScreen = () =>
  Number(document.querySelector('[data-amortization-rows]')?.getAttribute('data-amortization-rows'))

const showMore = () => document.querySelector('[data-amortization-action="show-more"]')

describe('AmortizationSchedule — the increment', () => {
  it('renders exactly 24 rows of a long schedule, not all of them', () => {
    render(<AmortizationSchedule rows={schedule(360)} currency="RON" />)
    expect(AMORTIZATION_VISIBLE_ROWS).toBe(24)
    expect(rowsOnScreen()).toBe(24)
  })

  it('adds exactly 24 more on each press', async () => {
    render(<AmortizationSchedule rows={schedule(360)} currency="RON" />)
    await userEvent.click(showMore() as HTMLElement)
    expect(rowsOnScreen()).toBe(48)
    await userEvent.click(showMore() as HTMLElement)
    expect(rowsOnScreen()).toBe(72)
  })

  it('offers no control when the whole schedule already fits', () => {
    render(<AmortizationSchedule rows={schedule(24)} currency="RON" />)
    expect(rowsOnScreen()).toBe(24)
    expect(showMore()).toBeNull()
  })

  it('never renders more rows than the schedule has', async () => {
    render(<AmortizationSchedule rows={schedule(30)} currency="RON" />)
    await userEvent.click(showMore() as HTMLElement)
    expect(rowsOnScreen()).toBe(30)
    expect(showMore()).toBeNull()
  })

  it('offers to add only what is left, never a full increment past the end', () => {
    render(<AmortizationSchedule rows={schedule(30)} currency="RON" />)
    // 30 rows, 24 shown → 6 remain, and the label says 6.
    expect(showMore()?.textContent).toContain('"count":6')
  })

  it('says how many more arrive, not how many exist', () => {
    render(<AmortizationSchedule rows={schedule(360)} currency="RON" />)
    expect(showMore()?.textContent).toContain('showMoreRows')
    expect(showMore()?.textContent).toContain('"count":24')
    expect(showMore()?.textContent).not.toContain('360')
  })
})

describe('AmortizationSchedule — what it claims about itself', () => {
  it('states shown-of-total while rows remain', () => {
    render(<AmortizationSchedule rows={schedule(360)} currency="RON" />)
    const status = screen.getByRole('status')
    expect(status.textContent).toContain('scheduleShowing')
    expect(status.textContent).toContain('"shown":24')
    expect(status.textContent).toContain('"total":360')
  })

  it('states the plain total only once the end is reached', async () => {
    render(<AmortizationSchedule rows={schedule(30)} currency="RON" />)
    expect(screen.getByRole('status').textContent).toContain('scheduleShowing')
    await userEvent.click(showMore() as HTMLElement)
    expect(screen.getByRole('status').textContent).toContain('scheduleComplete')
    expect(screen.getByRole('status').textContent).not.toContain('scheduleShowing')
  })

  it('announces the count politely so a screen reader learns the table grew', () => {
    render(<AmortizationSchedule rows={schedule(360)} currency="RON" />)
    expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite')
  })

  it('exposes the real total alongside the rendered count', () => {
    render(<AmortizationSchedule rows={schedule(360)} currency="RON" />)
    const root = document.querySelector('[data-amortization-total]')
    expect(root?.getAttribute('data-amortization-total')).toBe('360')
  })
})

describe('AmortizationSchedule — a new schedule is a new list', () => {
  it('collapses back to 24 when the rows change', async () => {
    const { rerender } = render(<AmortizationSchedule rows={schedule(360)} currency="RON" />)
    await userEvent.click(showMore() as HTMLElement)
    expect(rowsOnScreen()).toBe(48)

    // A prepayment simulation, or switching contract: a different schedule.
    rerender(<AmortizationSchedule rows={schedule(200)} currency="RON" />)
    expect(rowsOnScreen()).toBe(24)
  })
})

describe('AmortizationSchedule — dates', () => {
  it('never renders a stored ISO day raw', () => {
    render(<AmortizationSchedule rows={schedule(24)} currency="RON" />)
    const table = document.querySelector('table')
    expect(table?.textContent ?? '').not.toMatch(/\d{4}-\d{2}-\d{2}/)
  })

  it('renders the day through the locale formatter', () => {
    render(<AmortizationSchedule rows={schedule(1)} currency="RON" />)
    expect(screen.getAllByText(/Jan 15, 2026/).length).toBeGreaterThan(0)
  })
})

describe('AmortizationSchedule — an empty schedule', () => {
  it('says there is nothing to show rather than rendering an empty table', () => {
    render(<AmortizationSchedule rows={[]} currency="RON" />)
    expect(screen.getByText('debts:contract.noSchedule')).toBeInTheDocument()
    expect(document.querySelector('table')).toBeNull()
  })
})
