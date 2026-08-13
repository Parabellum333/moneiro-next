import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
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
  useCategories: () => ({ data: [] }),
  useAccounts: () => ({ data: [] }),
}))

const mockUseProfileToday = vi.fn(() => '2026-06-16')
vi.mock('@/features/profile/useProfileToday', () => ({
  useProfileToday: () => mockUseProfileToday(),
}))

const planning = vi.hoisted(() => ({
  rulesData: [] as { id: string; status: string; kind: string; merchant: string | null; category_id: string | null; frequency: string; next_due_date: string | null; amount: string; currency: string }[],
  occurrencesData: [] as { id: string; rule_id: string; due_date: string; status: string }[],
  useSetRuleStatus: vi.fn(),
  ensureHorizonCalls: [] as Array<[number, string]>,
}))
vi.mock('../usePlanning', () => ({
  useRecurringRules: () => ({ data: planning.rulesData, isLoading: false, isPending: false, isError: false }),
  useOccurrences: () => ({ data: planning.occurrencesData }),
  useEnsureHorizon: (days: number, today: string) => {
    planning.ensureHorizonCalls.push([days, today])
    return {}
  },
  useSetRuleStatus: planning.useSetRuleStatus,
  useMarkOccurrencePaid: () => ({ mutate: vi.fn(), isPending: false }),
  useMarkOccurrenceSkipped: () => ({ mutate: vi.fn(), isPending: false }),
  useRestoreOccurrence: () => ({ mutate: vi.fn() }),
  useCreateRule: () => ({ mutateAsync: vi.fn(), isError: false }),
  useUpdateRule: () => ({ mutateAsync: vi.fn(), isError: false }),
}))

import { RecurringTab } from './RecurringTab'

function suspendedRule(id: string) {
  return {
    id, status: 'suspended', kind: 'expense', merchant: 'Gym', category_id: null,
    frequency: 'monthly', next_due_date: '2026-08-01', amount: '50', currency: 'RON',
  }
}
function activeRule(id: string) {
  return { ...suspendedRule(id), status: 'active' }
}

beforeEach(() => {
  gate.checkActiveCount.mockReset().mockReturnValue(true)
  gate.handleError.mockReset().mockReturnValue(false)
  gate.dialogProps = null
  planning.rulesData = []
  planning.occurrencesData = []
  planning.ensureHorizonCalls = []
  planning.useSetRuleStatus.mockReset().mockReturnValue({ mutate: vi.fn(), isPending: false })
  mockUseProfileToday.mockReset().mockReturnValue('2026-06-16')
})

describe('RecurringTab — entitlement limit gate (6A.3b, recurring rules reactivate)', () => {
  it('reactivation is gated exactly like creation: client pre-check blocks it at the Free limit', async () => {
    planning.rulesData = [suspendedRule('r1')]
    gate.checkActiveCount.mockReturnValue(false)
    const mutate = vi.fn()
    planning.useSetRuleStatus.mockReturnValue({ mutate, isPending: false })

    render(<RecurringTab />)
    await userEvent.click(screen.getByRole('button', { name: 'planning:recurring.reactivate' }))

    expect(gate.checkActiveCount).toHaveBeenCalledWith('recurring_rules', 0)
    expect(mutate).not.toHaveBeenCalled()
  })

  it('counts only other active rules (not the one being reactivated) toward the pre-check', async () => {
    planning.rulesData = [activeRule('r1'), activeRule('r2'), suspendedRule('r3')]
    const mutate = vi.fn()
    planning.useSetRuleStatus.mockReturnValue({ mutate, isPending: false })

    render(<RecurringTab />)
    await userEvent.click(screen.getByRole('button', { name: 'planning:recurring.reactivate' }))

    expect(gate.checkActiveCount).toHaveBeenCalledWith('recurring_rules', 2)
  })

  it('allows reactivation under the limit and wires onError to the gate', async () => {
    planning.rulesData = [suspendedRule('r1')]
    const mutate = vi.fn()
    planning.useSetRuleStatus.mockReturnValue({ mutate, isPending: false })

    render(<RecurringTab />)
    await userEvent.click(screen.getByRole('button', { name: 'planning:recurring.reactivate' }))

    expect(mutate).toHaveBeenCalledWith({ id: 'r1', status: 'active' }, expect.objectContaining({ onError: expect.any(Function) }))
  })

  it('a server-side rejection on reactivation opens the dialog via handleError', async () => {
    planning.rulesData = [suspendedRule('r1')]
    const mutate = vi.fn()
    planning.useSetRuleStatus.mockReturnValue({ mutate, isPending: false })
    gate.handleError.mockReturnValue(true)

    render(<RecurringTab />)
    await userEvent.click(screen.getByRole('button', { name: 'planning:recurring.reactivate' }))

    const [, opts] = mutate.mock.calls[0]!
    const rejection = { code: 'MN001', message: 'entitlement_limit_exceeded' }
    opts.onError(rejection)
    await waitFor(() => expect(gate.handleError).toHaveBeenCalledWith(rejection))
  })

  it('suspend and archive actions are unaffected by the gate (never call checkActiveCount/handleError)', async () => {
    planning.rulesData = [activeRule('r1')]
    const mutate = vi.fn()
    planning.useSetRuleStatus.mockReturnValue({ mutate, isPending: false })

    render(<RecurringTab />)
    await userEvent.click(screen.getByRole('button', { name: 'planning:recurring.suspend' }))

    expect(mutate).toHaveBeenCalledWith({ id: 'r1', status: 'suspended' })
    expect(gate.checkActiveCount).not.toHaveBeenCalled()
  })
})

describe('RecurringTab — Premium 1.0 Gate 1d (occurrence classification uses the same "today" as Safe-to-Spend)', () => {
  it('passes the profile-timezone "today" to useEnsureHorizon — never a second, independent computation', () => {
    mockUseProfileToday.mockReturnValue('2026-06-16')
    render(<RecurringTab />)

    expect(planning.ensureHorizonCalls).toHaveLength(1)
    expect(planning.ensureHorizonCalls[0]).toEqual([62, '2026-06-16'])
  })

  it('a planned occurrence due exactly on "today" (from useProfileToday()) is classified as planned, not overdue', () => {
    mockUseProfileToday.mockReturnValue('2026-06-16')
    planning.rulesData = [activeRule('r1')]
    planning.occurrencesData = [{ id: 'o1', rule_id: 'r1', due_date: '2026-06-16', status: 'planned' }]

    render(<RecurringTab />)

    expect(screen.getByText('planning:recurring.statusPlanned')).toBeInTheDocument()
    expect(screen.queryByText('planning:recurring.statusOverdue')).not.toBeInTheDocument()
  })

  it('the exact same occurrence becomes overdue once "today" (household day) moves past its due date — proving the classification follows the profile day, not a fixed/browser day', () => {
    mockUseProfileToday.mockReturnValue('2026-06-17')
    planning.rulesData = [activeRule('r1')]
    planning.occurrencesData = [{ id: 'o1', rule_id: 'r1', due_date: '2026-06-16', status: 'planned' }]

    render(<RecurringTab />)

    expect(screen.getByText('planning:recurring.statusOverdue')).toBeInTheDocument()
  })
})
