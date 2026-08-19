import { describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'

/**
 * Premium 1.0 Gate 9b-d-a — the ledger query's wiring.
 *
 * Two properties matter here and neither is visible from the service:
 * the query must not run unscoped, and its cache entry must be reachable by
 * the invalidation every existing write already performs.
 */

const state = vi.hoisted(() => ({
  householdId: 'hh-1' as string | undefined,
  calls: [] as { householdId: string; accountId: string }[],
}))

vi.mock('@/features/finance/useFinance', () => ({
  useHousehold: () => ({ data: state.householdId }),
}))

vi.mock('./ledgerService', () => ({
  listAccountLedger: (householdId: string, accountId: string) => {
    state.calls.push({ householdId, accountId })
    return Promise.resolve({ rows: [], limit: 100, loadedCount: 0, isTruncated: false })
  },
}))

const { useAccountLedger } = await import('./useLedger')

function wrapper(client: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>
  }
}

// `householdId` has no default on purpose: passing `undefined` explicitly to a
// defaulted parameter would silently restore 'hh-1' and the no-household test
// would pass while proving nothing.
function setup(accountId: string | undefined, householdId?: string | undefined) {
  state.householdId = arguments.length > 1 ? householdId : 'hh-1'
  state.calls = []
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const hook = renderHook(() => useAccountLedger(accountId), { wrapper: wrapper(client) })
  return { client, hook }
}

describe('useAccountLedger', () => {
  it('reads the ledger for exactly the household and account it was given', async () => {
    setup('acc-1')
    await waitFor(() => expect(state.calls).toHaveLength(1))
    expect(state.calls[0]).toEqual({ householdId: 'hh-1', accountId: 'acc-1' })
  })

  it('does not run at all without an account', async () => {
    const { hook } = setup(undefined)
    await waitFor(() => expect(hook.result.current.fetchStatus).toBe('idle'))
    expect(state.calls).toHaveLength(0)
  })

  it('does not run at all without a household', async () => {
    const { hook } = setup('acc-1', undefined)
    await waitFor(() => expect(hook.result.current.fetchStatus).toBe('idle'))
    expect(state.calls).toHaveLength(0)
  })

  it('keys the cache by household AND account, so two accounts never share one', async () => {
    const { client } = setup('acc-1')
    await waitFor(() => expect(state.calls).toHaveLength(1))
    const keys = client.getQueryCache().getAll().map((q) => q.queryKey)
    expect(keys).toHaveLength(1)
    expect(keys[0]).toContain('hh-1')
    expect(keys[0]).toContain('acc-1')
  })

  it('is invalidated by the existing finance invalidation, which targets ["transactions"]', async () => {
    const { client } = setup('acc-1')
    await waitFor(() => expect(state.calls).toHaveLength(1))

    // Exactly what `useInvalidateFinance()` does after every write.
    await client.invalidateQueries({ queryKey: ['transactions'] })

    await waitFor(() => expect(state.calls.length).toBeGreaterThan(1))
  })
})
