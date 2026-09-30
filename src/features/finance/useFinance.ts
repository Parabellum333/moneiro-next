import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/features/auth/AuthProvider'
import { ensurePersonalHousehold, getHouseholdRole } from './householdService'
import {
  archiveAccount,
  createAccount,
  listAccounts,
  restoreAccount,
  updateAccount,
} from './accountsService'
import type { AccountInput } from './accountsService'
import {
  createAccountWithDebt,
  updateAccountWithDebt,
} from '@/features/planning/debtService'
import type {
  DebtAccountCore,
  DebtTermsInput,
} from '@/features/planning/debtService'
import {
  archiveSavings,
  createAccountWithSavings,
  listSavings,
  updateAccountWithSavings,
} from './savingsService'
import type { SavingsAccountCore, SavingsTermsInput } from './savingsService'
import {
  archiveCategory,
  createCategory,
  listCategories,
  restoreCategory,
  setCategoryVisual,
} from './categoriesService'
import {
  archiveTransaction,
  createIncomeOrExpense,
  createTransfer,
  listTransactions,
  restoreTransaction,
  updateAdjustment,
  updateIncomeOrExpense,
  updateTransfer,
} from './transactionsService'
import type {
  AdjustmentEdit,
  IncomeExpenseEdit,
  IncomeExpenseInput,
  TransferEdit,
  TransferInput,
} from './transactionsService'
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

/** The current user's role in their household (for gating write affordances). */
export function useHouseholdRole() {
  const { user } = useAuth()
  const household = useHousehold()
  const householdId = household.data
  const userId = user?.id
  return useQuery({
    queryKey: ['household-role', householdId, userId],
    queryFn: () => getHouseholdRole(householdId!, userId!),
    enabled: Boolean(householdId && userId),
    staleTime: 60_000,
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

export function useSavings() {
  const household = useHousehold()
  const householdId = household.data
  return useQuery({
    queryKey: ['savings', householdId],
    queryFn: () => listSavings(householdId!),
    enabled: Boolean(householdId),
  })
}

/** Invalidates the finance queries whose values a write can change. Includes
 *  the product-detail queries (debts/savings) so account changes refresh them. */
function useInvalidateFinance() {
  const queryClient = useQueryClient()
  return () => {
    for (const key of [
      'accounts',
      'transactions',
      'categories',
      'debts',
      'savings',
    ]) {
      void queryClient.invalidateQueries({ queryKey: [key] })
    }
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

export function useRestoreAccount() {
  const invalidate = useInvalidateFinance()
  return useMutation({
    mutationFn: (id: string) => restoreAccount(id),
    onSuccess: invalidate,
  })
}

// --- Smart product accounts (atomic account + details) ----------------------

export function useCreateAccountWithDebt() {
  const household = useHousehold()
  const invalidate = useInvalidateFinance()
  return useMutation({
    mutationFn: ({
      core,
      terms,
    }: {
      core: DebtAccountCore & {
        type: 'card' | 'loan' | 'other'
        currency: string
        currentBalance: string
      }
      terms: DebtTermsInput
    }) => createAccountWithDebt(household.data!, core, terms),
    onSuccess: invalidate,
  })
}

export function useUpdateAccountWithDebt() {
  const invalidate = useInvalidateFinance()
  return useMutation({
    mutationFn: ({
      accountId,
      core,
      terms,
    }: {
      accountId: string
      core: DebtAccountCore
      terms: DebtTermsInput
    }) => updateAccountWithDebt(accountId, core, terms),
    onSuccess: invalidate,
  })
}

export function useCreateAccountWithSavings() {
  const household = useHousehold()
  const invalidate = useInvalidateFinance()
  return useMutation({
    mutationFn: ({
      core,
      terms,
    }: {
      core: SavingsAccountCore & { currency: string; currentBalance: string }
      terms: SavingsTermsInput
    }) => createAccountWithSavings(household.data!, core, terms),
    onSuccess: invalidate,
  })
}

export function useUpdateAccountWithSavings() {
  const invalidate = useInvalidateFinance()
  return useMutation({
    mutationFn: ({
      accountId,
      core,
      terms,
    }: {
      accountId: string
      core: SavingsAccountCore
      terms: SavingsTermsInput
    }) => updateAccountWithSavings(accountId, core, terms),
    onSuccess: invalidate,
  })
}

export function useArchiveSavings() {
  const invalidate = useInvalidateFinance()
  return useMutation({
    mutationFn: (id: string) => archiveSavings(id),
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

/** Micro-etapa 5B.1 — edits an existing income/expense (F-01). Same invalidation
 *  fan-out as every other write, so balances, budgets and safe-to-spend refresh
 *  from the database rather than being patched client-side. */
export function useUpdateIncomeExpense() {
  const invalidate = useInvalidateFinance()
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: IncomeExpenseEdit }) =>
      updateIncomeOrExpense(id, input),
    onSuccess: invalidate,
  })
}

/** Edits a transfer — one row, both legs, one statement (F-01). */
export function useUpdateTransfer() {
  const invalidate = useInvalidateFinance()
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: TransferEdit }) =>
      updateTransfer(id, input),
    onSuccess: invalidate,
  })
}

/** Edits an adjustment — amount/date/reason only; type, category and currency
 *  never move (F-01). */
export function useUpdateAdjustment() {
  const invalidate = useInvalidateFinance()
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: AdjustmentEdit }) =>
      updateAdjustment(id, input),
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

export function useRestoreTransaction() {
  const invalidate = useInvalidateFinance()
  return useMutation({
    mutationFn: (id: string) => restoreTransaction(id),
    onSuccess: invalidate,
  })
}

export function useCreateCategory() {
  const household = useHousehold()
  const invalidate = useInvalidateFinance()
  return useMutation({
    mutationFn: ({ name, kind, parentId }: { name: string; kind: CategoryKind; parentId?: string | null }) =>
      createCategory(household.data!, name, kind, parentId ?? null),
    onSuccess: invalidate,
  })
}

/** Track C, CI-C10 — restyle a category (icon + colour). */
export function useSetCategoryVisual() {
  const invalidate = useInvalidateFinance()
  return useMutation({
    mutationFn: ({ id, icon, color }: { id: string; icon: string | null; color: string | null }) =>
      setCategoryVisual(id, { icon, color }),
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

export function useRestoreCategory() {
  const invalidate = useInvalidateFinance()
  return useMutation({
    mutationFn: (id: string) => restoreCategory(id),
    onSuccess: invalidate,
  })
}
