import { getSupabaseClient } from '@/lib/supabase/client'
import type { CategoryKind, CategoryView } from './model'

export async function listCategories(householdId: string): Promise<CategoryView[]> {
  const { data, error } = await getSupabaseClient()
    .from('categories')
    .select('id, key, name, kind, is_default, is_essential, is_archived, icon, color, parent_id')
    .eq('household_id', householdId)
    .order('is_default', { ascending: false })
    .order('key', { ascending: true })
    .returns<CategoryView[]>()
  if (error) throw error
  return data ?? []
}

/**
 * Creates a CUSTOM category (Micro-etapa 5B.1). It never carries a `key` and is
 * never `is_default`, so it can never be mistaken for a seeded system category.
 * The name is trimmed here and the database enforces the rest: 1–60 non-blank
 * characters, and one name per household (case/whitespace-insensitive, archived
 * rows included) — a duplicate surfaces as a 23505 the caller can translate.
 */
export async function createCategory(
  householdId: string,
  name: string,
  kind: CategoryKind,
  parentId: string | null = null,
): Promise<void> {
  const trimmed = name.trim()
  if (trimmed === '') throw new Error('category name is required')
  const { error } = await getSupabaseClient()
    .from('categories')
    .insert({
      household_id: householdId,
      name: trimmed,
      kind,
      is_default: false,
      ...(parentId ? { parent_id: parentId } : {}),
    })
  if (error) throw error
}

/**
 * Soft-archives a custom category. Historical transactions keep their
 * `category_id` (the FK is untouched), so their label still resolves; the
 * category simply stops being offered for new entries. The database refuses
 * this for a system category.
 */
export async function archiveCategory(id: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('archive_category', {
    p_category_id: id,
  })
  if (error) throw error
}

/** Restores a custom category; historical transaction links are untouched. */
export async function restoreCategory(id: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('restore_category', {
    p_category_id: id,
  })
  if (error) throw error
}

/** Track C, CI-C10 — sets (or clears with null) a category’s icon and colour. */
export async function setCategoryVisual(
  id: string,
  visual: { icon: string | null; color: string | null },
): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('categories')
    .update({ icon: visual.icon, color: visual.color })
    .eq('id', id)
  if (error) throw error
}
