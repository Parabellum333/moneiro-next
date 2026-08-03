import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ToastProvider } from '@/components/ui'
import { DeleteAccountSection } from './DeleteAccountSection'
import i18n from '@/i18n'
import type { DeletionEligibility, DeletionEligibilityOutcome } from '@/features/accountDeletion/deletionEligibilityService'
import type { PortalOutcome } from '@/features/billing/checkoutService'
import type { DeleteAccountOutcome, ReauthOutcome } from '@/features/accountDeletion/deleteAccountService'

/**
 * Etapa 7C.2a/7C.2c — component tests for the Settings "Delete account"
 * section. Same mocking shape as ExportSection.test.tsx/PlanSection.test.tsx:
 * the eligibility hook and the portal-link service are mocked directly,
 * never a real fetch/Edge Function.
 *
 * 7C.2c update: the section now renders the real `DeleteAccountDialog`,
 * which itself calls `useAuth()` — so this file must mock
 * `@/features/auth/AuthProvider` too (this codebase's own established
 * pattern, see guards.test.tsx). The dialog's own internal behavior
 * (password handling, CAPTCHA, error mapping, success flow) is exhaustively
 * covered in DeleteAccountDialog.test.tsx — this file only proves the
 * *integration*: the eligible button opens the real dialog, and every other
 * state renders no delete affordance at all.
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

const mockSignOut = vi.fn().mockResolvedValue(undefined)
vi.mock('@/features/auth/AuthProvider', () => ({
  useAuth: () => ({ user: { id: 'user-1', email: 'owner@example.test' }, signOut: mockSignOut }),
}))

vi.mock('@/lib/env', () => ({ captchaEnabled: false, turnstileSiteKey: 'test-site-key' }))

const navigateSpy = vi.fn()
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>()
  return { ...actual, useNavigate: () => navigateSpy }
})

const mockReauthenticate = vi.fn<(email: string, password: string, captchaToken?: string) => Promise<ReauthOutcome>>()
const mockDeleteAccount = vi.fn<(accessToken: string) => Promise<DeleteAccountOutcome>>()
vi.mock('@/features/accountDeletion/deleteAccountService', () => ({
  reauthenticate: (email: string, password: string, captchaToken?: string) =>
    mockReauthenticate(email, password, captchaToken),
  deleteAccount: (accessToken: string) => mockDeleteAccount(accessToken),
}))

function renderSection() {
  return render(
    <ToastProvider dismissLabel="Dismiss">
      <DeleteAccountSection />
    </ToastProvider>,
  )
}

function queryState(outcome: DeletionEligibilityOutcome | undefined, opts: { loading?: boolean; error?: boolean } = {}) {
  return {
    data: outcome,
    isLoading: opts.loading ?? false,
    isPending: opts.loading ?? false,
    isError: opts.error ?? false,
    refetch: vi.fn(),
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
  mockSignOut.mockClear()
  navigateSpy.mockReset()
  mockReauthenticate.mockReset()
  mockDeleteAccount.mockReset()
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
  it('shows the eligible message and an enabled delete button', () => {
    mockUseDeletionEligibility.mockReturnValue(queryState({ status: 'ok', result: eligible() }))
    renderSection()
    expect(screen.getByText(/your account is currently eligible for deletion/i)).toBeInTheDocument()
    const button = screen.getByRole('button', { name: 'Delete account' })
    expect(button).toBeEnabled()
  })

  it('clicking the eligible button opens the real DeleteAccountDialog', async () => {
    const user = userEvent.setup()
    mockUseDeletionEligibility.mockReturnValue(queryState({ status: 'ok', result: eligible() }))
    renderSection()

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Delete account' }))

    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveAccessibleName('Delete your account')
  })

  it('the dialog opened from the section performs a real reauthenticate + delete round trip', async () => {
    mockReauthenticate.mockResolvedValue({ status: 'ok', accessToken: 'fresh-token' })
    mockDeleteAccount.mockResolvedValue({ status: 'ok' })
    const user = userEvent.setup()
    mockUseDeletionEligibility.mockReturnValue(queryState({ status: 'ok', result: eligible() }))
    renderSection()

    await user.click(screen.getByRole('button', { name: 'Delete account' }))
    await screen.findByRole('dialog')

    const passwordInput = document.querySelector('input[type="password"]') as HTMLInputElement
    const confirmInput = screen.getByPlaceholderText('DELETE')
    await user.type(passwordInput, 'CorrectHorseBattery1')
    await user.type(confirmInput, 'DELETE')
    await user.click(screen.getByRole('button', { name: 'Permanently delete my account' }))

    await waitFor(() => expect(mockDeleteAccount).toHaveBeenCalledWith('fresh-token'))
    expect(mockReauthenticate).toHaveBeenCalledWith('owner@example.test', 'CorrectHorseBattery1', undefined)
  })

  it('a blocking response from the dialog triggers eligibility.refetch()', async () => {
    mockReauthenticate.mockResolvedValue({ status: 'ok', accessToken: 'fresh-token' })
    mockDeleteAccount.mockResolvedValue({ status: 'error', reason: 'active_subscription' })
    const user = userEvent.setup()
    const state = queryState({ status: 'ok', result: eligible() })
    mockUseDeletionEligibility.mockReturnValue(state)
    renderSection()

    await user.click(screen.getByRole('button', { name: 'Delete account' }))
    await screen.findByRole('dialog')
    const passwordInput = document.querySelector('input[type="password"]') as HTMLInputElement
    await user.type(passwordInput, 'CorrectHorseBattery1')
    await user.type(screen.getByPlaceholderText('DELETE'), 'DELETE')
    await user.click(screen.getByRole('button', { name: 'Permanently delete my account' }))

    await waitFor(() => expect(state.refetch).toHaveBeenCalledTimes(1))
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

describe('DeleteAccountSection — the destructive button is available only for "eligible"', () => {
  it('every non-eligible reason renders no enabled destructive/confirm control', () => {
    const reasons: DeletionEligibility['reason'][] = [
      'active_subscription',
      'grace_period',
      'multiple_members',
      'not_owner',
      'inconsistent_billing',
      'entitlement_unavailable',
    ]
    for (const reason of reasons) {
      mockUseDeletionEligibility.mockReturnValue(
        queryState({ status: 'ok', result: eligible({ eligible: false, reason }) }),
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

  it('the eligible reason is the only one with a real, enabled delete affordance', () => {
    mockUseDeletionEligibility.mockReturnValue(queryState({ status: 'ok', result: eligible() }))
    renderSection()
    expect(screen.getByRole('button', { name: 'Delete account' })).toBeEnabled()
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

  it('the ro eligible action button opens the real dialog, in Romanian', async () => {
    const user = userEvent.setup()
    mockUseDeletionEligibility.mockReturnValue(queryState({ status: 'ok', result: eligible() }))
    await i18n.changeLanguage('ro')
    renderSection()
    await user.click(screen.getByRole('button', { name: 'Șterge contul' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveAccessibleName('Șterge-ți contul')
  })
})
