import { useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useHousehold } from './useFinance'
import { buildReviewInbox } from './reviewInbox'
import { listReviewCandidates, markReviewed, setCategoryForTransactions } from './reviewService'

const KEY = 'review-inbox'

/** Track C, CI-C5 — the transactions waiting in the "To review" inbox. */
export function useReviewInbox() {
  const household = useHousehold()
  const householdId = household.data ?? null
  const query = useQuery({
    queryKey: [KEY, householdId],
    queryFn: () => listReviewCandidates(householdId!),
    enabled: Boolean(householdId),
    staleTime: 30_000,
  })
  const items = useMemo(
    () => (query.data ? buildReviewInbox(query.data.transactions, query.data.reviewed) : []),
    [query.data],
  )
  return { ...query, items }
}

/** Bulk actions. Both refresh every query: a category change moves totals. */
export function useReviewActions() {
  const household = useHousehold()
  const queryClient = useQueryClient()
  const refresh = () => queryClient.invalidateQueries()
  const markDone = useMutation({
    mutationFn: (ids: string[]) => markReviewed(household.data!, ids),
    onSuccess: refresh,
  })
  const setCategory = useMutation({
    mutationFn: ({ ids, categoryId }: { ids: string[]; categoryId: string }) =>
      setCategoryForTransactions(household.data!, ids, categoryId),
    onSuccess: refresh,
  })
  return { markDone, setCategory }
}
