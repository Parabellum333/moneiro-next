import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { PlanSection } from './PlanSection'
import type { HouseholdEntitlements } from '@/features/billing/entitlementsService'

const mockUseEntitlements = vi.fn()
vi.mock('@/features/billing/useEntitlements', () => ({
  useEntitlements: () => mockUseEntitlements(),
}))

const mockUseHouseholdRole = vi.fn()
vi.mock('@/features/finance/useFinance', () => ({
  useHouseholdRole: () => mockUseHouseholdRole(),
}))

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

describe('PlanSection — Free plan', () => {
  it('shows the Free badge and each numeric limit', () => {
    mockUseEntitlements.mockReturnValue(success(free()))
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    render(<PlanSection />)
    expect(screen.getByText('Free')).toBeInTheDocument()
    const section = document.getElementById('plan')!
    expect(section.textContent).toMatch(/3/)
    expect(section.textContent).toMatch(/1/)
    expect(section.textContent).toMatch(/5/)
    expect(section.textContent).toMatch(/2/)
  })
})

describe('PlanSection — Pro plan', () => {
  it('shows the Pro badge and "Unlimited" for every null limit', () => {
    mockUseEntitlements.mockReturnValue(success(pro()))
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    render(<PlanSection />)
    expect(screen.getByText('Pro')).toBeInTheDocument()
    const unlimitedCount = screen.getAllByText('Unlimited').length
    expect(unlimitedCount).toBe(6)
  })
})

describe('PlanSection — cancelled with effective_until', () => {
  it('shows the cancelled-until date without claiming access was lost', () => {
    mockUseEntitlements.mockReturnValue(
      success(pro({ status: 'cancelled', effectiveUntil: '2026-08-15T00:00:00Z' })),
    )
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    render(<PlanSection />)
    const section = document.getElementById('plan')!
    expect(section.textContent).toMatch(/continues until/i)
    expect(section.textContent?.toLowerCase()).not.toMatch(/lost access|access has been lost|no longer have access/i)
  })
})

describe('PlanSection — past_due', () => {
  it('shows a past_due message without claiming access was lost', () => {
    mockUseEntitlements.mockReturnValue(success(pro({ status: 'past_due' })))
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    render(<PlanSection />)
    const section = document.getElementById('plan')!
    expect(section.textContent).toMatch(/trouble processing|retry/i)
    expect(section.textContent?.toLowerCase()).not.toMatch(/lost access|access has been lost|no longer have access|features (are|have been) disabled/i)
  })
})

describe('PlanSection — owner vs member', () => {
  it('owner does not see the owner-only billing note', () => {
    mockUseEntitlements.mockReturnValue(success(free()))
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    render(<PlanSection />)
    expect(screen.queryByText(/only the household owner can manage billing/i)).not.toBeInTheDocument()
  })

  it('member sees the owner-only billing note', () => {
    mockUseEntitlements.mockReturnValue(success(free()))
    mockUseHouseholdRole.mockReturnValue({ data: 'member' })
    render(<PlanSection />)
    expect(screen.getByText(/only the household owner can manage billing/i)).toBeInTheDocument()
  })

  it('admin sees the owner-only billing note', () => {
    mockUseEntitlements.mockReturnValue(success(free()))
    mockUseHouseholdRole.mockReturnValue({ data: 'admin' })
    render(<PlanSection />)
    expect(screen.getByText(/only the household owner can manage billing/i)).toBeInTheDocument()
  })
})

describe('PlanSection — no dead CTA, no prices, no internal provider data', () => {
  it('renders no buttons or links at all (informational only, pre-6B.2)', () => {
    mockUseEntitlements.mockReturnValue(success(free()))
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    render(<PlanSection />)
    expect(screen.queryAllByRole('button')).toHaveLength(0)
    expect(screen.queryAllByRole('link')).toHaveLength(0)
  })

  it('never renders a currency/price figure', () => {
    mockUseEntitlements.mockReturnValue(success(free()))
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    render(<PlanSection />)
    const section = document.getElementById('plan')!
    expect(section.textContent).not.toMatch(/[$€£]|\bRON\b|\bUSD\b|\bEUR\b/)
  })

  it('never renders a raw internal status string, external id, or "coming soon"', () => {
    mockUseEntitlements.mockReturnValue(success(pro({ status: 'active' })))
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    render(<PlanSection />)
    const section = document.getElementById('plan')!
    expect(section.textContent).not.toMatch(/coming soon/i)
    expect(section.textContent).not.toMatch(/cus_|sub_|lemonsqueezy/i)
  })
})

describe('PlanSection — loading and error states', () => {
  it('shows a loading state without a plan badge', () => {
    mockUseEntitlements.mockReturnValue({ data: undefined, isLoading: true, isPending: true, isError: false })
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    render(<PlanSection />)
    expect(screen.queryByText('Free')).not.toBeInTheDocument()
    expect(screen.queryByText('Pro')).not.toBeInTheDocument()
  })

  it('shows an error state without crashing', () => {
    mockUseEntitlements.mockReturnValue({ data: undefined, isLoading: false, isPending: false, isError: true })
    mockUseHouseholdRole.mockReturnValue({ data: 'owner' })
    render(<PlanSection />)
    expect(document.getElementById('plan')).toBeInTheDocument()
  })
})
