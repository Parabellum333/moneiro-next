import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

/**
 * Premium 1.0 Gate 6 — behavioral coverage for the BackLink/PageHeader
 * migration (this page had no prior test file). Focused on the migrated
 * controls' contract, not full page business logic (already covered by
 * this feature's other unit tests — accountDraft, money, etc.).
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}))

vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>()
  return {
    ...actual,
    useParams: () => ({ accountId: 'a1' }),
    useNavigate: () => vi.fn(),
  }
})

const finance = vi.hoisted(() => ({
  accountsData: [] as Record<string, unknown>[],
}))
const inertMutation = {
  mutateAsync: vi.fn(),
  mutate: vi.fn(),
  isPending: false,
  isError: false,
}
vi.mock('@/features/finance/useFinance', () => ({
  useAccounts: () => ({
    data: finance.accountsData,
    isLoading: false,
    isPending: false,
  }),
  useArchiveAccount: () => ({ mutate: vi.fn(), isPending: false }),
  useRestoreAccount: () => ({ mutate: vi.fn(), isPending: false }),
  useSavings: () => ({ data: [] }),
  // Gate 9b-d-a — the page resolves category labels for the ledger rows.
  useCategories: () => ({ data: [] }),
  // AccountEditModal (rendered inert/closed on this page) calls these
  // unconditionally — it has its own dedicated behavioral suite.
  useUpdateAccount: () => inertMutation,
  useUpdateAccountWithDebt: () => inertMutation,
  useUpdateAccountWithSavings: () => inertMutation,
}))
vi.mock('@/features/billing/usePlanLimitGate', () => ({
  usePlanLimitGate: () => ({
    checkActiveCount: () => true,
    handleError: () => false,
    dialogProps: null,
  }),
}))
// Gate 9b-d-a — the ledger read. Its own behaviour is covered by
// useLedger.test.tsx and ledgerService.test.ts; here it only has to exist so
// the container can render.
vi.mock('./useLedger', () => ({
  useAccountLedger: () => ({
    rows: [],
    loadedCount: 0,
    hasNextPage: false,
    isComplete: true,
    pageCount: 1,
    isLoading: false,
    isError: false,
    isNextPageError: false,
    isFetchingNextPage: false,
    fetchNextPage: vi.fn(),
  }),
}))

vi.mock('@/features/planning/usePlanning', () => ({
  useDebts: () => ({ data: [] }),
}))

import { AccountDetailPage } from './AccountDetailPage'

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/app/money/a1']}>
      <AccountDetailPage />
    </MemoryRouter>,
  )
}

describe('AccountDetailPage — BackLink (not-found branch)', () => {
  it('renders a real link back to Money with the correct destination and accessible name', () => {
    finance.accountsData = []
    renderPage()
    const link = screen.getByRole('link', { name: 'money:detail.back' })
    expect(link.tagName).toBe('A')
    // Gate 9a.1 — back lands on the accounts TAB, so the linear mobile flow
    // returns exactly where the row was, not on a default tab.
    expect(link).toHaveAttribute('href', '/app/money?tab=accounts')
  })

  it('is keyboard-focusable', () => {
    finance.accountsData = []
    renderPage()
    const link = screen.getByRole('link', { name: 'money:detail.back' })
    link.focus()
    expect(link).toHaveFocus()
  })
})

describe('AccountDetailPage — PageHeader (found branch)', () => {
  const account = {
    id: 'a1',
    name: 'Main checking',
    type: 'checking',
    currency: 'RON',
    initial_balance: '0',
    institution: 'Test Bank',
    include_in_net_worth: true,
    is_liability: false,
    available_for_spending: true,
    is_archived: false,
    balance: '1250.00',
    overdraft_limit: null,
  }

  it('renders exactly one h1 with the account name, plus the BackLink, no duplicate heading', () => {
    finance.accountsData = [account]
    renderPage()
    const headings = screen.getAllByRole('heading', { level: 1 })
    expect(headings).toHaveLength(1)
    expect(headings[0]).toHaveTextContent('Main checking')
    screen.getByRole('link', { name: 'money:detail.back' })
  })

  it('renders the edit action with a real accessible name (button, not a link)', () => {
    finance.accountsData = [account]
    renderPage()
    const edit = screen.getByRole('button', { name: 'common:edit' })
    expect(edit.tagName).toBe('BUTTON')
  })
})
