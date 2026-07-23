import { getSupabaseClient } from '@/lib/supabase/client'
import type { CategoryKind, CategoryView } from './model'

export async function listCategories(
  householdId: string,
): Promise<CategoryView[]> {
  const { data, error } = await getSupabaseClient()
    .from('categories')
    .select('id, key, name, kind, is_default, is_essential, is_archived')
    .eq('household_id', householdId)
    .order('is_default', { ascending: false })
    .order('key', { ascending: true })
    .returns<CategoryView[]>()
  if (error) throw error
  return data ?? []
}

export async function createCategory(
  householdId: string,
  name: string,
  kind: CategoryKind,
): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('categories')
    .insert({ household_id: householdId, name, kind, is_default: false })
  if (error) throw error
}

export async function archiveCategory(id: string): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('categories')
    .update({ is_archived: true })
    .eq('id', id)
  if (error) throw error
}
