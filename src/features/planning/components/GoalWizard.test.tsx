import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AccountView } from '@/features/finance/model'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, opts?: Record<string, unknown>) => (opts ? `${k}:${JSON.stringify(opts)}` : k), i18n: { language: 'en' } }),
}))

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
  useAccounts: () => ({ data: [account] }),
}))
vi.mock('@/features/profile/useProfile', () => ({
  useProfile: () => ({ data: { base_currency: 'RON' } }),
}))

const planning = vi.hoisted(() => ({
  goalsData: [] as { id: string; status: string }[],
  useSaveGoal: vi.fn(),
  useReserveFunds: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false })),
}))
vi.mock('../usePlanning', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../usePlanning')>()
  return {
    ...actual,
    useGoals: () => ({ data: planning.goalsData }),
    useSaveGoal: planning.useSaveGoal,
    useReserveFunds: planning.useReserveFunds,
  }
})

import { GoalWizard } from './GoalWizard'

const account: AccountView = {
  id: 'acc-1', name: 'Cash', type: 'cash', currency: 'RON', initial_balance: '0',
  institution: null, include_in_net_worth: true, is_liability: false,
  available_for_spending: true, is_archived: false, balance: '0', overdraft_limit: null,
}

function renderWizard() {
  render(<GoalWizard open onClose={vi.fn()} goal={null} />)
}

async function walkToReview(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('savings:goal.name'), 'New car')
  await user.type(screen.getByLabelText('savings:goal.target'), '1000')
  await user.click(screen.getByRole('button', { name: 'money:wizard.next' })) // goal → funding
  await user.selectOptions(screen.getByLabelText('savings:goal.dedicatedAccount'), 'acc-1')
  await user.click(screen.getByRole('button', { name: 'money:wizard.next' })) // funding → review
}

beforeEach(() => {
  gate.checkActiveCount.mockReset().mockReturnValue(true)
  gate.handleError.mockReset().mockReturnValue(false)
  gate.dialogProps = null
  planning.goalsData = []
  planning.useSaveGoal.mockReset().mockReturnValue({ mutateAsync: vi.fn().mockResolvedValue('goal-1'), isError: false, isPending: false })
})

describe('GoalWizard — entitlement limit gate (6A.3b, goals create)', () => {
  it('client pre-check: blocks creating a new goal when at the Free limit', async () => {
    gate.checkActiveCount.mockReturnValue(false)
    const mutateAsync = vi.fn()
    planning.useSaveGoal.mockReturnValue({ mutateAsync, isError: false, isPending: false })

    const user = userEvent.setup()
    renderWizard()
    await walkToReview(user)
    await user.click(screen.getByRole('button', { name: 'common:save' }))

    expect(gate.checkActiveCount).toHaveBeenCalledWith('goals', 0)
    expect(mutateAsync).not.toHaveBeenCalled()
  })

  it('counts only active goals toward the pre-check', async () => {
    planning.goalsData = [
      { id: 'g1', status: 'active' },
      { id: 'g2', status: 'archived' },
      { id: 'g3', status: 'active' },
    ]
    const user = userEvent.setup()
    renderWizard()
    await walkToReview(user)
    await user.click(screen.getByRole('button', { name: 'common:save' }))

    expect(gate.checkActiveCount).toHaveBeenCalledWith('goals', 2)
  })

  it('server-side rejection opens the dialog even though the client pre-check allowed the action', async () => {
    const rejection = { code: 'MN001', message: 'entitlement_limit_exceeded' }
    const mutateAsync = vi.fn().mockRejectedValue(rejection)
    planning.useSaveGoal.mockReturnValue({ mutateAsync, isError: false, isPending: false })
    gate.handleError.mockReturnValue(true)

    const user = userEvent.setup()
    renderWizard()
    await walkToReview(user)
    await user.click(screen.getByRole('button', { name: 'common:save' }))

    await waitFor(() => expect(gate.handleError).toHaveBeenCalledWith(rejection))
  })

  it('an unrelated save error keeps using the existing generic error handling', async () => {
    const mutateAsync = vi.fn().mockRejectedValue(new Error('network down'))
    planning.useSaveGoal.mockReturnValue({ mutateAsync, isError: true, isPending: false })
    gate.handleError.mockReturnValue(false)

    const user = userEvent.setup()
    renderWizard()
    await walkToReview(user)
    await user.click(screen.getByRole('button', { name: 'common:save' }))

    await waitFor(() => expect(gate.handleError).toHaveBeenCalled())
    expect(screen.queryByTestId('plan-limit-dialog')).not.toBeInTheDocument()
    expect(screen.getByText('common:saveError')).toBeInTheDocument()
  })

  it('editing an existing goal never triggers the active-count pre-check', async () => {
    const mutateAsync = vi.fn().mockResolvedValue('goal-1')
    planning.useSaveGoal.mockReturnValue({ mutateAsync, isError: false, isPending: false })
    const existingGoal = {
      id: 'g1', household_id: 'h1', title: 'Existing', goal_type: 'other', currency: 'RON',
      target_amount: '500', target_date: null, priority: 'medium', funding_mode: 'dedicated_account',
      linked_account_id: 'acc-1', status: 'active', include_in_safe_to_spend: true, emergency_months: null, note: null,
    } as const

    const user = userEvent.setup()
    render(<GoalWizard open onClose={vi.fn()} goal={existingGoal} />)
    await user.click(screen.getByRole('button', { name: 'money:wizard.next' })) // goal → funding
    await user.click(screen.getByRole('button', { name: 'money:wizard.next' })) // funding → review
    await user.click(screen.getByRole('button', { name: 'common:save' }))

    expect(gate.checkActiveCount).not.toHaveBeenCalled()
    expect(mutateAsync).toHaveBeenCalled()
  })
})
