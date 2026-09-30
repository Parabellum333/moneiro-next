import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expectNoA11yViolations } from '@/test/a11y'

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

const finance = vi.hoisted(() => ({
  role: 'owner' as 'owner' | 'admin' | 'member' | 'viewer' | null,
  roleError: false,
  roleLoading: false,
  categoriesError: false,
  categoriesLoading: false,
  accountsError: false,
  accountsLoading: false,
  refetch: vi.fn(),
}))
vi.mock('@/features/finance/useFinance', () => ({
  useCategories: () => ({
    data: [],
    isError: finance.categoriesError,
    isLoading: finance.categoriesLoading,
    isPending: finance.categoriesLoading,
    refetch: finance.refetch,
  }),
  useAccounts: () => ({
    data: [],
    isError: finance.accountsError,
    isLoading: finance.accountsLoading,
    isPending: finance.accountsLoading,
    refetch: finance.refetch,
  }),
  useHouseholdRole: () => ({
    data: finance.role,
    isError: finance.roleError,
    isLoading: finance.roleLoading,
    isPending: finance.roleLoading,
    refetch: finance.refetch,
  }),
}))

const mockUseProfileToday = vi.fn(() => '2026-06-16')
vi.mock('@/features/profile/useProfileToday', () => ({
  useProfileToday: () => mockUseProfileToday(),
}))

const planning = vi.hoisted(() => ({
  rulesData: [] as { id: string; status: string; kind: string; merchant: string | null; category_id: string | null; frequency: string; next_due_date: string | null; amount: string; currency: string }[],
  occurrencesData: [] as { id: string; rule_id: string; due_date: string; status: string }[],
  rulesError: false,
  rulesLoading: false,
  occurrencesError: false,
  occurrencesLoading: false,
  horizonError: false,
  horizonLoading: false,
  useSetRuleStatus: vi.fn(),
  ensureHorizonCalls: [] as Array<[number, string, boolean]>,
  refetch: vi.fn(),
}))
vi.mock('../usePlanning', () => ({
  useRecurringRules: () => ({ data: planning.rulesData, isLoading: planning.rulesLoading, isPending: planning.rulesLoading, isError: planning.rulesError, refetch: planning.refetch }),
  useOccurrences: () => ({ data: planning.occurrencesData, isLoading: planning.occurrencesLoading, isPending: planning.occurrencesLoading, isError: planning.occurrencesError, refetch: planning.refetch }),
  useEnsureHorizon: (days: number, today: string, enabled: boolean) => {
    planning.ensureHorizonCalls.push([days, today, enabled])
    return { isLoading: planning.horizonLoading, isError: planning.horizonError, refetch: planning.refetch }
  },
  useSetRuleStatus: planning.useSetRuleStatus,
  useArchiveRule: () => ({ mutate: vi.fn(), isPending: false }),
  useRestoreRule: () => ({ mutate: vi.fn(), isPending: false }),
  useMarkOccurrencePaid: () => ({ mutate: vi.fn(), isPending: false }),
  useMarkOccurrenceSkipped: () => ({ mutate: vi.fn(), isPending: false }),
  useRestoreOccurrence: () => ({ mutate: vi.fn() }),
  useCreateRule: () => ({ mutateAsync: vi.fn(), isError: false }),
  useUpdateRule: () => ({ mutateAsync: vi.fn(), isError: false }),
}))

// Track C, CI-A2 — detection is covered by its own suites; here it reports nothing.
vi.mock('../useRecurringDetection', () => ({
  useRecurringDetection: () => ({
    isLoading: false,
    isError: false,
    candidates: [],
    totals: [],
    truncated: false,
    dismiss: vi.fn(),
    retry: vi.fn(),
  }),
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
  planning.rulesError = false
  planning.rulesLoading = false
  planning.occurrencesError = false
  planning.occurrencesLoading = false
  planning.horizonError = false
  planning.horizonLoading = false
  planning.ensureHorizonCalls = []
  planning.useSetRuleStatus.mockReset().mockReturnValue({ mutate: vi.fn(), isPending: false })
  mockUseProfileToday.mockReset().mockReturnValue('2026-06-16')
  finance.role = 'owner'
  finance.roleError = false
  finance.roleLoading = false
  finance.categoriesError = false
  finance.categoriesLoading = false
  finance.accountsError = false
  finance.accountsLoading = false
  finance.refetch.mockReset()
  planning.refetch.mockReset()
})

describe('RecurringTab — Gate 20-b viewer controls and truthful query states', () => {
  it.each(['owner', 'viewer'] as const)('has no blocking a11y findings in the empty %s state', async (role) => {
    finance.role = role
    const { container } = render(<RecurringTab />)

    await expectNoA11yViolations(container, `planning:recurring-empty-${role}`)
  })

  it.each([
    ['owner', 'owner'],
    ['administrator', 'admin'],
    ['editing member', 'member'],
  ] as const)('keeps write controls for an %s', (_label, role) => {
    finance.role = role
    planning.rulesData = [activeRule('r1')]
    planning.occurrencesData = [{ id: 'o1', rule_id: 'r1', due_date: '2026-06-16', status: 'planned' }]

    render(<RecurringTab />)

    expect(screen.getByRole('button', { name: 'planning:recurring.addRule' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'common:edit' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'planning:recurring.suspend' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'planning:recurring.markPaid' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'planning:recurring.skip' })).toBeInTheDocument()
    expect(planning.ensureHorizonCalls.at(-1)).toEqual([62, '2026-06-16', true])
  })

  it('renders the same financial data read-only for a viewer and never enables occurrence generation', () => {
    finance.role = 'viewer'
    // Writer-only dependencies cannot turn an otherwise complete read-only
    // surface into an error state (and the real horizon query stays disabled).
    finance.accountsError = true
    planning.horizonError = true
    planning.rulesData = [activeRule('r1')]
    planning.occurrencesData = [{ id: 'o1', rule_id: 'r1', due_date: '2026-06-16', status: 'planned' }]

    const { container } = render(<RecurringTab />)

    expect(screen.getAllByText('Gym')).toHaveLength(2)
    expect(screen.getByText('planning:recurring.statusPlanned')).toBeInTheDocument()
    // Gate 34 — stored ISO days render localized, never raw (same regex contract as the e2e ISO sweeps).
    expect(screen.getByText('Jun 16, 2026')).toBeInTheDocument()
    expect(screen.getByText(/Aug 1, 2026/)).toBeInTheDocument()
    expect(container.textContent ?? '').not.toMatch(/\b\d{4}-\d{2}-\d{2}\b/)
    expect(screen.queryByRole('button', { name: 'planning:recurring.addRule' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'common:edit' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'planning:recurring.suspend' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'money:account.archive' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'planning:recurring.markPaid' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'planning:recurring.skip' })).not.toBeInTheDocument()
    expect(planning.ensureHorizonCalls.at(-1)).toEqual([62, '2026-06-16', false])
  })

  it.each([
    'rules',
    'occurrences',
    'accounts',
    'categories',
    'role',
    'horizon',
  ] as const)('shows a load error instead of partial or empty data when %s fails', (dependency) => {
    if (dependency === 'rules') planning.rulesError = true
    if (dependency === 'occurrences') planning.occurrencesError = true
    if (dependency === 'accounts') finance.accountsError = true
    if (dependency === 'categories') finance.categoriesError = true
    if (dependency === 'role') finance.roleError = true
    if (dependency === 'horizon') planning.horizonError = true

    render(<RecurringTab />)

    expect(screen.getByText('common:loadError')).toBeInTheDocument()
    expect(screen.queryByText('planning:recurring.empty')).not.toBeInTheDocument()
  })

  it('retries every dependency behind a failed writable surface', async () => {
    planning.rulesError = true
    render(<RecurringTab />)
    await userEvent.click(screen.getByRole('button', { name: 'common:retry' }))
    expect(planning.refetch).toHaveBeenCalledTimes(3)
    expect(finance.refetch).toHaveBeenCalledTimes(3)
  })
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
    expect(planning.ensureHorizonCalls[0]).toEqual([62, '2026-06-16', true])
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
