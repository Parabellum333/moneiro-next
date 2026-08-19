import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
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
// Premium 1.0 Gate 1b — this file lets `useProfileToday()` run for real (see
// the `../usePlanning` mock below), so `useProfile()` needs a deterministic
// `timezone` here too, or `useProfileToday()` would fall through to the real
// browser zone and make date-sensitive assertions depend on the host/CI
// machine's own timezone.
vi.mock('@/features/profile/useProfile', () => ({
  useProfile: () => ({ data: { base_currency: 'RON', timezone: 'UTC' } }),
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

describe('GoalWizard — Premium 1.0 Gate 1b (today from useProfileToday(), not the browser clock)', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('the recommended-contribution projection changes with the system date, proving targetPeriods derives from useProfileToday()', async () => {
    const renderWithDate = async (iso: string) => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      vi.setSystemTime(new Date(iso))
      const user = userEvent.setup({ delay: null })
      const { unmount } = render(<GoalWizard open onClose={vi.fn()} goal={null} />)
      await user.type(screen.getByLabelText('savings:goal.name'), 'New car')
      await user.type(screen.getByLabelText('savings:goal.target'), '1200')
      fireEvent.change(screen.getByLabelText('savings:goal.targetDate'), { target: { value: '2027-01-01' } })
      await user.click(screen.getByRole('button', { name: 'money:wizard.next' })) // goal → funding
      await user.selectOptions(screen.getByLabelText('savings:goal.dedicatedAccount'), 'acc-1')
      await user.click(screen.getByRole('button', { name: 'money:wizard.next' })) // funding → review
      const value = screen.getByText('savings:goal.recommendedContribution').nextSibling?.textContent
      unmount()
      vi.useRealTimers()
      return value
    }

    const sixMonthsOut = await renderWithDate('2026-07-01T12:00:00.000Z')
    const oneMonthOut = await renderWithDate('2026-12-01T12:00:00.000Z')

    expect(sixMonthsOut).toBeTruthy()
    expect(oneMonthOut).toBeTruthy()
    expect(sixMonthsOut).not.toBe(oneMonthOut)
  })

  it('stamps the optional initial reservation with useProfileToday(), not the browser day', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date('2026-11-30T23:30:00.000Z')) // UTC calendar day 2026-11-30
    const user = userEvent.setup({ delay: null })
    const reserveMutateAsync = vi.fn().mockResolvedValue('event-1')
    planning.useReserveFunds.mockReturnValue({ mutateAsync: reserveMutateAsync, isPending: false })
    planning.useSaveGoal.mockReturnValue({ mutateAsync: vi.fn().mockResolvedValue('goal-1'), isError: false, isPending: false })

    render(<GoalWizard open onClose={vi.fn()} goal={null} />)
    await user.type(screen.getByLabelText('savings:goal.name'), 'Rainy day')
    await user.type(screen.getByLabelText('savings:goal.target'), '500')
    await user.click(screen.getByRole('button', { name: 'money:wizard.next' })) // goal → funding
    await user.selectOptions(screen.getByLabelText('savings:goal.fundingMode'), 'virtual_reserve')
    await user.selectOptions(screen.getByLabelText('savings:goal.reserveFromAccount'), 'acc-1')
    await user.type(screen.getByLabelText('savings:goal.initialReserve'), '100')
    await user.click(screen.getByRole('button', { name: 'money:wizard.next' })) // funding → review
    await user.click(screen.getByRole('button', { name: 'common:save' }))

    await waitFor(() => expect(reserveMutateAsync).toHaveBeenCalledTimes(1))
    expect(reserveMutateAsync).toHaveBeenCalledWith(expect.objectContaining({ occurredAt: '2026-11-30' }))
  })
})


describe('GoalWizard — Premium 1.0 Gate 9b-e-d-b (emergency fund currency, F-9b-e-3)', () => {
  const legacyGoal = {
    id: 'g-legacy', household_id: 'h1', title: 'Old EF', goal_type: 'emergency_fund',
    currency: 'EUR', target_amount: '8000', target_date: null, priority: 'medium',
    funding_mode: 'virtual_reserve', linked_account_id: null, status: 'active',
    include_in_safe_to_spend: true, emergency_months: 6, note: null,
  } as const

  it('a non-emergency goal keeps a freely editable currency', () => {
    renderWizard()
    const field = screen.getByLabelText('money:account.currency') as HTMLInputElement
    expect(field.readOnly).toBe(false)
    expect(field.value).toBe('RON')
  })

  it('choosing an emergency fund adopts the household base currency and locks the field', async () => {
    const user = userEvent.setup()
    renderWizard()
    const field = screen.getByLabelText('money:account.currency') as HTMLInputElement
    fireEvent.change(field, { target: { value: 'EUR' } })
    expect(field.value).toBe('EUR')

    await user.selectOptions(screen.getByLabelText('savings:goal.type'), 'emergency_fund')
    expect((screen.getByLabelText('money:account.currency') as HTMLInputElement).value).toBe('RON')
    expect((screen.getByLabelText('money:account.currency') as HTMLInputElement).readOnly).toBe(true)
  })

  it('explains why the currency is fixed rather than just disabling it', async () => {
    const user = userEvent.setup()
    renderWizard()
    await user.selectOptions(screen.getByLabelText('savings:goal.type'), 'emergency_fund')
    expect(screen.getByText(/savings:goal\.emergencyCurrencyHint/)).toBeInTheDocument()
  })

  it('switching back to another type releases the currency field again', async () => {
    const user = userEvent.setup()
    renderWizard()
    await user.selectOptions(screen.getByLabelText('savings:goal.type'), 'emergency_fund')
    await user.selectOptions(screen.getByLabelText('savings:goal.type'), 'travel')
    expect((screen.getByLabelText('money:account.currency') as HTMLInputElement).readOnly).toBe(false)
  })

  it('saves a new emergency fund in the base currency', async () => {
    const mutateAsync = vi.fn().mockResolvedValue('goal-1')
    planning.useSaveGoal.mockReturnValue({ mutateAsync, isError: false, isPending: false })

    const user = userEvent.setup()
    renderWizard()
    await user.selectOptions(screen.getByLabelText('savings:goal.type'), 'emergency_fund')
    await walkToReview(user)
    await user.click(screen.getByRole('button', { name: 'common:save' }))

    await waitFor(() => expect(mutateAsync).toHaveBeenCalled())
    expect(mutateAsync.mock.calls[0]![0]).toMatchObject({
      goalType: 'emergency_fund', currency: 'RON',
    })
  })

  describe('a legacy goal that already predates the rule', () => {
    it('states the incompatibility instead of silently correcting it', async () => {
      const user = userEvent.setup()
      render(<GoalWizard open onClose={vi.fn()} goal={legacyGoal} />)
      expect(screen.getByText('savings:goal.emergencyCurrencyLegacyTitle')).toBeInTheDocument()
      expect(screen.getByText(/savings:goal\.emergencyCurrencyLegacyBody/)).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'money:wizard.next' }))
    })

    it('keeps its own currency — never rewritten to the base currency', () => {
      render(<GoalWizard open onClose={vi.fn()} goal={legacyGoal} />)
      expect((screen.getByLabelText('money:account.currency') as HTMLInputElement).value).toBe('EUR')
    })

    it('does not let the user make the mismatch worse', () => {
      render(<GoalWizard open onClose={vi.fn()} goal={legacyGoal} />)
      expect((screen.getByLabelText('money:account.currency') as HTMLInputElement).readOnly).toBe(true)
    })

    it('remains saveable, with the mismatched currency intact', async () => {
      const mutateAsync = vi.fn().mockResolvedValue('g-legacy')
      planning.useSaveGoal.mockReturnValue({ mutateAsync, isError: false, isPending: false })

      const user = userEvent.setup()
      render(<GoalWizard open onClose={vi.fn()} goal={legacyGoal} />)
      await user.click(screen.getByRole('button', { name: 'money:wizard.next' })) // goal -> funding
      await user.click(screen.getByRole('button', { name: 'money:wizard.next' })) // funding -> review
      await user.click(screen.getByRole('button', { name: 'common:save' }))

      // Mirrors the database trigger, which refuses only a NEW mismatch: this
      // save must go through, and it must not convert the goal.
      await waitFor(() => expect(mutateAsync).toHaveBeenCalled())
      expect(mutateAsync.mock.calls[0]![0]).toMatchObject({ currency: 'EUR' })
      expect(screen.queryByText('savings:goal.err.emergencyCurrency')).not.toBeInTheDocument()
    })
  })
})
