import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}))

vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>()
  return { ...actual, useParams: () => ({ goalId: 'g1' }) }
})

const gate = vi.hoisted(() => ({
  checkActiveCount: vi.fn(() => true),
  handleError: vi.fn(() => false),
  dialogProps: null as Record<string, unknown> | null,
}))
vi.mock('@/features/billing/usePlanLimitGate', () => ({
  usePlanLimitGate: () => gate,
}))
vi.mock('@/features/billing/components/PlanLimitDialog', () => ({
  PlanLimitDialog: (props: { feature: string }) => <div data-testid="plan-limit-dialog">{props.feature}</div>,
}))

vi.mock('@/features/finance/useFinance', () => ({
  useAccounts: () => ({ data: [] }),
  useHouseholdRole: () => ({ data: 'owner' }),
  useSavings: () => ({ data: [] }),
}))
vi.mock('@/features/profile/useProfile', () => ({
  useProfile: () => ({ data: { base_currency: 'RON' } }),
}))

const planning = vi.hoisted(() => ({
  goalsData: [] as Record<string, unknown>[],
  useSaveGoal: vi.fn(),
  useProfileToday: vi.fn(() => '2026-07-30'),
}))
vi.mock('../usePlanning', () => ({
  useGoals: () => ({ data: planning.goalsData, isLoading: false, isError: false }),
  useGoalReserved: () => ({ data: [] }),
  useRecurringRules: () => ({ data: [] }),
  useSaveGoal: planning.useSaveGoal,
  useReserveFunds: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useArchiveReserveEvent: () => ({ mutate: vi.fn(), isPending: false }),
  useRestoreReserveEvent: () => ({ mutate: vi.fn(), isPending: false }),
  useArchiveGoal: () => ({ mutate: vi.fn(), isPending: false }),
  useRestoreGoal: () => ({ mutate: vi.fn(), isPending: false }),
}))
vi.mock('../usePlanningHistory', () => ({
  useGoalAccountReserveTotals: () => ({ data: [] }),
  useGoalReserveEventsPage: () => ({
    rows: [], isLoading: false, isError: false, isNextPageError: false,
    hasNextPage: false, isFetchingNextPage: false, fetchNextPage: vi.fn(), retry: vi.fn(),
  }),
}))
vi.mock('@/features/profile/useProfileToday', () => ({
  useProfileToday: () => planning.useProfileToday(),
}))

import { GoalDetailPage } from './GoalDetailPage'

function goal(id: string, status: string) {
  return {
    id, household_id: 'h1', title: `Goal ${id}`, goal_type: 'other', currency: 'RON',
    target_amount: '1000', target_date: null, priority: 'medium', funding_mode: 'dedicated_account',
    linked_account_id: null, status, include_in_safe_to_spend: true, emergency_months: null, note: null,
  }
}

function renderPage() {
  render(
    <MemoryRouter initialEntries={['/app/plans/goals/g1']}>
      <GoalDetailPage />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  gate.checkActiveCount.mockReset().mockReturnValue(true)
  gate.handleError.mockReset().mockReturnValue(false)
  gate.dialogProps = null
  planning.goalsData = []
  planning.useSaveGoal.mockReset().mockReturnValue({ mutate: vi.fn(), isPending: false })
  planning.useProfileToday.mockReset().mockReturnValue('2026-07-30')
})

describe('GoalDetailPage — entitlement limit gate (6A.3b, goals reactivate)', () => {
  it('reactivation is gated exactly like creation: client pre-check blocks it at the Free limit', async () => {
    planning.goalsData = [goal('g1', 'paused')]
    gate.checkActiveCount.mockReturnValue(false)
    const mutate = vi.fn()
    planning.useSaveGoal.mockReturnValue({ mutate, isPending: false })

    renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'savings:goal.reactivate' }))

    expect(gate.checkActiveCount).toHaveBeenCalledWith('goals', 0)
    expect(mutate).not.toHaveBeenCalled()
  })

  it('counts only other active goals toward the pre-check', async () => {
    planning.goalsData = [goal('g1', 'paused'), goal('g2', 'active'), goal('g3', 'active')]
    const mutate = vi.fn()
    planning.useSaveGoal.mockReturnValue({ mutate, isPending: false })

    renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'savings:goal.reactivate' }))

    expect(gate.checkActiveCount).toHaveBeenCalledWith('goals', 2)
  })

  it('allows reactivation under the limit, calling save.mutate with status "active" and an onError wired to the gate', async () => {
    planning.goalsData = [goal('g1', 'paused')]
    const mutate = vi.fn()
    planning.useSaveGoal.mockReturnValue({ mutate, isPending: false })

    renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'savings:goal.reactivate' }))

    const [input, opts] = mutate.mock.calls[0]!
    expect(input).toMatchObject({ goalId: 'g1', status: 'active' })
    expect(typeof opts.onError).toBe('function')
  })

  it('a server-side rejection on reactivation opens the dialog via handleError', async () => {
    planning.goalsData = [goal('g1', 'paused')]
    const mutate = vi.fn()
    planning.useSaveGoal.mockReturnValue({ mutate, isPending: false })
    gate.handleError.mockReturnValue(true)

    renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'savings:goal.reactivate' }))

    const [, opts] = mutate.mock.calls[0]!
    const rejection = { code: 'MN001', message: 'entitlement_limit_exceeded' }
    opts.onError(rejection)
    await waitFor(() => expect(gate.handleError).toHaveBeenCalledWith(rejection))
  })

  it('pause and archive are unaffected by the gate', async () => {
    planning.goalsData = [goal('g1', 'active')]
    const mutate = vi.fn()
    planning.useSaveGoal.mockReturnValue({ mutate, isPending: false })

    renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'savings:goal.pause' }))

    expect(mutate).toHaveBeenCalledWith(expect.objectContaining({ goalId: 'g1', status: 'paused' }), undefined)
    expect(gate.checkActiveCount).not.toHaveBeenCalled()
  })
})

describe('GoalDetailPage — Premium 1.0 Gate 1b (targetPeriods derives from useProfileToday())', () => {
  it('the recommended-contribution projection changes when useProfileToday() resolves to a different day, proving targetPeriods derives from it, not the browser clock', () => {
    planning.goalsData = [{ ...goal('g1', 'active'), target_date: '2027-01-01', target_amount: '1200' }]

    planning.useProfileToday.mockReturnValue('2026-07-01') // 6 months out
    const { unmount } = render(
      <MemoryRouter initialEntries={['/app/plans/goals/g1']}>
        <GoalDetailPage />
      </MemoryRouter>,
    )
    const nearValue = screen.getByText('savings:goal.recommendedContribution').nextSibling?.textContent
    unmount()

    planning.useProfileToday.mockReturnValue('2026-12-01') // 1 month out
    render(
      <MemoryRouter initialEntries={['/app/plans/goals/g1']}>
        <GoalDetailPage />
      </MemoryRouter>,
    )
    const farValue = screen.getByText('savings:goal.recommendedContribution').nextSibling?.textContent

    expect(nearValue).toBeTruthy()
    expect(farValue).toBeTruthy()
    expect(nearValue).not.toBe(farValue)
    // Gate 34 — the stored target day renders localized, never raw ISO.
    expect(screen.getByText('Jan 1, 2027')).toBeVisible()
    expect(screen.queryByText('2027-01-01')).not.toBeInTheDocument()
  })
})
