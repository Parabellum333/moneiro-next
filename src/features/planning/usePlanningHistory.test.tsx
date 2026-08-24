import type { ReactNode } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DebtRatePeriodView } from './model'

const mocked = vi.hoisted(() => ({
  debtPage: vi.fn(),
  interestTotals: vi.fn(),
}))

vi.mock('@/features/finance/useFinance', () => ({
  useHousehold: () => ({ data: 'household-1' }),
}))
vi.mock('./planningHistoryService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./planningHistoryService')>()
  return {
    ...actual,
    listDebtRatePeriodsPage: mocked.debtPage,
    summarizeSavingsInterest: mocked.interestTotals,
  }
})

const { useDebtRatePeriodsPage, useSavingsInterestTotals } = await import('./usePlanningHistory')

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

const rate = (id: string, effective_from: string): DebtRatePeriodView => ({
  id, debt_detail_id: 'debt-detail-1', effective_from, annual_rate: '4.250000',
  source: 'manual', note: null,
})

beforeEach(() => {
  mocked.debtPage.mockReset()
  mocked.interestTotals.mockReset()
})

describe('useDebtRatePeriodsPage', () => {
  it('loads bounded pages in order and derives the next cursor from the last real row', async () => {
    mocked.debtPage
      .mockResolvedValueOnce({
        rows: [rate('r1', '2026-03-01'), rate('r2', '2026-02-01')],
        limit: 20, loadedCount: 2, isTruncated: true,
      })
      .mockResolvedValueOnce({
        rows: [rate('r3', '2026-01-01')],
        limit: 20, loadedCount: 1, isTruncated: false,
      })

    const { result } = renderHook(() => useDebtRatePeriodsPage('debt-detail-1'), { wrapper })
    await waitFor(() => expect(result.current.rows).toHaveLength(2))
    expect(result.current.hasNextPage).toBe(true)

    act(() => result.current.fetchNextPage())
    await waitFor(() => expect(result.current.rows).toHaveLength(3))

    expect(mocked.debtPage).toHaveBeenNthCalledWith(2, 'household-1', 'debt-detail-1', {
      date: '2026-02-01', id: 'r2',
    })
    expect(result.current.endReached).toBe(true)
    expect(result.current.rows.map((row) => row.id)).toEqual(['r1', 'r2', 'r3'])
  })

  it('classifies a first-page failure without inventing an empty complete history', async () => {
    mocked.debtPage.mockRejectedValue(new Error('database unavailable'))
    const { result } = renderHook(() => useDebtRatePeriodsPage('debt-detail-1'), { wrapper })
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.rows).toEqual([])
    expect(result.current.endReached).toBe(false)
  })
})

describe('useSavingsInterestTotals', () => {
  it('uses the whole-history aggregate independently of any page', async () => {
    mocked.interestTotals.mockResolvedValue([{
      savings_account_id: 'account-1', currency: 'RON', gross_amount: '10.0000',
      withholding_amount: '1.0000', fee_amount: '2.0000', net_amount: '7.0000', event_count: 250,
    }])
    const { result } = renderHook(() => useSavingsInterestTotals(), { wrapper })
    await waitFor(() => expect(result.current.data?.[0]?.event_count).toBe(250))
    expect(mocked.interestTotals).toHaveBeenCalledWith('household-1')
  })
})
