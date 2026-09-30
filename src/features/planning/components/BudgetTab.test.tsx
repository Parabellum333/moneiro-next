import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expectNoA11yViolations } from '@/test/a11y'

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

const finance = vi.hoisted(() => ({
  role: 'owner' as 'owner' | 'admin' | 'member' | 'viewer' | null,
  roleError: false,
  roleLoading: false,
  categoriesError: false,
  categoriesLoading: false,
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
  useHouseholdRole: () => ({
    data: finance.role,
    isError: finance.roleError,
    isLoading: finance.roleLoading,
    isPending: finance.roleLoading,
    refetch: finance.refetch,
  }),
}))
type ProfileQuery = {
  data: { base_currency: string; timezone: string } | undefined
  isLoading: boolean
  isPending?: boolean
  isError?: boolean
}
const mockUseProfile = vi.fn<() => ProfileQuery>(() => ({ data: { base_currency: 'RON', timezone: 'UTC' }, isLoading: false, isPending: false, isError: false }))
vi.mock('@/features/profile/useProfile', () => ({
  useProfile: () => mockUseProfile(),
}))

const planning = vi.hoisted(() => ({
  periodsData: [] as { id: string; month: string; status: string }[],
  periodsError: false,
  periodsLoading: false,
  progressData: [] as { allocation_id: string; category_id: string; planned: string; spent_cleared: string; spent_pending: string; remaining: string; unconverted_count: number }[],
  progressError: false,
  progressLoading: false,
  useCreatePeriod: vi.fn(),
  useArchivePeriod: vi.fn(() => ({ mutate: vi.fn() })),
  useUpsertAllocation: vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
  refetch: vi.fn(),
}))
vi.mock('../usePlanning', () => ({
  useBudgetPeriods: () => ({ data: planning.periodsData, isLoading: planning.periodsLoading, isPending: planning.periodsLoading, isError: planning.periodsError, refetch: planning.refetch }),
  useBudgetProgress: () => ({ data: planning.progressData, isLoading: planning.progressLoading, isPending: planning.progressLoading, isError: planning.progressError, refetch: planning.refetch }),
  useCreatePeriod: planning.useCreatePeriod,
  useArchivePeriod: planning.useArchivePeriod,
  useRestorePeriod: () => ({ mutate: vi.fn(), isPending: false }),
  useUpsertAllocation: planning.useUpsertAllocation,
}))

import { BudgetTab } from './BudgetTab'

beforeEach(() => {
  gate.checkActiveCount.mockReset().mockReturnValue(true)
  gate.handleError.mockReset().mockReturnValue(false)
  gate.dialogProps = null
  planning.periodsData = []
  planning.periodsError = false
  planning.periodsLoading = false
  planning.progressData = []
  planning.progressError = false
  planning.progressLoading = false
  planning.useCreatePeriod.mockReset().mockReturnValue({ mutate: vi.fn(), isPending: false })
  mockUseProfile.mockReset().mockReturnValue({ data: { base_currency: 'RON', timezone: 'UTC' }, isLoading: false, isPending: false, isError: false })
  finance.role = 'owner'
  finance.roleError = false
  finance.roleLoading = false
  finance.categoriesError = false
  finance.categoriesLoading = false
  finance.refetch.mockReset()
  planning.refetch.mockReset()
})

describe('BudgetTab — Gate 20-b viewer controls and truthful query states', () => {
  const currentUtcMonth = () => new Date().toISOString().slice(0, 7)

  const setActiveBudget = () => {
    planning.periodsData = [{ id: 'p1', month: `${currentUtcMonth()}-01`, status: 'active' }]
    planning.progressData = [{
      allocation_id: 'a1',
      category_id: 'c1',
      planned: '100.0000',
      spent_cleared: '25.0000',
      spent_pending: '5.0000',
      remaining: '70.0000',
      unconverted_count: 0,
    }]
  }

  it.each(['owner', 'viewer'] as const)('has no blocking a11y findings in the empty %s state', async (role) => {
    finance.role = role
    const { container } = render(<BudgetTab />)

    await expectNoA11yViolations(container, `planning:budget-empty-${role}`)
  })

  it.each([
    ['owner', 'owner'],
    ['administrator', 'admin'],
    ['editing member', 'member'],
  ] as const)('keeps period and allocation controls for an %s', (_label, role) => {
    finance.role = role
    setActiveBudget()

    render(<BudgetTab />)

    expect(screen.getByRole('button', { name: 'planning:budget.addCategory' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'planning:budget.archivePeriod' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'c1' })).toBeInTheDocument()
  })

  it('renders allocations and totals read-only for a viewer', () => {
    finance.role = 'viewer'
    setActiveBudget()

    render(<BudgetTab />)

    expect(screen.getByText('c1')).toBeInTheDocument()
    expect(screen.getByText(/planning:budget.totalAllocated/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'planning:budget.addCategory' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'planning:budget.archivePeriod' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'c1' })).not.toBeInTheDocument()
  })

  it('does not offer period creation to a viewer when the month is empty', () => {
    finance.role = 'viewer'
    render(<BudgetTab />)

    expect(screen.getByText('planning:budget.noPeriod')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'planning:budget.createPeriod' })).not.toBeInTheDocument()
  })

  it.each([
    'periods',
    'categories',
    'profile',
    'role',
    'progress',
  ] as const)('shows a load error instead of partial or empty budget data when %s fails', (dependency) => {
    if (dependency === 'periods') planning.periodsError = true
    if (dependency === 'categories') finance.categoriesError = true
    if (dependency === 'profile') mockUseProfile.mockReturnValue({ data: undefined, isLoading: false, isPending: false, isError: true })
    if (dependency === 'role') finance.roleError = true
    if (dependency === 'progress') {
      setActiveBudget()
      planning.progressError = true
    }

    render(<BudgetTab />)

    expect(screen.getByText('common:loadError')).toBeInTheDocument()
    expect(screen.queryByText('planning:budget.noPeriod')).not.toBeInTheDocument()
  })

  it('offers a retry that refetches every failed budget dependency', async () => {
    planning.periodsError = true
    const profileRefetch = vi.fn()
    mockUseProfile.mockReturnValue({
      data: { base_currency: 'RON', timezone: 'UTC' },
      isLoading: false,
      isPending: false,
      isError: false,
      refetch: profileRefetch,
    } as ProfileQuery & { refetch: () => void })
    render(<BudgetTab />)
    await userEvent.click(screen.getByRole('button', { name: 'common:retry' }))
    expect(planning.refetch).toHaveBeenCalledOnce()
    expect(finance.refetch).toHaveBeenCalledTimes(2)
    expect(profileRefetch).toHaveBeenCalledOnce()
  })
})

describe('BudgetTab — entitlement limit gate (6A.3b, budgets)', () => {
  it('client pre-check: blocks creating a new period when at the Free limit', async () => {
    gate.checkActiveCount.mockReturnValue(false)
    const mutate = vi.fn()
    planning.useCreatePeriod.mockReturnValue({ mutate, isPending: false })

    render(<BudgetTab />)
    await userEvent.click(screen.getByRole('button', { name: 'planning:budget.createPeriod' }))

    expect(gate.checkActiveCount).toHaveBeenCalledWith('budgets', 0)
    expect(mutate).not.toHaveBeenCalled()
  })

  it('counts only active periods toward the pre-check', async () => {
    planning.periodsData = [
      { id: 'p1', month: '2026-06-01', status: 'active' },
      { id: 'p2', month: '2026-05-01', status: 'archived' },
    ]
    const mutate = vi.fn()
    planning.useCreatePeriod.mockReturnValue({ mutate, isPending: false })

    render(<BudgetTab />)
    await userEvent.click(screen.getByRole('button', { name: 'planning:budget.createPeriod' }))

    expect(gate.checkActiveCount).toHaveBeenCalledWith('budgets', 1)
  })

  it('allows creation and wires onError to the gate when under the limit', async () => {
    const mutate = vi.fn()
    planning.useCreatePeriod.mockReturnValue({ mutate, isPending: false })

    render(<BudgetTab />)
    await userEvent.click(screen.getByRole('button', { name: 'planning:budget.createPeriod' }))

    expect(mutate).toHaveBeenCalledTimes(1)
    const [input, opts] = mutate.mock.calls[0]!
    expect(input).toMatchObject({ baseCurrency: 'RON' })
    expect(typeof opts.onError).toBe('function')
  })

  it('a server-side rejection (via mutate onError) opens the dialog through handleError', async () => {
    const mutate = vi.fn()
    planning.useCreatePeriod.mockReturnValue({ mutate, isPending: false })
    gate.handleError.mockReturnValue(true)

    render(<BudgetTab />)
    await userEvent.click(screen.getByRole('button', { name: 'planning:budget.createPeriod' }))

    const [, opts] = mutate.mock.calls[0]!
    const rejection = { code: 'MN001', message: 'entitlement_limit_exceeded' }
    opts.onError(rejection)

    expect(gate.handleError).toHaveBeenCalledWith(rejection)
  })

  it('an unrelated mutation error keeps using handleError\'s false path (no crash, no dialog)', async () => {
    const mutate = vi.fn()
    planning.useCreatePeriod.mockReturnValue({ mutate, isPending: false })
    gate.handleError.mockReturnValue(false)

    render(<BudgetTab />)
    await userEvent.click(screen.getByRole('button', { name: 'planning:budget.createPeriod' }))

    const [, opts] = mutate.mock.calls[0]!
    expect(() => opts.onError(new Error('network down'))).not.toThrow()
    expect(gate.handleError).toHaveBeenCalled()
  })
})

const monthInput = () => screen.getByLabelText('planning:budget.month')

describe('BudgetTab — Premium 1.0 Gate 1d (default month from profile timezone)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('defaults the month input to the household reporting month, not the raw UTC month, across a year boundary', () => {
    // 23:30 UTC on 2025-12-31 is already 2026-01-01 in a positive-offset
    // household zone — a year boundary, not just a day boundary.
    vi.setSystemTime(new Date('2025-12-31T23:30:00.000Z'))
    mockUseProfile.mockReturnValue({ data: { base_currency: 'RON', timezone: 'Pacific/Kiritimati' }, isLoading: false })

    render(<BudgetTab />)
    expect(monthInput()).toHaveValue('2026-01')
  })

  it('manual month navigation is preserved and never overwritten by the profile default', () => {
    vi.setSystemTime(new Date('2026-06-15T11:00:00.000Z'))
    mockUseProfile.mockReturnValue({ data: { base_currency: 'RON', timezone: 'UTC' }, isLoading: false })

    render(<BudgetTab />)
    expect(monthInput()).toHaveValue('2026-06')
    fireEvent.change(monthInput(), { target: { value: '2025-01' } })
    expect(monthInput()).toHaveValue('2025-01')
  })

  it('once the user has navigated to another month, a later profile resolution never snaps it back', async () => {
    vi.setSystemTime(new Date('2026-06-15T11:00:00.000Z'))
    mockUseProfile.mockReturnValue({ data: undefined, isLoading: true })

    const { rerender } = render(<BudgetTab />)
    fireEvent.change(monthInput(), { target: { value: '2025-01' } })
    expect(monthInput()).toHaveValue('2025-01')

    mockUseProfile.mockReturnValue({ data: { base_currency: 'RON', timezone: 'Pacific/Kiritimati' }, isLoading: false })
    rerender(<BudgetTab />)
    await waitFor(() => expect(monthInput()).toHaveValue('2025-01'))
  })
})
