import { describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import { renderWithProviders } from '@/test/render'
import { expectNoA11yViolations } from './a11y'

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


/** Premium 1.0 Gate 4b — structural a11y for a real empty state: Money with
 *  zero accounts (EmptyState + a real "add first account" CTA). */

// t returns its key so the name assertion below is language-independent.
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}))
vi.mock('@/features/profile/useProfile', () => ({
  useProfile: () => ({ data: { base_currency: 'RON' } }),
}))
const inertMutation = { mutateAsync: vi.fn(), mutate: vi.fn(), isPending: false, isError: false }
vi.mock('@/features/finance/useFinance', () => ({
  useAccounts: () => ({ data: [], isLoading: false, isPending: false, isError: false }),
  // Gate 9a — Money now also has a real Transactions tab; the container reads
  // both queries. Zero accounts AND zero transactions is the empty state this
  // suite scans.
  useTransactions: () => ({ data: [], isLoading: false, isPending: false, isError: false }),
  useCategories: () => ({ data: [] }),
  useArchiveTransaction: () => inertMutation,
  useRestoreTransaction: () => inertMutation,
  useHousehold: () => ({ data: 'household-1', isLoading: false }),
  // AccountWizard (rendered inert/closed inside MoneyPage) calls these
  // unconditionally — it has its own dedicated behavioral suite
  // (AccountWizard.test.tsx), not re-tested here.
  useCreateAccount: () => inertMutation,
  useCreateAccountWithDebt: () => inertMutation,
  useCreateAccountWithSavings: () => inertMutation,
}))
// AccountWizard's entitlement pre-check goes through usePlanLimitGate →
// useEntitlements → useHousehold/an RPC — mocked directly to avoid chasing
// that whole chain for a component that stays closed throughout this test.
vi.mock('@/features/billing/usePlanLimitGate', () => ({
  usePlanLimitGate: () => ({ checkActiveCount: () => true, handleError: () => false, dialogProps: null }),
}))

describe('a11y — Money empty state (zero accounts)', () => {
  it('renders the empty state with a real, accessible primary action', async () => {
    const { MoneyPage } = await import('@/features/money/MoneyPage')
    const { container } = renderWithProviders(<MoneyPage />)
    await waitFor(() => screen.getByRole('heading', { level: 1 }))

    const cta = screen.getByRole('button', { name: 'money:account.addFirst' })
    expect(cta).toBeInTheDocument()

    await expectNoA11yViolations(container, 'empty:Money')
  })
})
