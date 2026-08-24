import { getSupabaseClient } from '@/lib/supabase/client'
import type { AccountInsert } from '@/lib/supabase/database.types'
import type { AccountType, AccountView } from './model'

// initial_balance is money (a decimal string). PostgREST accepts strings for
// numeric columns; we cast at the boundary so the app never uses money floats.
function asAccountWrite(row: Record<string, unknown>): AccountInsert {
  return row as unknown as AccountInsert
}

export interface AccountInput {
  name: string
  type: AccountType
  currency: string
  initial_balance: string
  institution: string | null
  include_in_net_worth: boolean
  is_liability: boolean
  available_for_spending: boolean
  /** Checking overdraft credit line (decimal string); null otherwise. */
  overdraft_limit?: string | null
}

interface AccountRowText {
  id: string
  name: string
  type: AccountType
  currency: string
  initial_balance: string
  institution: string | null
  include_in_net_worth: boolean
  is_liability: boolean
  available_for_spending: boolean
  is_archived: boolean
  overdraft_limit: string | null
}

/**
 * Lists a household's accounts with their derived current balance. Money
 * columns are cast to text in the query so values arrive as exact decimal
 * strings, never floats.
 */
export async function listAccounts(householdId: string): Promise<AccountView[]> {
  const supabase = getSupabaseClient()

  const [accountsRes, balancesRes] = await Promise.all([
    supabase
      .from('accounts')
      .select(
        'id, name, type, currency, initial_balance::text, institution, include_in_net_worth, is_liability, available_for_spending, is_archived, overdraft_limit::text',
      )
      .eq('household_id', householdId)
      .order('created_at', { ascending: true })
      .returns<AccountRowText[]>(),
    supabase
      .from('account_balances')
      .select('account_id, balance::text')
      .eq('household_id', householdId)
      .returns<{ account_id: string; balance: string }[]>(),
  ])

  if (accountsRes.error) throw accountsRes.error
  if (balancesRes.error) throw balancesRes.error

  const balanceById = new Map(
    (balancesRes.data ?? []).map((b) => [b.account_id, b.balance]),
  )

  return (accountsRes.data ?? []).map((a) => ({
    ...a,
    balance: balanceById.get(a.id) ?? a.initial_balance,
  }))
}

export async function createAccount(
  householdId: string,
  input: AccountInput,
): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('accounts')
    .insert(asAccountWrite({ household_id: householdId, ...input }))
  if (error) throw error
}

export async function updateAccount(
  id: string,
  input: AccountInput,
): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('accounts')
    .update(asAccountWrite({ ...input }))
    .eq('id', id)
  if (error) throw error
}

/** Archives (never physically deletes) an account. */
export async function archiveAccount(id: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('archive_account', {
    p_account_id: id,
  })
  if (error) throw error
}

/** Restores an archived account without changing its balance or history. */
export async function restoreAccount(id: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('restore_account', {
    p_account_id: id,
  })
  if (error) throw error
}
