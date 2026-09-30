import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useHousehold } from './useFinance'
import { listTagsFor, saveTransactionTags } from './tagsService'

const KEY = 'transaction-tags'

/** Track C, CI-C2 — tags for a bounded set of visible transactions. */
export function useTransactionTags(transactionIds: readonly string[]) {
  const ids = [...transactionIds].sort()
  return useQuery({
    queryKey: [KEY, ids],
    queryFn: () => listTagsFor(ids),
    enabled: ids.length > 0,
    staleTime: 60_000,
  })
}

export function useSaveTransactionTags() {
  const household = useHousehold()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ transactionId, before, after }: { transactionId: string; before: string[]; after: string[] }) =>
      saveTransactionTags(household.data!, transactionId, before, after),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [KEY] }),
  })
}
