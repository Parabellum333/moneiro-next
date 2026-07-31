import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { ToastProvider } from '@/components/ui'
import { PlanSection } from './PlanSection'
import type { HouseholdEntitlements } from '@/features/billing/entitlementsService'
import type { CheckoutOutcome, PortalOutcome } from '@/features/billing/checkoutService'

const mockUseEntitlements = vi.fn()
vi.mock('@/features/billing/useEntitlements', () => ({
  useEntitlements: () => mockUseEntitlements(),
}))

const mockUseHouseholdRole = vi.fn()
const mockUseHousehold = vi.fn()
vi.mock('@/features/finance/useFinance', () => ({
  useHouseholdRole: () => mockUseHouseholdRole(),
  useHousehold: () => mockUseHousehold(),
}))

const mockCreateCheckout = vi.fn<(householdId: string, billingPeriod: 'monthly' | 'annual') => Promise<CheckoutOutcome>>()
const mockGetPortalLink = vi.fn<(householdId: string) => Promise<PortalOutcome>>()
vi.mock('@/features/billing/checkoutService', () => ({
  createCheckout: (householdId: string, billingPeriod: 'monthly' | 'annual') => mockCreateCheckout(householdId, billingPeriod),
  getPortalLink: (householdId: string) => mockGetPortalLink(householdId),
}))

const mockInvalidateQueries = vi.fn()
vi.mock('@tanstack/react-query', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-query')>()
  return { ...actual, useQueryClient: () => ({ invalidateQueries: mockInvalidateQueries }) }
})

const HOUSEHOLD_ID = 'household-1'

function free(): HouseholdEntitlements {
  return {
    plan: 'free',
    status: null,
    effectiveUntil: null,
    accountsLimit: 3,
    budgetsLimit: 1,
    recurringRulesLimit: 5,
    goalsLimit: 3,
    statementImportsLimit: 2,
    receiptOcrLimit: 5,
  }
}

function pro(overrides: Partial<HouseholdEntitlements> = {}): HouseholdEntitlements {
  return {
    plan: 'pro',
    status: 'active',
    effectiveUntil: null,
    accountsLimit: null,
    budgetsLimit: null,
    recurringRulesLimit: null,
    goalsLimit: null,
    statementImportsLimit: null,
    receiptOcrLimit: null,
    ...overrides,
  }
}

function success(data: HouseholdEntitlements) {
  return { data, isLoading: false, isPending: false, isError: false }
}

function renderPlan(initialEntries: string[] = ['/settings']) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <ToastProvider dismissLabel="Dismiss">
        <PlanSection />
      </ToastProvider>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  mockUseEntitlements.mockReset()
  mockUseHouseholdRole.mockReset()
  mockUseHousehold.mockReset()
  mockCreateCheckout.mockReset()
  mockGetPortalLink.mockReset()
  mockInvalidateQueries.mockReset()
  mockUseHousehold.mockReturnValue({ data: HOUSEHOLD_ID })
})

afterEach(() => {
  vi.clearAllMocks()
  vi.restoreAllMocks()
})

describe('PlanSection — Free plan', () => {
  it('shows the Free badge and each numeric limit', () => {
    mockUseEntitlements.mockReturnValue(success(free()))
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    renderPlan()
    expect(screen.getByText('Free')).toBeInTheDocument()
    const section = document.getElementById('plan')!
    expect(section.textContent).toMatch(/3/)
    expect(section.textContent).toMatch(/1/)
    expect(section.textContent).toMatch(/5/)
    expect(section.textContent).toMatch(/2/)
  })

  it('shows the "Free plan limits" title', () => {
    mockUseEntitlements.mockReturnValue(success(free()))
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    renderPlan()
    expect(screen.getByText('Free plan limits')).toBeInTheDocument()
  })
})

describe('PlanSection — Pro plan', () => {
  it('shows the Pro badge and "Unlimited" for every null limit', () => {
    mockUseEntitlements.mockReturnValue(success(pro()))
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    renderPlan()
    expect(screen.getByText('Pro')).toBeInTheDocument()
    const unlimitedCount = screen.getAllByText('Unlimited').length
    expect(unlimitedCount).toBe(6)
  })

  it('shows the "Pro plan benefits" title, never "Free plan limits"', () => {
    mockUseEntitlements.mockReturnValue(success(pro()))
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    renderPlan()
    expect(screen.getByText('Pro plan benefits')).toBeInTheDocument()
    expect(screen.queryByText('Free plan limits')).not.toBeInTheDocument()
    expect(document.getElementById('plan')!.textContent).not.toMatch(/free plan limits/i)
  })
})

describe('PlanSection — cancelled with effective_until', () => {
  it('shows the cancelled-until date without claiming access was lost', () => {
    mockUseEntitlements.mockReturnValue(
      success(pro({ status: 'cancelled', effectiveUntil: '2026-08-15T00:00:00Z' })),
    )
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    renderPlan()
    const section = document.getElementById('plan')!
    expect(section.textContent).toMatch(/continues until/i)
    expect(section.textContent?.toLowerCase()).not.toMatch(/lost access|access has been lost|no longer have access/i)
  })
})

describe('PlanSection — past_due', () => {
  it('shows a past_due message without claiming access was lost', () => {
    mockUseEntitlements.mockReturnValue(success(pro({ status: 'past_due' })))
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    renderPlan()
    const section = document.getElementById('plan')!
    expect(section.textContent).toMatch(/trouble processing|retry/i)
    expect(section.textContent?.toLowerCase()).not.toMatch(/lost access|access has been lost|no longer have access|features (are|have been) disabled/i)
  })
})

describe('PlanSection — owner vs member', () => {
  it('owner does not see the owner-only billing note', () => {
    mockUseEntitlements.mockReturnValue(success(free()))
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    renderPlan()
    expect(screen.queryByText(/only the household owner can manage billing/i)).not.toBeInTheDocument()
  })

  it('member sees the owner-only billing note', () => {
    mockUseEntitlements.mockReturnValue(success(free()))
    mockUseHouseholdRole.mockReturnValue({ data: 'member' })
    renderPlan()
    expect(screen.getByText(/only the household owner can manage billing/i)).toBeInTheDocument()
  })

  it('admin sees the owner-only billing note', () => {
    mockUseEntitlements.mockReturnValue(success(free()))
    mockUseHouseholdRole.mockReturnValue({ data: 'admin' })
    renderPlan()
    expect(screen.getByText(/only the household owner can manage billing/i)).toBeInTheDocument()
  })
})

describe('PlanSection — owner-only billing actions (Etapa 6B.3a)', () => {
  it('Free + owner sees exactly two buttons (Monthly/Annual) with the verified Test Mode prices', () => {
    mockUseEntitlements.mockReturnValue(success(free()))
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    renderPlan()
    const buttons = screen.getAllByRole('button')
    expect(buttons).toHaveLength(2)
    expect(buttons.map((b) => b.textContent).join(' ')).toMatch(/5\.99/)
    expect(buttons.map((b) => b.textContent).join(' ')).toMatch(/49\.99/)
  })

  it('Pro + owner sees exactly one "Manage subscription" button, never Monthly/Annual', () => {
    mockUseEntitlements.mockReturnValue(success(pro()))
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    renderPlan()
    const buttons = screen.getAllByRole('button')
    expect(buttons).toHaveLength(1)
    expect(buttons[0]!.textContent).toMatch(/manage subscription/i)
  })

  it.each(['admin', 'member', 'viewer'] as const)('role=%s never sees any billing button, on Free or Pro', (role) => {
    mockUseEntitlements.mockReturnValue(success(free()))
    mockUseHouseholdRole.mockReturnValue({ data: role })
    const { unmount } = renderPlan()
    expect(screen.queryAllByRole('button')).toHaveLength(0)
    unmount()

    mockUseEntitlements.mockReturnValue(success(pro()))
    renderPlan()
    expect(screen.queryAllByRole('button')).toHaveLength(0)
  })

  it('never renders a raw internal status string, external id, or "coming soon"', () => {
    mockUseEntitlements.mockReturnValue(success(pro({ status: 'active' })))
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    renderPlan()
    const section = document.getElementById('plan')!
    expect(section.textContent).not.toMatch(/coming soon/i)
    expect(section.textContent).not.toMatch(/cus_|sub_|lemonsqueezy/i)
  })
})

describe('PlanSection — checkout: only the safe billingPeriod contract is ever sent', () => {
  it('clicking Monthly calls createCheckout with exactly (householdId, "monthly") and navigates to the returned url', async () => {
    const user = userEvent.setup()
    mockUseEntitlements.mockReturnValue(success(free()))
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    mockCreateCheckout.mockResolvedValue({ status: 'ok', url: 'https://pay.moneiro.app/checkout/buy/abc', expiresAt: '2026-08-01T00:00:00Z', reused: false })
    const hrefSetter = vi.fn()
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: Object.defineProperty({}, 'href', { get: () => '', set: hrefSetter, configurable: true }),
    })

    renderPlan()
    await user.click(screen.getByRole('button', { name: /5\.99/ }))

    expect(mockCreateCheckout).toHaveBeenCalledWith(HOUSEHOLD_ID, 'monthly')
    expect(mockCreateCheckout).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(hrefSetter).toHaveBeenCalledWith('https://pay.moneiro.app/checkout/buy/abc'))
  })

  it('clicking Annual calls createCheckout with exactly (householdId, "annual")', async () => {
    const user = userEvent.setup()
    mockUseEntitlements.mockReturnValue(success(free()))
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    mockCreateCheckout.mockResolvedValue({ status: 'ok', url: 'https://pay.moneiro.app/checkout/buy/xyz', expiresAt: '2026-08-01T00:00:00Z', reused: false })
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: Object.defineProperty({}, 'href', { get: () => '', set: vi.fn(), configurable: true }),
    })

    renderPlan()
    await user.click(screen.getByRole('button', { name: /49\.99/ }))

    expect(mockCreateCheckout).toHaveBeenCalledWith(HOUSEHOLD_ID, 'annual')
  })

  it.each([
    ['existing_subscription', /already has an active pro subscription/i],
    ['checkout_in_progress', /already in progress/i],
    ['period_conflict', /different billing period/i],
    ['generic', /could not start checkout/i],
  ] as const)('a %s error shows a matching toast and re-enables the buttons', async (reason, expectedText) => {
    const user = userEvent.setup()
    mockUseEntitlements.mockReturnValue(success(free()))
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    mockCreateCheckout.mockResolvedValue({ status: 'error', reason })

    renderPlan()
    const monthlyButton = screen.getByRole('button', { name: /5\.99/ })
    await user.click(monthlyButton)

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(expectedText))
    await waitFor(() => expect(monthlyButton).not.toBeDisabled())
  })

  it('a thrown network error is treated as a generic retryable failure, never crashes', async () => {
    const user = userEvent.setup()
    mockUseEntitlements.mockReturnValue(success(free()))
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    mockCreateCheckout.mockRejectedValue(new Error('network down'))

    renderPlan()
    await user.click(screen.getByRole('button', { name: /5\.99/ }))

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/could not start checkout/i))
  })

  it('double-clicking Monthly while the first request is in flight only calls createCheckout once, and disables Annual too', async () => {
    const user = userEvent.setup()
    mockUseEntitlements.mockReturnValue(success(free()))
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    let resolveCheckout: (v: CheckoutOutcome) => void = () => {}
    mockCreateCheckout.mockImplementation(
      () => new Promise((resolve) => { resolveCheckout = resolve }),
    )

    renderPlan()
    const monthlyButton = screen.getByRole('button', { name: /5\.99/ })
    const annualButton = screen.getByRole('button', { name: /49\.99/ })
    await user.click(monthlyButton)
    await user.click(monthlyButton)

    expect(mockCreateCheckout).toHaveBeenCalledTimes(1)
    expect(annualButton).toBeDisabled()

    resolveCheckout({ status: 'error', reason: 'generic' })
    await waitFor(() => expect(annualButton).not.toBeDisabled())
  })
})

describe('PlanSection — portal: only householdId is ever sent, url is never persisted', () => {
  it('clicking Manage subscription calls getPortalLink with exactly householdId and opens the url in a new tab', async () => {
    const user = userEvent.setup()
    mockUseEntitlements.mockReturnValue(success(pro()))
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    mockGetPortalLink.mockResolvedValue({ status: 'ok', url: 'https://pay.moneiro.app/billing/portal/xyz' })
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)

    renderPlan()
    await user.click(screen.getByRole('button', { name: /manage subscription/i }))

    expect(mockGetPortalLink).toHaveBeenCalledWith(HOUSEHOLD_ID)
    await waitFor(() => expect(openSpy).toHaveBeenCalledWith('https://pay.moneiro.app/billing/portal/xyz', '_blank', 'noopener,noreferrer'))
    // The url is only ever handed to window.open — never rendered, logged, or kept in any visible state.
    expect(document.getElementById('plan')!.innerHTML).not.toContain('pay.moneiro.app/billing/portal')
  })

  it('a no_subscription error shows a matching toast', async () => {
    const user = userEvent.setup()
    mockUseEntitlements.mockReturnValue(success(pro()))
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    mockGetPortalLink.mockResolvedValue({ status: 'error', reason: 'no_subscription' })

    renderPlan()
    await user.click(screen.getByRole('button', { name: /manage subscription/i }))

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/does not have a subscription/i))
  })
})

describe('PlanSection — return from checkout (?billing=success)', () => {
  it('invalidates the entitlements cache for the current household when landing with billing=success', async () => {
    mockUseEntitlements.mockReturnValue(success(free()))
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    renderPlan(['/settings?billing=success#plan'])
    await waitFor(() => expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: ['entitlements', HOUSEHOLD_ID] }))
  })

  it('does not invalidate anything on a plain landing (no billing param)', () => {
    mockUseEntitlements.mockReturnValue(success(free()))
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    renderPlan(['/settings'])
    expect(mockInvalidateQueries).not.toHaveBeenCalled()
  })
})

describe('PlanSection — loading and error states', () => {
  it('shows a loading state without a plan badge', () => {
    mockUseEntitlements.mockReturnValue({ data: undefined, isLoading: true, isPending: true, isError: false })
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    renderPlan()
    expect(screen.queryByText('Free')).not.toBeInTheDocument()
    expect(screen.queryByText('Pro')).not.toBeInTheDocument()
  })

  it('shows an error state without crashing', () => {
    mockUseEntitlements.mockReturnValue({ data: undefined, isLoading: false, isPending: false, isError: true })
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    renderPlan()
    expect(document.getElementById('plan')).toBeInTheDocument()
  })
})
