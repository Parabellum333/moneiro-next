import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AccountView } from '@/features/finance/model'
import type { SavingsGoalView } from '../model'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}))

vi.mock('@/features/finance/useFinance', () => ({
  useAccounts: () => ({ data: [source, dedicated] }),
}))

const createMutateAsync = vi.fn().mockResolvedValue('rule-1')
vi.mock('../usePlanning', () => ({
  useCreateRule: () => ({ mutateAsync: createMutateAsync, isPending: false }),
}))

const mockUseProfileToday = vi.fn(() => '2026-07-10')
vi.mock('@/features/profile/useProfileToday', () => ({
  useProfileToday: () => mockUseProfileToday(),
}))

import { ContributionPlanModal } from './ContributionPlanModal'

const source: AccountView = {
  id: 'src-1', name: 'Checking', type: 'checking', currency: 'RON', initial_balance: '0',
  institution: null, include_in_net_worth: true, is_liability: false,
  available_for_spending: true, is_archived: false, balance: '500', overdraft_limit: null,
}
const dedicated: AccountView = {
  id: 'ded-1', name: 'House fund', type: 'savings', currency: 'RON', initial_balance: '0',
  institution: null, include_in_net_worth: true, is_liability: false,
  available_for_spending: true, is_archived: false, balance: '0', overdraft_limit: null,
}
const goal = {
  id: 'g1', currency: 'RON', linked_account_id: 'ded-1', title: 'House',
} as SavingsGoalView

describe('ContributionPlanModal — Premium 1.0 Gate 1b', () => {
  beforeEach(() => {
    createMutateAsync.mockClear()
    mockUseProfileToday.mockReset().mockReturnValue('2026-07-10')
  })

  it('defaults startDate to useProfileToday() (the household\'s own reporting day), not a fixed/browser value', () => {
    mockUseProfileToday.mockReturnValue('2026-11-30')
    render(<ContributionPlanModal open onClose={vi.fn()} goal={goal} />)
    expect(screen.getByLabelText('savings:contrib.startDate')).toHaveValue('2026-11-30')
  })

  it('the default startDate can still be edited by the user', async () => {
    render(<ContributionPlanModal open onClose={vi.fn()} goal={goal} />)
    const input = screen.getByLabelText('savings:contrib.startDate')
    expect(input).toHaveValue('2026-07-10')
    fireEvent.change(input, { target: { value: '2026-08-01' } })
    expect(input).toHaveValue('2026-08-01')
  })

  it('the create payload uses the profile-derived startDate, and every other field is unchanged', async () => {
    mockUseProfileToday.mockReturnValue('2026-11-30')
    render(<ContributionPlanModal open onClose={vi.fn()} goal={goal} />)
    await userEvent.selectOptions(screen.getByLabelText('savings:contrib.source'), 'src-1')
    fireEvent.change(screen.getByLabelText('savings:goal.amount'), { target: { value: '75' } })
    await userEvent.click(screen.getByRole('button', { name: 'common:save' }))

    await waitFor(() => expect(createMutateAsync).toHaveBeenCalledTimes(1))
    expect(createMutateAsync).toHaveBeenCalledWith({
      kind: 'transfer',
      accountId: 'src-1',
      categoryId: null,
      amount: '75',
      currency: 'RON',
      toAccountId: 'ded-1',
      toAmount: '75',
      toCurrency: 'RON',
      merchant: null,
      description: 'House',
      frequency: 'monthly',
      startDate: '2026-11-30',
      endDate: null,
      goalId: 'g1',
      includeInSafeToSpend: true,
    })
  })
})
