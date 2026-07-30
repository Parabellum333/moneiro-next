import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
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
vi.mock('@/features/profile/useProfile', () => ({
  useProfile: () => ({ data: { base_currency: 'RON' } }),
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
