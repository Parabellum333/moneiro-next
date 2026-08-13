import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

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
  useCategories: () => ({ data: [] }),
}))
const mockUseProfile = vi.fn<() => { data: { base_currency: string; timezone: string } | undefined; isLoading: boolean }>(() => ({ data: { base_currency: 'RON', timezone: 'UTC' }, isLoading: false }))
vi.mock('@/features/profile/useProfile', () => ({
  useProfile: () => mockUseProfile(),
}))

const planning = vi.hoisted(() => ({
  periodsData: [] as { id: string; month: string; status: string }[],
  useCreatePeriod: vi.fn(),
  useArchivePeriod: vi.fn(() => ({ mutate: vi.fn() })),
  useUpsertAllocation: vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
}))
vi.mock('../usePlanning', () => ({
  useBudgetPeriods: () => ({ data: planning.periodsData, isLoading: false }),
  useBudgetProgress: () => ({ data: [] }),
  useCreatePeriod: planning.useCreatePeriod,
  useArchivePeriod: planning.useArchivePeriod,
  useUpsertAllocation: planning.useUpsertAllocation,
}))

import { BudgetTab } from './BudgetTab'

beforeEach(() => {
  gate.checkActiveCount.mockReset().mockReturnValue(true)
  gate.handleError.mockReset().mockReturnValue(false)
  gate.dialogProps = null
  planning.periodsData = []
  planning.useCreatePeriod.mockReset().mockReturnValue({ mutate: vi.fn(), isPending: false })
  mockUseProfile.mockReset().mockReturnValue({ data: { base_currency: 'RON', timezone: 'UTC' }, isLoading: false })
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
