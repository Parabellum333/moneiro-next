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
