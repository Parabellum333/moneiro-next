import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useHousehold } from './useFinance'
import { createTemplate, deleteTemplate, listTemplates } from './templatesService'
import type { TemplateInput } from './templatesService'

const KEY = 'transaction-templates'

/** Track C, CI-C6 — household transaction templates. */
export function useTemplates() {
  const household = useHousehold()
  return useQuery({
    queryKey: [KEY, household.data],
    queryFn: () => listTemplates(household.data!),
    enabled: Boolean(household.data),
    staleTime: 60_000,
  })
}

export function useCreateTemplate() {
  const household = useHousehold()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: TemplateInput) => createTemplate(household.data!, input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [KEY] }),
  })
}

export function useDeleteTemplate() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => deleteTemplate(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [KEY] }),
  })
}
