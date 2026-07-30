import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import { act } from 'react'
import { usePlanLimitGate } from './usePlanLimitGate'
import type { HouseholdEntitlements } from './entitlementsService'

const mockUseEntitlements = vi.fn()
vi.mock('./useEntitlements', () => ({
  useEntitlements: () => mockUseEntitlements(),
}))

const mockUseHouseholdRole = vi.fn()
vi.mock('@/features/finance/useFinance', () => ({
  useHouseholdRole: () => mockUseHouseholdRole(),
}))

function freeEntitlements(overrides: Partial<HouseholdEntitlements> = {}): HouseholdEntitlements {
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
    ...overrides,
  }
}

function proEntitlements(): HouseholdEntitlements {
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
  }
}

beforeEach(() => {
  mockUseEntitlements.mockReset()
  mockUseHouseholdRole.mockReset().mockReturnValue({ data: 'owner' })
})

describe('usePlanLimitGate — checkActiveCount', () => {
  it('opens the dialog with the authoritative limit/current when at or over the Free limit', () => {
    mockUseEntitlements.mockReturnValue({ data: freeEntitlements() })
    const { result } = renderHook(() => usePlanLimitGate())

    let allowed = true
    act(() => {
      allowed = result.current.checkActiveCount('accounts', 3)
    })

    expect(allowed).toBe(false)
    expect(result.current.dialogProps).toMatchObject({
      open: true,
      feature: 'accounts',
      limitType: 'active_count',
      limit: 3,
      current: 3,
      role: 'owner',
    })
  })

  it('allows the action and never opens the dialog when under the limit', () => {
    mockUseEntitlements.mockReturnValue({ data: freeEntitlements() })
    const { result } = renderHook(() => usePlanLimitGate())

    let allowed = false
    act(() => {
      allowed = result.current.checkActiveCount('accounts', 2)
    })

    expect(allowed).toBe(true)
    expect(result.current.dialogProps).toBeNull()
  })

  it('Pro (null limit) always allows and never opens the dialog', () => {
    mockUseEntitlements.mockReturnValue({ data: proEntitlements() })
    const { result } = renderHook(() => usePlanLimitGate())

    let allowed = false
    act(() => {
      allowed = result.current.checkActiveCount('accounts', 999)
    })

    expect(allowed).toBe(true)
    expect(result.current.dialogProps).toBeNull()
  })

  it('allows the action when entitlements have not loaded yet (server stays authoritative)', () => {
    mockUseEntitlements.mockReturnValue({ data: undefined })
    const { result } = renderHook(() => usePlanLimitGate())

    let allowed = false
    act(() => {
      allowed = result.current.checkActiveCount('accounts', 999)
    })

    expect(allowed).toBe(true)
  })

  it('provides a real manageHref for every one of the 6 features', () => {
    mockUseEntitlements.mockReturnValue({ data: freeEntitlements() })
    const { result } = renderHook(() => usePlanLimitGate())
    const features = ['accounts', 'budgets', 'recurring_rules', 'goals', 'statement_imports', 'receipt_ocr'] as const
    for (const feature of features) {
      act(() => {
        result.current.checkActiveCount(feature, 999)
      })
      expect(result.current.dialogProps?.manageHref).toEqual(expect.any(String))
    }
  })
})

describe('usePlanLimitGate — handleError', () => {
  it('opens the dialog from a real server rejection and returns true', () => {
    mockUseEntitlements.mockReturnValue({ data: freeEntitlements() })
    const { result } = renderHook(() => usePlanLimitGate())

    const serverError = {
      code: 'MN001',
      message: 'entitlement_limit_exceeded',
      details: JSON.stringify({ feature: 'statement_imports', plan: 'free', limit_type: 'monthly_quota', limit: 2, current: 2, period: '2026-07' }),
    }
    let handled = false
    act(() => {
      handled = result.current.handleError(serverError)
    })

    expect(handled).toBe(true)
    expect(result.current.dialogProps).toMatchObject({
      open: true,
      feature: 'statement_imports',
      limitType: 'monthly_quota',
      limit: 2,
      current: 2,
    })
  })

  it('returns false and never opens the dialog for an unrelated error', () => {
    mockUseEntitlements.mockReturnValue({ data: freeEntitlements() })
    const { result } = renderHook(() => usePlanLimitGate())

    let handled = true
    act(() => {
      handled = result.current.handleError(new Error('network down'))
    })

    expect(handled).toBe(false)
    expect(result.current.dialogProps).toBeNull()
  })
})

describe('usePlanLimitGate — role passthrough and closeDialog', () => {
  it('passes the current household role into the dialog props', () => {
    mockUseHouseholdRole.mockReturnValue({ data: 'member' })
    mockUseEntitlements.mockReturnValue({ data: freeEntitlements() })
    const { result } = renderHook(() => usePlanLimitGate())

    act(() => {
      result.current.checkActiveCount('accounts', 3)
    })
    expect(result.current.dialogProps?.role).toBe('member')
  })

  it('closeDialog clears dialogProps back to null', () => {
    mockUseEntitlements.mockReturnValue({ data: freeEntitlements() })
    const { result } = renderHook(() => usePlanLimitGate())

    act(() => {
      result.current.checkActiveCount('accounts', 3)
    })
    expect(result.current.dialogProps).not.toBeNull()

    act(() => {
      result.current.closeDialog()
    })
    expect(result.current.dialogProps).toBeNull()
  })
})
