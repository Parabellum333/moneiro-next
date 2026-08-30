import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k }),
}))

vi.mock('./SafeToSpendCard', () => ({
  SafeToSpendCard: () => <div data-testid="safe-to-spend-card" />,
}))

const mockUseProfile = vi.fn(() => ({ data: { timezone: 'UTC' }, isLoading: false }))
vi.mock('@/features/profile/useProfile', () => ({
  useProfile: () => mockUseProfile(),
}))

const planning = vi.hoisted(() => ({
  rulesData: [] as { id: string; status: string }[],
  periodsData: [] as { id: string; month: string; status: string }[],
  debtsData: [] as { id: string; is_archived: boolean }[],
  loading: false,
  error: false,
  refetch: vi.fn(),
}))
vi.mock('../usePlanning', () => ({
  useRecurringRules: () => ({ data: planning.rulesData, isLoading: planning.loading, isError: planning.error, refetch: planning.refetch }),
  useBudgetPeriods: () => ({ data: planning.periodsData, isLoading: planning.loading, isError: planning.error, refetch: planning.refetch }),
  useDebts: () => ({ data: planning.debtsData, isLoading: planning.loading, isError: planning.error, refetch: planning.refetch }),
}))

import { OverviewTab } from './OverviewTab'

const statValue = (label: string) => screen.getByText(label).nextElementSibling?.textContent

beforeEach(() => {
  planning.rulesData = []
  planning.periodsData = []
  planning.debtsData = []
  planning.loading = false
  planning.error = false
  planning.refetch.mockReset()
  mockUseProfile.mockReset().mockReturnValue({ data: { timezone: 'UTC' }, isLoading: false })
})

describe('OverviewTab — stats', () => {
  it('never renders zero-valued facts while their sources load or fail', async () => {
    planning.loading = true
    const loading = render(<OverviewTab />)
    expect(screen.queryByText('planning:overview.recurring')).not.toBeInTheDocument()
    loading.unmount()

    planning.loading = false
    planning.error = true
    render(<OverviewTab />)
    expect(screen.queryByText('planning:overview.recurring')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'common:retry' }))
    expect(planning.refetch).toHaveBeenCalledTimes(3)
  })

  it('counts active recurring rules and non-archived debts', () => {
    planning.rulesData = [{ id: 'r1', status: 'active' }, { id: 'r2', status: 'suspended' }]
    planning.debtsData = [{ id: 'd1', is_archived: false }, { id: 'd2', is_archived: true }]

    render(<OverviewTab />)

    expect(statValue('planning:overview.recurring')).toBe('1')
    expect(statValue('planning:overview.debts')).toBe('1')
  })
})

describe('OverviewTab — Premium 1.0 Gate 1d ("budget active" badge uses the same profile month as BudgetTab)', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('shows the budget as active when an active period matches the household-timezone current month, not the raw UTC month', () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    // 23:30 UTC on 2025-12-31 is already 2026-01-01 in Pacific/Kiritimati
    // (UTC+14) — a year boundary, not just a day boundary.
    vi.setSystemTime(new Date('2025-12-31T23:30:00.000Z'))
    mockUseProfile.mockReturnValue({ data: { timezone: 'Pacific/Kiritimati' }, isLoading: false })
    planning.periodsData = [{ id: 'p1', month: '2026-01-01', status: 'active' }]

    render(<OverviewTab />)

    expect(statValue('planning:overview.budget')).toBe('planning:overview.budgetActive')
  })

  it('shows the budget as inactive when the active period is for the UTC month but the household month has already rolled over', () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date('2025-12-31T23:30:00.000Z'))
    mockUseProfile.mockReturnValue({ data: { timezone: 'Pacific/Kiritimati' }, isLoading: false })
    // The raw UTC month is still 2025-12 — a period for it must NOT count as
    // "active this month" once the household's own month is 2026-01.
    planning.periodsData = [{ id: 'p1', month: '2025-12-01', status: 'active' }]

    render(<OverviewTab />)

    expect(statValue('planning:overview.budget')).toBe('planning:overview.budgetNone')
  })
})
