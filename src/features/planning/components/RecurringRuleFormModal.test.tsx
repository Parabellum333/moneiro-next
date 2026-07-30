import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AccountView, CategoryView } from '@/features/finance/model'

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

const planning = vi.hoisted(() => ({
  rulesData: [] as { id: string; status: string }[],
  useCreateRule: vi.fn(),
  useUpdateRule: vi.fn(() => ({ mutateAsync: vi.fn(), isError: false })),
}))
vi.mock('../usePlanning', () => ({
  useRecurringRules: () => ({ data: planning.rulesData }),
  useCreateRule: planning.useCreateRule,
  useUpdateRule: planning.useUpdateRule,
}))

import { RecurringRuleFormModal } from './RecurringRuleFormModal'

const account: AccountView = {
  id: 'acc-1', name: 'Cash', type: 'cash', currency: 'RON', initial_balance: '0',
  institution: null, include_in_net_worth: true, is_liability: false,
  available_for_spending: true, is_archived: false, balance: '0', overdraft_limit: null,
}
const categories: CategoryView[] = []

function renderModal() {
  render(
    <RecurringRuleFormModal open onClose={vi.fn()} accounts={[account]} categories={categories} rule={null} />,
  )
}

async function fillAndSubmit(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('common:amount'), '50')
  await user.click(screen.getByRole('button', { name: 'common:save' }))
}

beforeEach(() => {
  gate.checkActiveCount.mockReset().mockReturnValue(true)
  gate.handleError.mockReset().mockReturnValue(false)
  gate.dialogProps = null
  planning.rulesData = []
  planning.useCreateRule.mockReset().mockReturnValue({ mutateAsync: vi.fn().mockResolvedValue(undefined), isError: false })
})

describe('RecurringRuleFormModal — entitlement limit gate (6A.3b, recurring rules create)', () => {
  it('client pre-check: blocks creating a new rule when at the Free limit', async () => {
    gate.checkActiveCount.mockReturnValue(false)
    const mutateAsync = vi.fn()
    planning.useCreateRule.mockReturnValue({ mutateAsync, isError: false })

    const user = userEvent.setup()
    renderModal()
    await fillAndSubmit(user)

    expect(gate.checkActiveCount).toHaveBeenCalledWith('recurring_rules', 0)
    expect(mutateAsync).not.toHaveBeenCalled()
  })

  it('counts only active rules toward the pre-check', async () => {
    planning.rulesData = [
      { id: 'r1', status: 'active' },
      { id: 'r2', status: 'suspended' },
      { id: 'r3', status: 'active' },
    ]
    const user = userEvent.setup()
    renderModal()
    await fillAndSubmit(user)

    expect(gate.checkActiveCount).toHaveBeenCalledWith('recurring_rules', 2)
  })

  it('server-side rejection opens the dialog even though the client pre-check allowed the action', async () => {
    const rejection = { code: 'MN001', message: 'entitlement_limit_exceeded' }
    const mutateAsync = vi.fn().mockRejectedValue(rejection)
    planning.useCreateRule.mockReturnValue({ mutateAsync, isError: false })
    gate.handleError.mockReturnValue(true)

    const user = userEvent.setup()
    renderModal()
    await fillAndSubmit(user)

    await waitFor(() => expect(gate.handleError).toHaveBeenCalledWith(rejection))
  })

  it('an unrelated mutation error keeps using the existing generic error handling', async () => {
    const mutateAsync = vi.fn().mockRejectedValue(new Error('network down'))
    planning.useCreateRule.mockReturnValue({ mutateAsync, isError: true })
    gate.handleError.mockReturnValue(false)

    const user = userEvent.setup()
    renderModal()
    await fillAndSubmit(user)

    await waitFor(() => expect(gate.handleError).toHaveBeenCalled())
    expect(screen.queryByTestId('plan-limit-dialog')).not.toBeInTheDocument()
    expect(screen.getByText('common:saveError')).toBeInTheDocument()
  })
})
