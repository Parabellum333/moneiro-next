import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/features/auth/AuthProvider'
import { ensurePersonalHousehold } from './householdService'
import {
  archiveAccount,
  createAccount,
  listAccounts,
  updateAccount,
} from './accountsService'
import type { AccountInput } from './accountsService'
import { archiveCategory, createCategory, listCategories } from './categoriesService'
import {
  archiveTransaction,
  createIncomeOrExpense,
  createTransfer,
  listTransactions,
} from './transactionsService'
import type { IncomeExpenseInput, TransferInput } from './transactionsService'
import type { CategoryKind } from './model'

export function useHousehold() {
  const { user } = useAuth()
  return useQuery({
    queryKey: ['household', user?.id],
    queryFn: ensurePersonalHousehold,
    enabled: Boolean(user?.id),
    staleTime: Infinity,
    // Bootstrap must not retry-loop on failure: fail fast and let the user
    // retry explicitly (see HouseholdGate).
    retry: false,
  })
}

export function useAccounts() {
  const household = useHousehold()
  const householdId = household.data
  return useQuery({
    queryKey: ['accounts', householdId],
    queryFn: () => listAccounts(householdId!),
    enabled: Boolean(householdId),
  })
}

export function useCategories() {
  const household = useHousehold()
  const householdId = household.data
  return useQuery({
    queryKey: ['categories', householdId],
    queryFn: () => listCategories(householdId!),
    enabled: Boolean(householdId),
    staleTime: 60_000,
  })
}

export function useTransactions() {
  const household = useHousehold()
  const householdId = household.data
  return useQuery({
    queryKey: ['transactions', householdId],
    queryFn: () => listTransactions(householdId!),
    enabled: Boolean(householdId),
  })
}

/** Invalidates the finance queries whose values a write can change. */
function useInvalidateFinance() {
  const queryClient = useQueryClient()
  return () => {
    void queryClient.invalidateQueries({ queryKey: ['accounts'] })
    void queryClient.invalidateQueries({ queryKey: ['transactions'] })
    void queryClient.invalidateQueries({ queryKey: ['categories'] })
  }
}

export function useCreateAccount() {
  const household = useHousehold()
  const invalidate = useInvalidateFinance()
  return useMutation({
    mutationFn: (input: AccountInput) => createAccount(household.data!, input),
    onSuccess: invalidate,
  })
}

export function useUpdateAccount() {
  const invalidate = useInvalidateFinance()
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: AccountInput }) =>
      updateAccount(id, input),
    onSuccess: invalidate,
  })
}

export function useArchiveAccount() {
  const invalidate = useInvalidateFinance()
  return useMutation({
    mutationFn: (id: string) => archiveAccount(id),
    onSuccess: invalidate,
  })
}

export function useCreateIncomeExpense() {
  const household = useHousehold()
  const invalidate = useInvalidateFinance()
  return useMutation({
    mutationFn: (input: IncomeExpenseInput) =>
      createIncomeOrExpense(household.data!, input),
    onSuccess: invalidate,
  })
}

export function useCreateTransfer() {
  const household = useHousehold()
  const invalidate = useInvalidateFinance()
  return useMutation({
    mutationFn: (input: TransferInput) => createTransfer(household.data!, input),
    onSuccess: invalidate,
  })
}

export function useArchiveTransaction() {
  const invalidate = useInvalidateFinance()
  return useMutation({
    mutationFn: (id: string) => archiveTransaction(id),
    onSuccess: invalidate,
  })
}

export function useCreateCategory() {
  const household = useHousehold()
  const invalidate = useInvalidateFinance()
  return useMutation({
    mutationFn: ({ name, kind }: { name: string; kind: CategoryKind }) =>
      createCategory(household.data!, name, kind),
    onSuccess: invalidate,
  })
}

export function useArchiveCategory() {
  const invalidate = useInvalidateFinance()
  return useMutation({
    mutationFn: (id: string) => archiveCategory(id),
    onSuccess: invalidate,
  })
}
