import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useHousehold } from '@/features/finance/useFinance'
import { useProfileToday } from '@/features/profile/useProfileToday'
import { listTransactionsPage } from '@/features/money/transactionsPageService'
import type { PagedTransaction, TransactionCursor } from '@/features/money/transactionsPageService'
import { useRecurringRules } from './usePlanning'
import { addDays } from './safeToSpend'
import { DETECTION_LOOKBACK_DAYS, detectRecurring, monthlyTotals } from './recurringDetection'
import type { MonthlyTotal, RecurringCandidate } from './recurringDetection'

/** Pages of 100 expenses read at most (the list RPC caps each page at 100). */
export const DETECTION_MAX_PAGES = 5

const DISMISSED_PREFIX = 'moneiro.recurring-dismissed.v1.'

/**
 * Dismissed suggestions are a per-browser convenience ("not a subscription"),
 * never financial state, so they live in local storage. Every access is
 * guarded: private mode or blocked storage simply shows the suggestion again.
 */
export interface DismissedStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

function browserStorage(): DismissedStorage | null {
  try {
    return typeof window === 'undefined' ? null : (window.localStorage ?? null)
  } catch {
    return null
  }
}

export function readDismissed(
  householdId: string | undefined | null,
  storage: DismissedStorage | null = browserStorage(),
): Set<string> {
  if (!householdId || !storage) return new Set()
  try {
    const raw = storage.getItem(`${DISMISSED_PREFIX}${householdId}`)
    const parsed: unknown = raw ? JSON.parse(raw) : []
    return new Set(Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [])
  } catch {
    return new Set()
  }
}

function writeDismissed(
  householdId: string,
  keys: Set<string>,
  storage: DismissedStorage | null = browserStorage(),
): void {
  if (!storage) return
  try {
    storage.setItem(`${DISMISSED_PREFIX}${householdId}`, JSON.stringify([...keys]))
  } catch {
    // Storage unavailable: the dismissal lasts for this session only.
  }
}

async function readExpenses(householdId: string, from: string, to: string) {
  const rows: PagedTransaction[] = []
  let cursor: TransactionCursor | null = null
  let truncated = false
  for (let page = 0; page < DETECTION_MAX_PAGES; page += 1) {
    const result = await listTransactionsPage(
      householdId,
      {
        accountId: null,
        categoryId: null,
        withoutCategory: false,
        type: 'expense',
        currency: null,
        from,
        to,
        search: null,
      },
      cursor,
    )
    rows.push(...result.rows)
    truncated = result.isTruncated
    const last = result.rows[result.rows.length - 1]
    if (!result.isTruncated || !last) break
    cursor = { occurredAt: last.occurred_at, createdAt: last.created_at, id: last.id }
  }
  return { rows, truncated }
}

export interface RecurringDetection {
  isLoading: boolean
  isError: boolean
  candidates: RecurringCandidate[]
  totals: MonthlyTotal[]
  /** True when older history exists beyond the pages read. */
  truncated: boolean
  dismiss: (key: string) => void
  retry: () => void
}

/**
 * Track C, CI-A2 — reads up to 500 expenses from the last 400 days through
 * the existing bounded list RPC and runs the pure detector over them.
 */
export function useRecurringDetection(): RecurringDetection {
  const household = useHousehold()
  const householdId = household.data
  const today = useProfileToday()
  const rules = useRecurringRules()
  const from = addDays(today, -DETECTION_LOOKBACK_DAYS)
  const [dismissed, setDismissed] = useState<{ id: string | null | undefined; keys: Set<string> }>(() => ({
    id: householdId,
    keys: readDismissed(householdId),
  }))
  const dismissedKeys = dismissed.id === householdId ? dismissed.keys : readDismissed(householdId)

  const expenses = useQuery({
    queryKey: ['recurring-detection', householdId, from, today],
    queryFn: () => readExpenses(householdId!, from, today),
    enabled: Boolean(householdId),
    staleTime: 5 * 60_000,
  })

  const candidates =
    expenses.data && rules.data
      ? detectRecurring({
          today,
          transactions: expenses.data.rows,
          existingRules: rules.data,
          dismissedKeys,
        })
      : []

  return {
    isLoading: expenses.isLoading || rules.isLoading,
    isError: expenses.isError || rules.isError,
    candidates,
    totals: monthlyTotals(candidates),
    truncated: expenses.data?.truncated ?? false,
    dismiss: (key) => {
      if (!householdId) return
      const next = new Set(dismissedKeys)
      next.add(key)
      writeDismissed(householdId, next)
      setDismissed({ id: householdId, keys: next })
    },
    retry: () => {
      void expenses.refetch()
      void rules.refetch()
    },
  }
}
