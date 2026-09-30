import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ToastProvider } from '@/components/ui'

// AddFlow uses the toast context (for the receipt flow); provide it in tests.
const wrapper = ({ children }: { children: ReactNode }) => (
  <ToastProvider dismissLabel="close">{children}</ToastProvider>
)

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}))

// Vary the mocked data per test via module-level state.
let mockRole: string | null = 'owner'
let mockAccounts: { id: string; name: string; type: string; currency: string; balance: string; is_archived: boolean; is_liability: boolean }[] = []
let mockGoals: { id: string; title: string; funding_mode: string; status: string; currency: string }[] = []

vi.mock('../useFinance', () => ({
  useAccounts: () => ({ data: mockAccounts }),
  useCategories: () => ({ data: [] }),
  useHouseholdRole: () => ({ data: mockRole }),
  useHousehold: () => ({ data: 'hh-test' }),
}))
vi.mock('@/features/planning/usePlanning', () => ({ useGoals: () => ({ data: mockGoals }) }))
vi.mock('@/features/profile/useProfile', () => ({ useProfile: () => ({ data: { base_currency: 'RON' } }) }))
// Child modals rendered but inert (avoid their hooks).
vi.mock('./TransactionFormModal', () => ({ TransactionFormModal: () => null }))
vi.mock('./TransferFormModal', () => ({ TransferFormModal: () => null }))
vi.mock('./AccountWizard', () => ({ AccountWizard: () => null }))
vi.mock('@/features/planning/components/GoalWizard', () => ({ GoalWizard: () => null }))
vi.mock('@/features/planning/components/GoalReserveModal', () => ({ GoalReserveModal: () => null }))
vi.mock('@/features/planning/components/RecordInterestModal', () => ({ RecordInterestModal: () => null }))

import { AddFlow } from './AddFlow'

const virtualGoal = { id: 'g1', title: 'Trip', funding_mode: 'virtual_reserve', status: 'active', currency: 'RON' }

describe('AddFlow (global add menu)', () => {
  beforeEach(() => { mockRole = 'owner'; mockAccounts = []; mockGoals = [] })

  it('shows the Money and Plans groups for a writable member', () => {
    render(<AddFlow open onClose={vi.fn()} />, { wrapper })
    expect(screen.getByRole('button', { name: 'money:add.transaction' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'money:add.goal' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'money:add.reserve' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'money:add.interest' })).toBeInTheDocument()
  })

  it('hides the plans (write) actions from a viewer', () => {
    mockRole = 'viewer'
    render(<AddFlow open onClose={vi.fn()} />, { wrapper })
    expect(screen.queryByRole('button', { name: 'money:add.goal' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'money:add.reserve' })).not.toBeInTheDocument()
  })

  it('offers receipt scanning only to a writer with an active account', () => {
    mockAccounts = [{
      id: 'a1',
      name: 'Card',
      type: 'checking',
      currency: 'RON',
      balance: '100',
      is_archived: false,
      is_liability: false,
    }]
    const { rerender } = render(<AddFlow open onClose={vi.fn()} />, { wrapper })
    expect(screen.getByRole('button', { name: 'money:add.scanReceipt' })).toBeVisible()

    mockRole = 'viewer'
    rerender(<AddFlow open onClose={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'money:add.scanReceipt' })).not.toBeInTheDocument()

    mockRole = null
    rerender(<AddFlow open onClose={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'money:add.scanReceipt' })).not.toBeInTheDocument()
  })

  it('offers a create-goal CTA when there is no virtual goal to reserve for', async () => {
    render(<AddFlow open onClose={vi.fn()} />, { wrapper })
    await userEvent.click(screen.getByRole('button', { name: 'money:add.reserve' }))
    expect(screen.getByText('money:add.noVirtualGoal')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'money:add.createGoalCta' })).toBeInTheDocument()
  })

  it('lists eligible virtual goals to reserve for', async () => {
    mockGoals = [virtualGoal]
    render(<AddFlow open onClose={vi.fn()} />, { wrapper })
    await userEvent.click(screen.getByRole('button', { name: 'money:add.reserve' }))
    expect(screen.getByRole('button', { name: 'Trip' })).toBeInTheDocument()
  })

  it('offers an add-savings CTA when there is no savings account', async () => {
    render(<AddFlow open onClose={vi.fn()} />, { wrapper })
    await userEvent.click(screen.getByRole('button', { name: 'money:add.interest' }))
    expect(screen.getByText('money:add.noSavings')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'money:add.addSavingsCta' })).toBeInTheDocument()
  })
})
