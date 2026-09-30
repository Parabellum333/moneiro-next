import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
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

const mockUseProfileToday = vi.fn(() => '2026-06-16')
vi.mock('@/features/profile/useProfileToday', () => ({
  useProfileToday: () => mockUseProfileToday(),
}))

import type { RecurringRuleView } from '../model'
import { RecurringRuleFormModal } from './RecurringRuleFormModal'

const account: AccountView = {
  id: 'acc-1', name: 'Cash', type: 'cash', currency: 'RON', initial_balance: '0',
  institution: null, include_in_net_worth: true, is_liability: false,
  available_for_spending: true, is_archived: false, balance: '0', overdraft_limit: null,
}
const categories: CategoryView[] = []

function renderModal(rule: RecurringRuleView | null = null) {
  return render(
    <RecurringRuleFormModal open onClose={vi.fn()} accounts={[account]} categories={categories} rule={rule} />,
  )
}

const startDateField = () => screen.getByLabelText('common:startDate')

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
  mockUseProfileToday.mockReset().mockReturnValue('2026-06-16')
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

const existingRule: RecurringRuleView = {
  id: 'rule-1', household_id: 'h1', kind: 'expense', account_id: 'acc-1', category_id: null,
  amount: '50', currency: 'RON', to_account_id: null, to_amount: null, to_currency: null,
  merchant: 'Gym', description: null, frequency: 'monthly', start_date: '2025-01-10',
  end_date: null, next_due_date: '2026-08-01', status: 'active', goal_id: null,
  include_in_safe_to_spend: false,
}

describe('RecurringRuleFormModal — Premium 1.0 Gate 1d (new-rule startDate defaults from profile timezone)', () => {
  it('defaults startDate to the household reporting day for a new rule', () => {
    renderModal(null)
    expect(startDateField()).toHaveValue('2026-06-16')
  })

  it('the default startDate remains fully editable', () => {
    renderModal(null)
    fireEvent.change(startDateField(), { target: { value: '2020-03-15' } })
    expect(startDateField()).toHaveValue('2020-03-15')
  })

  it('self-corrects the untouched default once the profile finishes loading', async () => {
    mockUseProfileToday.mockReturnValue('2026-06-15')
    const { rerender } = render(
      <RecurringRuleFormModal open onClose={vi.fn()} accounts={[account]} categories={categories} rule={null} />,
    )
    expect(startDateField()).toHaveValue('2026-06-15')

    mockUseProfileToday.mockReturnValue('2026-06-16')
    rerender(
      <RecurringRuleFormModal open onClose={vi.fn()} accounts={[account]} categories={categories} rule={null} />,
    )
    await waitFor(() => expect(startDateField()).toHaveValue('2026-06-16'))
  })

  it('editing an existing rule keeps its own start_date, regardless of the profile timezone', () => {
    renderModal(existingRule)
    expect(startDateField()).toHaveValue('2025-01-10')
  })

  it('prefills a new rule from a detected subscription draft and keeps its start date', () => {
    render(
      <RecurringRuleFormModal
        open
        onClose={vi.fn()}
        accounts={[account]}
        categories={categories}
        rule={null}
        draft={{
          amount: '189.0000',
          accountId: 'acc-1',
          categoryId: null,
          merchant: 'Netflix',
          frequency: 'monthly',
          startDate: '2026-11-05',
        }}
      />,
    )
    expect(screen.getByLabelText('common:amount')).toHaveValue('189.0000')
    expect(startDateField()).toHaveValue('2026-11-05')
    expect(screen.getByDisplayValue('Netflix')).toBeInTheDocument()
  })
})
