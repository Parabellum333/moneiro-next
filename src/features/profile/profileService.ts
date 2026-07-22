import { getSupabaseClient } from '@/lib/supabase/client'
import type { ProfileRow, ProfileUpdate } from '@/lib/supabase/database.types'

/**
 * Fetches the caller's profile, creating an empty one on first sight. The
 * insert is idempotent (ON CONFLICT DO NOTHING) and always uses the caller's
 * own id, which RLS additionally enforces server-side.
 */
export async function ensureProfile(userId: string): Promise<ProfileRow> {
  const supabase = getSupabaseClient()

  const { error: upsertError } = await supabase
    .from('profiles')
    .upsert({ id: userId }, { onConflict: 'id', ignoreDuplicates: true })
  if (upsertError) throw upsertError

  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .single()
  if (error) throw error
  return data
}

/** Updates the caller's profile. `id` and timestamps are never writable. */
export async function updateProfile(
  userId: string,
  patch: ProfileUpdate,
): Promise<ProfileRow> {
  const supabase = getSupabaseClient()
  const { data, error } = await supabase
    .from('profiles')
    .update(patch)
    .eq('id', userId)
    .select('*')
    .single()
  if (error) throw error
  return data
}
