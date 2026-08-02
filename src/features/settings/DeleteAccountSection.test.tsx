import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DeleteAccountSection } from './DeleteAccountSection'
import i18n from '@/i18n'
import type { DeletionEligibility, DeletionEligibilityOutcome } from '@/features/accountDeletion/deletionEligibilityService'
import type { PortalOutcome } from '@/features/billing/checkoutService'

/**
 * Etapa 7C.2a — component tests for the Settings "Delete account" section.
 * Same mocking shape as ExportSection.test.tsx/PlanSection.test.tsx: the
 * eligibility hook and the portal-link service are mocked directly, never a
 * real fetch/Edge Function. Nothing in this file ever calls a real delete —
 * there is no delete service to call yet.
 */

const mockUseDeletionEligibility = vi.fn()
vi.mock('@/features/accountDeletion/useDeletionEligibility', () => ({
  useDeletionEligibility: () => mockUseDeletionEligibility(),
}))

const mockUseHousehold = vi.fn()
vi.mock('@/features/finance/useFinance', () => ({
  useHousehold: () => mockUseHousehold(),
}))

const mockGetPortalLink = vi.fn<(householdId: string) => Promise<PortalOutcome>>()
vi.mock('@/features/billing/checkoutService', () => ({
  getPortalLink: (householdId: string) => mockGetPortalLink(householdId),
}))

function renderSection() {
  return render(<DeleteAccountSection />)
}

function queryState(outcome: DeletionEligibilityOutcome | undefined, opts: { loading?: boolean; error?: boolean } = {}) {
  return {
    data: outcome,
    isLoading: opts.loading ?? false,
    isPending: opts.loading ?? false,
    isError: opts.error ?? false,
  }
}

function eligible(overrides: Partial<DeletionEligibility> = {}): DeletionEligibility {
  return { eligible: true, reason: 'eligible', plan: 'free', memberCount: 1, requiresSupport: false, ...overrides }
}

beforeEach(async () => {
  mockUseDeletionEligibility.mockReset()
  mockUseHousehold.mockReset()
  mockUseHousehold.mockReturnValue({ data: 'household-1' })
  mockGetPortalLink.mockReset()
  await i18n.changeLanguage('en')
})

afterEach(() => {
  vi.clearAllMocks()
  vi.restoreAllMocks()
})

describe('DeleteAccountSection — renders for every role (unlike Export/Plan owner-only sections)', () => {
  it('renders the card even while eligibility is still loading', () => {
    mockUseDeletionEligibility.mockReturnValue(queryState(undefined, { loading: true }))
    renderSection()
    expect(document.getElementById('delete-account')).toBeInTheDocument()
    expect(screen.getByText('Loading…')).toBeInTheDocument()
  })

  it('shows a generic error state when the query itself fails', () => {
    mockUseDeletionEligibility.mockReturnValue(queryState(undefined, { error: true }))
    renderSection()
    expect(screen.getByText(/could not check whether your account is eligible/i)).toBeInTheDocument()
  })

  it('shows a generic error state when the outcome itself is an error (e.g. unauthorized)', () => {
    mockUseDeletionEligibility.mockReturnValue(queryState({ status: 'error', reason: 'unauthorized' }))
    renderSection()
    expect(screen.getByText(/could not check whether your account is eligible/i)).toBeInTheDocument()
  })
})

describe('DeleteAccountSection — export-first reminder', () => {
  it('always shows a link to the export section, regardless of eligibility state', () => {
    mockUseDeletionEligibility.mockReturnValue(queryState({ status: 'ok', result: eligible() }))
    renderSection()
    const link = screen.getByRole('link', { name: 'Export your data' })
    expect(link).toHaveAttribute('href', '#export')
  })
})

describe('DeleteAccountSection — eligible state', () => {
  it('shows the eligible message and a disabled, non-clickable delete button — never a working delete', async () => {
    mockUseDeletionEligibility.mockReturnValue(queryState({ status: 'ok', result: eligible() }))
    renderSection()
    expect(screen.getByText(/your account is currently eligible for deletion/i)).toBeInTheDocument()
    const button = screen.getByRole('button', { name: /delete account \(coming soon\)/i })
    expect(button).toBeDisabled()
    // Belt-and-suspenders: even a forced click on a disabled button does
    // nothing, and no delete-triggering mock exists anywhere in this file
    // for it to have called.
    const user = userEvent.setup()
    await user.click(button).catch(() => {})
    expect(mockGetPortalLink).not.toHaveBeenCalled()
  })
})

describe('DeleteAccountSection — active_subscription state', () => {
  it('shows the block message and a "Manage subscription" button', () => {
    mockUseDeletionEligibility.mockReturnValue(
      queryState({ status: 'ok', result: eligible({ eligible: false, reason: 'active_subscription', plan: 'pro', subscriptionStatus: 'active' }) }),
    )
    renderSection()
    expect(screen.getByText(/you have an active pro subscription/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Manage subscription' })).toBeInTheDocument()
  })

  it('clicking "Manage subscription" opens the real portal-link outcome', async () => {
    const user = userEvent.setup()
    mockUseDeletionEligibility.mockReturnValue(
      queryState({ status: 'ok', result: eligible({ eligible: false, reason: 'active_subscription', plan: 'pro' }) }),
    )
    mockGetPortalLink.mockResolvedValue({ status: 'ok', url: 'https://billing.test/portal/abc' })
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)

    renderSection()
    await user.click(screen.getByRole('button', { name: 'Manage subscription' }))

    await waitFor(() => expect(mockGetPortalLink).toHaveBeenCalledWith('household-1'))
    expect(openSpy).toHaveBeenCalledWith('https://billing.test/portal/abc', '_blank', 'noopener,noreferrer')
  })

  it('shows a support fallback message if the portal call fails', async () => {
    const user = userEvent.setup()
    mockUseDeletionEligibility.mockReturnValue(
      queryState({ status: 'ok', result: eligible({ eligible: false, reason: 'active_subscription', plan: 'pro' }) }),
    )
    mockGetPortalLink.mockResolvedValue({ status: 'error', reason: 'generic' })

    renderSection()
    await user.click(screen.getByRole('button', { name: 'Manage subscription' }))

    await waitFor(() => expect(screen.getByText(/cannot access the subscription portal/i)).toBeInTheDocument())
  })
})

describe('DeleteAccountSection — grace_period state', () => {
  it('shows the localized date until which access (and the block) continues', () => {
    mockUseDeletionEligibility.mockReturnValue(
      queryState({
        status: 'ok',
        result: eligible({
          eligible: false,
          reason: 'grace_period',
          plan: 'pro',
          subscriptionStatus: 'cancelled',
          effectiveUntil: '2026-09-15T00:00:00.000Z',
        }),
      }),
    )
    renderSection()
    expect(screen.getByText(/your pro access continues until/i)).toBeInTheDocument()
    expect(screen.getByText(/sep.*15.*2026|15.*sep.*2026/i)).toBeInTheDocument()
  })
})

describe('DeleteAccountSection — multiple_members state', () => {
  it('explains ownership transfer is required, with zero delete affordance', () => {
    mockUseDeletionEligibility.mockReturnValue(
      queryState({ status: 'ok', result: eligible({ eligible: false, reason: 'multiple_members', memberCount: 2 }) }),
    )
    renderSection()
    expect(screen.getByText(/more than one member/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /delete/i })).not.toBeInTheDocument()
  })
})

describe('DeleteAccountSection — not_owner state', () => {
  it('explains only the owner can delete the household', () => {
    mockUseDeletionEligibility.mockReturnValue(
      queryState({ status: 'ok', result: eligible({ eligible: false, reason: 'not_owner' }) }),
    )
    renderSection()
    expect(screen.getByText(/only the household owner can delete the household/i)).toBeInTheDocument()
  })
})

describe('DeleteAccountSection — inconsistent_billing / entitlement_unavailable states', () => {
  it('inconsistent_billing shows a support-contact message', () => {
    mockUseDeletionEligibility.mockReturnValue(
      queryState({ status: 'ok', result: eligible({ eligible: false, reason: 'inconsistent_billing', plan: null, requiresSupport: true }) }),
    )
    renderSection()
    expect(screen.getByText(/could not verify your billing status/i)).toBeInTheDocument()
  })

  it('entitlement_unavailable shows a retry/support message', () => {
    mockUseDeletionEligibility.mockReturnValue(
      queryState({ status: 'ok', result: eligible({ eligible: false, reason: 'entitlement_unavailable', plan: null, requiresSupport: true }) }),
    )
    renderSection()
    expect(screen.getByText(/could not check your account status right now/i)).toBeInTheDocument()
  })
})

describe('DeleteAccountSection — never triggers a delete', () => {
  it('renders no functional delete/confirm control across every reason', () => {
    const reasons: DeletionEligibility['reason'][] = [
      'eligible',
      'active_subscription',
      'grace_period',
      'multiple_members',
      'not_owner',
      'inconsistent_billing',
      'entitlement_unavailable',
    ]
    for (const reason of reasons) {
      mockUseDeletionEligibility.mockReturnValue(
        queryState({ status: 'ok', result: eligible({ eligible: reason === 'eligible', reason }) }),
      )
      const { unmount } = renderSection()
      // Every button present must be either disabled or a non-destructive
      // "manage subscription" action — never an enabled delete/confirm button.
      for (const button of screen.queryAllByRole('button')) {
        const isManageSubscription = button.textContent?.toLowerCase().includes('manage subscription')
        if (!isManageSubscription) expect(button).toBeDisabled()
      }
      unmount()
    }
  })
})

describe('DeleteAccountSection — i18n EN/RO parity', () => {
  it('renders Romanian strings when the active language is ro', async () => {
    mockUseDeletionEligibility.mockReturnValue(queryState({ status: 'ok', result: eligible() }))
    await i18n.changeLanguage('ro')
    renderSection()
    expect(screen.getByRole('heading', { name: 'Ștergerea contului' })).toBeInTheDocument()
    expect(screen.getByText(/nu poate fi anulată/i)).toBeInTheDocument()
  })

  it('a ro not_owner message renders in Romanian', async () => {
    mockUseDeletionEligibility.mockReturnValue(
      queryState({ status: 'ok', result: eligible({ eligible: false, reason: 'not_owner' }) }),
    )
    await i18n.changeLanguage('ro')
    renderSection()
    expect(screen.getByText(/numai proprietarul gospodăriei poate șterge gospodăria/i)).toBeInTheDocument()
  })
})
