import { getSupabaseClient } from '@/lib/supabase/client'

/**
 * Idempotently ensures the caller's personal household, owner membership and
 * default categories exist, returning the household id. Backed by the
 * SECURITY INVOKER `ensure_personal_setup` function.
 */
export async function ensurePersonalHousehold(): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('ensure_personal_setup')
  if (error) throw error
  if (!data) throw new Error('No household returned')
  return data as string
}

export type HouseholdRole = 'owner' | 'admin' | 'member' | 'viewer'

/**
 * The caller's role in a household (RLS lets a user read only their own
 * membership row). Returns null when there is no membership. Used purely to gate
 * write affordances in the UI — the database RLS remains the real authority.
 */
export async function getHouseholdRole(
  householdId: string,
  userId: string,
): Promise<HouseholdRole | null> {
  const { data, error } = await getSupabaseClient()
    .from('household_members')
    .select('role')
    .eq('household_id', householdId)
    .eq('user_id', userId)
    .maybeSingle()
  if (error) throw error
  return (data?.role as HouseholdRole | undefined) ?? null
}
