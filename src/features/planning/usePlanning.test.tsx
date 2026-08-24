import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const recurring = vi.hoisted(() => ({
  listRules: vi.fn(),
  generateOccurrences: vi.fn(),
}))

vi.mock('@/features/finance/useFinance', () => ({
  useHousehold: () => ({ data: 'household-1' }),
}))

vi.mock('./recurringService', () => ({
  createRule: vi.fn(),
  generateOccurrences: recurring.generateOccurrences,
  listOccurrences: vi.fn(),
  listRules: recurring.listRules,
  markOccurrencePaid: vi.fn(),
  markOccurrenceSkipped: vi.fn(),
  restoreOccurrence: vi.fn(),
  setRuleStatus: vi.fn(),
  updateRule: vi.fn(),
}))

import { useEnsureHorizon } from './usePlanning'

function wrapper(client: QueryClient) {
  return function QueryWrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>
  }
}

function newClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
}

beforeEach(() => {
  recurring.listRules.mockReset().mockResolvedValue([{ id: 'rule-1', status: 'active' }])
  recurring.generateOccurrences.mockReset().mockResolvedValue(1)
})

describe('useEnsureHorizon — Gate 20-b role-aware execution', () => {
  it('does not execute the generation RPC when the caller disables writes', async () => {
    const { result } = renderHook(
      () => useEnsureHorizon(62, '2026-06-16', false),
      { wrapper: wrapper(newClient()) },
    )

    await waitFor(() => expect(recurring.listRules).toHaveBeenCalledTimes(1))
    expect(result.current.fetchStatus).toBe('idle')
    expect(recurring.generateOccurrences).not.toHaveBeenCalled()
  })

  it('preserves occurrence generation for a caller with write access', async () => {
    const { result } = renderHook(
      () => useEnsureHorizon(62, '2026-06-16', true),
      { wrapper: wrapper(newClient()) },
    )

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(recurring.generateOccurrences).toHaveBeenCalledTimes(1)
    expect(recurring.generateOccurrences).toHaveBeenCalledWith('rule-1', '2026-08-17')
  })
})
