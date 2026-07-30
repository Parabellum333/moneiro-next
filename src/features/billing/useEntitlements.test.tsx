import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { useEntitlements } from './useEntitlements'
import type { HouseholdEntitlements } from './entitlementsService'

const mockUseHousehold = vi.fn()
vi.mock('@/features/finance/useFinance', () => ({
  useHousehold: () => mockUseHousehold(),
}))

const mockGetHouseholdEntitlements = vi.fn()
vi.mock('./entitlementsService', () => ({
  getHouseholdEntitlements: (householdId: string) => mockGetHouseholdEntitlements(householdId),
}))

function freeEntitlements(): HouseholdEntitlements {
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

function wrapper(queryClient: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  }
}

function makeQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } })
}

beforeEach(() => {
  mockUseHousehold.mockReset()
  mockGetHouseholdEntitlements.mockReset()
})

afterEach(() => {
  vi.clearAllMocks()
})

describe('useEntitlements', () => {
  it('resolves Free plan entitlements, keyed by household id', async () => {
    mockUseHousehold.mockReturnValue({ data: 'household-free' })
    mockGetHouseholdEntitlements.mockResolvedValue(freeEntitlements())
    const qc = makeQueryClient()

    const { result } = renderHook(() => useEntitlements(), { wrapper: wrapper(qc) })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data?.plan).toBe('free')
    expect(result.current.data?.accountsLimit).toBe(3)
    expect(mockGetHouseholdEntitlements).toHaveBeenCalledWith('household-free')
    expect(qc.getQueryData(['entitlements', 'household-free'])).toEqual(freeEntitlements())
  })

  it('resolves Pro plan entitlements with null (unlimited) limits', async () => {
    mockUseHousehold.mockReturnValue({ data: 'household-pro' })
    mockGetHouseholdEntitlements.mockResolvedValue(proEntitlements())
    const qc = makeQueryClient()

    const { result } = renderHook(() => useEntitlements(), { wrapper: wrapper(qc) })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data?.plan).toBe('pro')
    expect(result.current.data?.accountsLimit).toBeNull()
    expect(result.current.data?.budgetsLimit).toBeNull()
    expect(result.current.data?.recurringRulesLimit).toBeNull()
    expect(result.current.data?.goalsLimit).toBeNull()
    expect(result.current.data?.statementImportsLimit).toBeNull()
    expect(result.current.data?.receiptOcrLimit).toBeNull()
  })

  it('stays disabled and never calls the RPC when there is no resolved household', () => {
    mockUseHousehold.mockReturnValue({ data: undefined })
    const qc = makeQueryClient()

    const { result } = renderHook(() => useEntitlements(), { wrapper: wrapper(qc) })

    expect(result.current.fetchStatus).toBe('idle')
    expect(result.current.data).toBeUndefined()
    expect(mockGetHouseholdEntitlements).not.toHaveBeenCalled()
  })

  it('never leaks household A entitlements into household B — switching households fetches fresh, separately-keyed data', async () => {
    mockGetHouseholdEntitlements.mockImplementation((householdId: string) =>
      Promise.resolve(householdId === 'household-a' ? freeEntitlements() : proEntitlements()),
    )
    const qc = makeQueryClient()
    mockUseHousehold.mockReturnValue({ data: 'household-a' })

    const { result, rerender } = renderHook(() => useEntitlements(), { wrapper: wrapper(qc) })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data?.plan).toBe('free')

    // Switch households (e.g. the household query itself re-resolved to a
    // different id) — the query key changes, so react-query treats this as
    // an entirely separate cache entry rather than reusing household A's data.
    mockUseHousehold.mockReturnValue({ data: 'household-b' })
    rerender()

    await waitFor(() => expect(result.current.data?.plan).toBe('pro'))
    expect(qc.getQueryData(['entitlements', 'household-a'])).toEqual(freeEntitlements())
    expect(qc.getQueryData(['entitlements', 'household-b'])).toEqual(proEntitlements())
  })

  it('logout (queryClient.clear()) removes any cached entitlements — refetches rather than reusing stale data', async () => {
    mockUseHousehold.mockReturnValue({ data: 'household-1' })
    mockGetHouseholdEntitlements.mockResolvedValue(freeEntitlements())
    const qc = makeQueryClient()

    const { result } = renderHook(() => useEntitlements(), { wrapper: wrapper(qc) })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(qc.getQueryData(['entitlements', 'household-1'])).toBeDefined()

    // Mirrors AuthProvider's queryClient.clear() on SIGNED_OUT / a real user switch.
    qc.clear()
    expect(qc.getQueryData(['entitlements', 'household-1'])).toBeUndefined()

    mockGetHouseholdEntitlements.mockResolvedValue(proEntitlements())
    const { result: afterLogin } = renderHook(() => useEntitlements(), { wrapper: wrapper(qc) })
    await waitFor(() => expect(afterLogin.current.isSuccess).toBe(true))
    expect(afterLogin.current.data?.plan).toBe('pro')
  })

  it('surfaces an RPC error safely without crashing (no plan data is trusted on failure)', async () => {
    mockUseHousehold.mockReturnValue({ data: 'household-err' })
    mockGetHouseholdEntitlements.mockRejectedValue(new Error('rpc failed'))
    const qc = makeQueryClient()

    const { result } = renderHook(() => useEntitlements(), { wrapper: wrapper(qc) })

    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.data).toBeUndefined()
  })
})
