import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useHousehold } from './useFinance'
import {
  createCategorizationRule,
  deleteCategorizationRule,
  listCategorizationRules,
  updateCategorizationRule,
} from './categorizationRulesService'
import type { CategorizationRuleInput } from './categorizationRulesService'

const KEY = 'categorization-rules'

export function useCategorizationRules() {
  const household = useHousehold()
  return useQuery({
    queryKey: [KEY, household.data],
    queryFn: () => listCategorizationRules(household.data!),
    enabled: Boolean(household.data),
    staleTime: 60_000,
  })
}

function useInvalidate() {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: [KEY] })
}

export function useCreateCategorizationRule() {
  const household = useHousehold()
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (input: CategorizationRuleInput) => createCategorizationRule(household.data!, input),
    onSuccess: invalidate,
  })
}

export function useUpdateCategorizationRule() {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<CategorizationRuleInput> }) =>
      updateCategorizationRule(id, patch),
    onSuccess: invalidate,
  })
}

export function useDeleteCategorizationRule() {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (id: string) => deleteCategorizationRule(id),
    onSuccess: invalidate,
  })
}
