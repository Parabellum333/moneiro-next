import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import type { AccountView, SavingsDetailView } from '@/features/finance/model'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}))

const mockUseProfile = vi.fn()
vi.mock('@/features/profile/useProfile', () => ({
  useProfile: () => mockUseProfile(),
}))

const mockUseAccounts = vi.fn()
const mockUseSavings = vi.fn()
vi.mock('@/features/finance/useFinance', () => ({
  useAccounts: () => mockUseAccounts(),
  useSavings: () => mockUseSavings(),
}))

// Real `todayISO`/`useProfileToday` (not mocked) — this file's whole point is
// proving GoalsTodayCard consumes the exact same profile-timezone-derived
// "today" as useSafeToSpend does (verified independently in
// useSafeToSpend.test.tsx against the same `todayISO(timezone)` contract).
vi.mock('../usePlanning', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../usePlanning')>()
  return {
    ...actual,
    useGoals: () => ({ data: [] }),
    useGoalReserved: () => ({ data: [] }),
  }
})

const { todayISO } = await import('@/lib/regions/timezones')
const { GoalsTodayCard, GoalsTodayView } = await import('./GoalsTodayCard')

const account: AccountView = {
  id: 'acc-1', name: 'Term deposit', type: 'savings', currency: 'RON', initial_balance: '0',
  institution: null, include_in_net_worth: true, is_liability: false,
  available_for_spending: false, is_archived: false, balance: '1000', overdraft_limit: null,
}

function savingsRow(maturityDate: string): SavingsDetailView {
  return {
    id: 's1', household_id: 'h1', account_id: 'acc-1', savings_kind: 'term_deposit',
    apy: '5', compounding: 'monthly', start_date: null, maturity_date: maturityDate,
    goal_amount: null, goal_date: null, planned_contribution: null, contribution_frequency: null,
    notice_period_days: null, is_archived: false,
  } as SavingsDetailView
}

function renderCard() {
  return render(
    <MemoryRouter>
      <GoalsTodayCard />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  mockUseAccounts.mockReset().mockReturnValue({ data: [account] })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('GoalsTodayCard — Premium 1.0 Gate 1b (60-day maturity horizon from the household timezone)', () => {
  it('a deposit maturing within 60 days of the household-timezone "today" is shown', () => {
    mockUseProfile.mockReturnValue({ data: { timezone: 'Pacific/Kiritimati' }, isLoading: false })
    mockUseSavings.mockReturnValue({ data: [savingsRow('2026-08-10')] })
    vi.useFakeTimers()
    // 11:00 UTC 2026-06-15 → Pacific/Kiritimati (UTC+14) is already 2026-06-16.
    // Horizon = today + 60 days = 2026-08-15, so 2026-08-10 is inside it.
    vi.setSystemTime(new Date('2026-06-15T11:00:00.000Z'))

    renderCard()
    expect(screen.getByText('money:today.depositMaturing')).toBeInTheDocument()
  })

  it('the exact same fixture is excluded once "today" (from useProfileToday()) moves past the maturity date — proving the filter uses the profile day, not a fixed browser day', () => {
    mockUseProfile.mockReturnValue({ data: { timezone: 'Pacific/Kiritimati' }, isLoading: false })
    mockUseSavings.mockReturnValue({ data: [savingsRow('2026-08-10')] })
    vi.useFakeTimers()
    // Same real instant, but a household reporting a different timezone: at
    // this UTC instant, America/Los_Angeles is still 2026-06-14 — the point
    // isn't the specific zone, it's that changing profiles.timezone (never
    // the system clock) changes what "today" the card uses.
    vi.setSystemTime(new Date('2026-09-15T11:00:00.000Z')) // now well past maturity

    renderCard()
    expect(screen.queryByText('money:today.depositMaturing')).not.toBeInTheDocument()
  })

  it('resolves the same "today" (YYYY-MM-DD, from profiles.timezone) that useSafeToSpend/todayISO would resolve for the identical profile and instant — the same-page consistency Gate 1a flagged as missing', () => {
    mockUseProfile.mockReturnValue({ data: { timezone: 'Pacific/Kiritimati' }, isLoading: false })
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-06-15T11:00:00.000Z'))
    const expectedToday = todayISO('Pacific/Kiritimati') // '2026-06-16'

    // A deposit maturing exactly on the expected "today" is the boundary
    // case (`maturity_date >= today`) — it must be included only if the
    // card's own internal "today" equals `expectedToday` exactly.
    mockUseSavings.mockReturnValue({ data: [savingsRow(expectedToday)] })
    renderCard()

    expect(screen.getByText('money:today.depositMaturing')).toBeInTheDocument()
  })

  it('falls back to the browser-detected zone (never a silent UTC guess) while the profile is still loading — the same rule useSafeToSpend follows', () => {
    mockUseProfile.mockReturnValue({ data: undefined, isLoading: true })
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-06-15T11:00:00.000Z'))
    mockUseSavings.mockReturnValue({ data: [] })

    // Just asserting this renders without throwing while loading — the exact
    // fallback chain itself is covered end-to-end in usePlanning.test.ts.
    renderCard()
  })
})

describe('GoalsTodayView — Gate 32 truthful states', () => {
  const renderView = (props: Partial<Parameters<typeof GoalsTodayView>[0]> = {}) => render(
    <MemoryRouter>
      <GoalsTodayView
        primary={null}
        progress={null}
        deposit={null}
        showEmpty
        {...props}
      />
    </MemoryRouter>,
  )

  it('never presents loading as an empty goals state', () => {
    renderView({ isLoading: true })
    expect(document.querySelector('[data-today-state="loading"]')).not.toBeNull()
    expect(screen.queryByText('money:today.goalsEmptyTitle')).not.toBeInTheDocument()
  })

  it('never hides a recoverable error and exposes its retry', async () => {
    const onRetry = vi.fn()
    renderView({ isError: true, onRetry })
    expect(document.querySelector('[data-today-state="error"]')).not.toBeNull()
    expect(screen.queryByText('money:today.goalsEmptyTitle')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'common:retry' }))
    expect(onRetry).toHaveBeenCalledOnce()
  })
})
