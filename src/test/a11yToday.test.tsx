import { describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import { renderWithProviders } from './render'
import { expectNoA11yViolations } from './a11y'
import type { AccountView, TransactionView } from '@/features/finance/model'

/**
 * Premium 1.0 Gate 4b — structural a11y for Today's normal (populated)
 * state, with synthetic data. Each card component embedded in Today has
 * its own tested behavior elsewhere (SafeToSpendCard, GoalsTodayCard) and
 * would need its own dedicated a11y surface if desired — not required by
 * this gate's minimum list, so both are stubbed here to keep this scan
 * scoped to Today's own header/net-worth/recent-list structure.
 */

const account: AccountView = {
  id: 'acc-1', name: 'Cont curent', type: 'checking', currency: 'RON', initial_balance: '0',
  institution: 'Bank', include_in_net_worth: true, is_liability: false,
  available_for_spending: true, is_archived: false, balance: '4250.0000', overdraft_limit: null,
}
const transaction: TransactionView = {
  id: 'txn-1', type: 'expense', status: 'cleared', source: 'manual', account_id: 'acc-1',
  category_id: null, amount: '125.5000', currency: 'RON', to_account_id: null, to_amount: null,
  to_currency: null, merchant: 'Kaufland', description: null, occurred_at: '2026-06-15',
  base_amount: '125.5000', is_archived: false,
}

vi.mock('@/features/profile/useProfile', () => ({
  useProfile: () => ({ data: { display_name: 'Ana', base_currency: 'RON' } }),
}))
vi.mock('@/features/finance/useFinance', () => ({
  useAccounts: () => ({ data: [account], isLoading: false, isPending: false }),
  useTransactions: () => ({ data: [transaction] }),
  useCategories: () => ({ data: [] }),
  // TransactionList (rendered for the "recent" list) needs this too.
  useArchiveTransaction: () => ({ mutate: vi.fn(), isPending: false }),
}))
vi.mock('@/features/planning/components/SafeToSpendCard', () => ({
  SafeToSpendCard: () => <div data-testid="safe-to-spend-stub" />,
}))
vi.mock('@/features/planning/components/GoalsTodayCard', () => ({
  GoalsTodayCard: () => <div data-testid="goals-today-stub" />,
}))

describe('a11y — Today (normal state, with synthetic data)', () => {
  it('renders the populated overview with no blocking a11y findings', async () => {
    const { TodayPage } = await import('@/features/today/TodayPage')
    const { container } = renderWithProviders(<TodayPage />)
    await waitFor(() => screen.getByTestId('safe-to-spend-stub'))
    // Real balance/greeting content rendered (not the onboarding branch).
    expect(screen.getByText('Kaufland')).toBeInTheDocument()
    await expectNoA11yViolations(container, 'page:Today')
  })
})
