import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import type { ProfileRow } from '@/lib/supabase/database.types'
import type { AccountView } from '@/features/finance/model'
import i18n from '@/i18n'
import { renderWithProviders } from '@/test/render'

/**
 * Gate 12-b — these containers now read the display mode. Advanced is the
 * product exactly as it shipped before this gate, so mocking it here keeps
 * every assertion in this file measuring what it always measured. The mode's
 * own behaviour is covered in `src/features/displayMode/`.
 */
vi.mock('@/features/displayMode/useDisplayMode', () => ({
  useDisplayMode: () => ({
    mode: 'advanced' as const,
    isSimple: false,
    isAdvanced: true,
    setMode: vi.fn(),
    isVisible: () => true,
    isPending: false,
    error: null,
  }),
}))


/**
 * Premium 1.0 Gate 8a — the Today CONTAINER: which branch it picks, and what
 * it hands to the (separately, exhaustively tested) `TodayDashboard` view.
 */

const holder = vi.hoisted(() => ({
  profile: undefined as ProfileRow | undefined,
  accounts: { data: [] as AccountView[] | undefined, isLoading: false, isPending: false, isError: false },
  // Gate 9b-e-f-b — the bounded 6+1 read, mocked at the hook boundary. The
  // container no longer calls `useTransactions()` at all.
  recent: { items: [] as unknown[], hasMore: false, isLoading: false, isError: false },
}))

vi.mock('@/features/profile/useProfile', () => ({
  useProfile: () => ({ data: holder.profile }),
}))
vi.mock('@/features/profile/useProfileToday', () => ({
  useProfileToday: () => '2026-08-18',
}))
vi.mock('@/features/finance/useFinance', () => ({
  useAccounts: () => holder.accounts,
  useCategories: () => ({ data: [] }),
  useHousehold: () => ({ data: 'household-1' }),
  useArchiveTransaction: () => ({ mutate: vi.fn(), isPending: false }),
  useRestoreTransaction: () => ({ mutate: vi.fn(), isPending: false }),
}))
vi.mock('./useTodayTransactions', () => ({
  useTodayTransactions: () => holder.recent,
}))
vi.mock('@/features/planning/components/GoalsTodayCard', () => ({
  GoalsTodayCard: () => <div data-testid="goals-card-stub" />,
}))
vi.mock('@/features/planning/useSafeToSpend', () => ({
  useSafeToSpend: () => ({
    isLoading: false,
    isError: false,
    base: 'RON',
    today: '2026-08-18',
    horizonEnd: '2026-09-05',
    nextIncomeDueDate: '2026-09-05',
    hasAccounts: true,
    result: undefined,
    upcomingBills: [],
    overdueCount: 0,
    hasVariableRateDue: false,
  }),
}))

const { TodayPage } = await import('./TodayPage')

const profile = (name: string | null): ProfileRow => ({
  id: 'u1',
  display_name: name,
  country_code: 'RO',
  fiscal_residence_country_code: 'RO',
  locale: 'ro-RO',
  base_currency: 'RON',
  timezone: 'Europe/Bucharest',
  simple_mode: false,
  onboarding_completed: true,
  created_at: '',
  updated_at: '',
})

const ACCOUNT: AccountView = {
  id: 'acc-1',
  name: 'Everyday',
  type: 'checking',
  currency: 'RON',
  initial_balance: '0',
  institution: null,
  include_in_net_worth: true,
  is_liability: false,
  available_for_spending: true,
  is_archived: false,
  balance: '1000.0000',
  overdraft_limit: null,
}

beforeAll(async () => {
  await i18n.changeLanguage('en')
})

beforeEach(() => {
  holder.profile = undefined
  holder.accounts = { data: [], isLoading: false, isPending: false, isError: false }
  holder.recent = { items: [], hasMore: false, isLoading: false, isError: false }
})

describe('TodayPage — first run (no account yet)', () => {
  it('shows the onboarding branch with its step indicator and single real CTA', () => {
    renderWithProviders(<TodayPage />)
    expect(
      screen.getByRole('heading', { name: i18n.t('money:today.onboardingTitle') }),
    ).toBeInTheDocument()
    expect(
      screen.getByText(i18n.t('money:today.stepIndicator', { current: 1, total: 3 })),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: i18n.t('money:today.ctaAddAccount') }),
    ).toBeInTheDocument()
  })

  it('invents no financial figures on the first-run branch', () => {
    const { container } = renderWithProviders(<TodayPage />)
    expect(container.textContent ?? '').not.toMatch(/%|RON|EUR|USD|\$|€/)
  })

  it('greets by name only when a display name exists', () => {
    holder.profile = profile('Ana')
    const { unmount } = renderWithProviders(<TodayPage />)
    expect(
      screen.getByText(i18n.t('money:today.greetingNamed', { name: 'Ana' })),
    ).toBeInTheDocument()
    unmount()

    holder.profile = profile(null)
    renderWithProviders(<TodayPage />)
    expect(screen.getByText(i18n.t('money:today.greetingNeutral'))).toBeInTheDocument()
  })

  it('treats an archived-only household as first run', () => {
    holder.accounts = {
      data: [{ ...ACCOUNT, is_archived: true }],
      isLoading: false,
      isPending: false,
      isError: false,
    }
    renderWithProviders(<TodayPage />)
    expect(
      screen.getByRole('heading', { name: i18n.t('money:today.onboardingTitle') }),
    ).toBeInTheDocument()
  })
})

describe('TodayPage — loading', () => {
  it('shows placeholders, not an empty state, while accounts are still loading', () => {
    holder.accounts = { data: [], isLoading: true, isPending: true, isError: false }
    renderWithProviders(<TodayPage />)
    expect(
      screen.queryByRole('heading', { name: i18n.t('money:today.onboardingTitle') }),
    ).not.toBeInTheDocument()
    expect(screen.queryByText(i18n.t('money:today.balancesEmptyTitle'))).not.toBeInTheDocument()
  })
})

describe('TodayPage — dashboard', () => {
  it('renders the dashboard once at least one active account exists', () => {
    holder.accounts = { data: [ACCOUNT], isLoading: false, isPending: false, isError: false }
    renderWithProviders(<TodayPage />)
    expect(
      screen.getByRole('heading', { level: 1, name: i18n.t('money:today.title') }),
    ).toBeInTheDocument()
    expect(screen.getByTestId('goals-card-stub')).toBeInTheDocument()
  })

  it('never shows the first-run branch when the accounts query FAILED — a failure is not an empty household', () => {
    holder.accounts = { data: undefined, isLoading: false, isPending: false, isError: true }
    renderWithProviders(<TodayPage />)
    expect(
      screen.queryByRole('heading', { name: i18n.t('money:today.onboardingTitle') }),
    ).not.toBeInTheDocument()
    expect(screen.getByText(i18n.t('money:today.sectionErrorTitle'))).toBeInTheDocument()
  })

  it('renders the household day from useProfileToday(), not the browser day', () => {
    holder.accounts = { data: [ACCOUNT], isLoading: false, isPending: false, isError: false }
    renderWithProviders(<TodayPage />)
    expect(screen.getByTestId('today-date-line').textContent).toContain('August 18, 2026')
  })
})

/**
 * Gate 9b-e-f-b — the container hands the bounded query straight through. It
 * derives no "there is more" of its own, so a household with exactly the
 * display cap and nothing older gets no truncation note, and one whose
 * sentinel fired does.
 */
describe('TodayPage — recent transactions come from the bounded query', () => {
  const row = (id: string) => ({
    id,
    type: 'expense' as const,
    status: 'cleared' as const,
    source: 'manual' as const,
    account_id: 'acc-1',
    category_id: null,
    amount: '10.0000',
    currency: 'RON',
    to_account_id: null,
    to_amount: null,
    to_currency: null,
    merchant: `Merchant ${id}`,
    description: null,
    occurred_at: '2026-08-18',
    base_amount: '10.0000',
    is_archived: false,
  })

  beforeEach(() => {
    holder.accounts = { data: [ACCOUNT], isLoading: false, isPending: false, isError: false }
  })

  it('passes hasMore=false through as no truncation note', () => {
    holder.recent = { items: [row('t1')], hasMore: false, isLoading: false, isError: false }
    renderWithProviders(<TodayPage />)
    expect(screen.getByText('Merchant t1')).toBeInTheDocument()
    expect(screen.queryByTestId('today-recent-truncated')).not.toBeInTheDocument()
  })

  it('passes hasMore=true through as the truncation note', () => {
    holder.recent = { items: [row('t1')], hasMore: true, isLoading: false, isError: false }
    renderWithProviders(<TodayPage />)
    expect(screen.getByTestId('today-recent-truncated')).toBeInTheDocument()
  })

  it('renders the section error, not an empty state, when the bounded query failed', () => {
    holder.recent = { items: [], hasMore: false, isLoading: false, isError: true }
    renderWithProviders(<TodayPage />)
    expect(screen.getByText(i18n.t('money:today.sectionErrorTitle'))).toBeInTheDocument()
    expect(screen.queryByText(i18n.t('money:today.recentEmptyTitle'))).not.toBeInTheDocument()
  })

  it('links onward to the Money transactions tab', () => {
    holder.recent = { items: [row('t1')], hasMore: true, isLoading: false, isError: false }
    renderWithProviders(<TodayPage />)
    expect(
      screen.getByRole('link', { name: i18n.t('money:today.viewAllTransactions') }),
    ).toHaveAttribute('href', '/app/money?tab=transactions')
  })
})
