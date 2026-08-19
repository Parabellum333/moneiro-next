import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useHousehold } from '@/features/finance/useFinance'
import { useProfile } from '@/features/profile/useProfile'
import { useProfileToday } from '@/features/profile/useProfileToday'
import { essentialSpendWindow } from './domain/essentialWindow'
import type { EssentialWindow } from './domain/essentialWindow'
import { summarizeEssentialSpend } from './essentialSpendService'
import type { EssentialSpendSummary } from './essentialSpendService'

/**
 * Premium 1.0 Gate 9b-e-d-b — the Emergency Fund's spending input.
 *
 * Deliberately NOT `useTransactions()`. That query is household-wide and capped
 * at 100 rows, and the cap is applied before any essential/date narrowing, so
 * the rows the average needs may simply never arrive. This hook asks the
 * database for the totals instead, and the answer does not depend on how many
 * transactions precede the ones being averaged.
 *
 * The key starts with `'transactions'` on purpose: `useInvalidateFinance()`
 * already invalidates that prefix and TanStack matches by key PREFIX, so every
 * existing write — create, edit, archive, import, reconcile — refreshes this
 * summary without one new invalidation call, and none can be forgotten. Unlike
 * the ledger, this is a plain query rather than an infinite one, so a normal
 * invalidation IS a full refetch here; no reset shim is needed.
 *
 * The window is part of the key, so the household reporting day rolling over
 * produces a new entry rather than silently reusing yesterday's answer.
 */
const CONTRACT_VERSION = 'essential-v1'

export interface EssentialSpendState {
  data: EssentialSpendSummary | null
  window: EssentialWindow
  /** The FIRST load, with nothing to show yet. */
  isLoading: boolean
  /** The first load failed: there is no summary at all. */
  isError: boolean
  /**
   * A refetch failed while a previous summary is still on screen. A different
   * state from `isError`, and it must never be rendered as one — the figures
   * shown are real, merely not the newest.
   */
  isStaleError: boolean
  error: Error | null
  refetch: () => void
}

export function useEssentialSpend(): EssentialSpendState {
  const household = useHousehold()
  const householdId = household.data
  const profile = useProfile()
  const today = useProfileToday()

  // `useProfileToday()` answers with the BROWSER zone while the profile is in
  // flight, and only switches to the household zone once it lands. Querying
  // before then would compute a window from a day that may be off by one, so
  // the query waits for the real profile rather than racing it.
  const profileReady = profile.isSuccess

  const window = essentialSpendWindow(today)

  const query = useQuery<EssentialSpendSummary, Error>({
    queryKey: [
      'transactions',
      householdId,
      'essential-spend',
      window.since,
      window.until,
      CONTRACT_VERSION,
    ],
    queryFn: () => summarizeEssentialSpend(householdId!, window),
    enabled: Boolean(householdId) && profileReady,
    // Across a day rollover the key changes; showing the previous window's
    // figures for the moment it takes to refetch is far better than blanking
    // the panel and re-running the "insufficient history" copy.
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  })

  const hasData = query.data !== undefined

  return {
    data: query.data ?? null,
    window,
    // No summary and no failure means the panel is still waiting — whether
    // because the query is in flight or because it is still gated on the
    // profile. Both look the same to the reader and should.
    isLoading: !hasData && !query.isError,
    isError: query.isError && !hasData,
    isStaleError: query.isError && hasData,
    error: query.error ?? null,
    refetch: () => {
      void query.refetch()
    },
  }
}
