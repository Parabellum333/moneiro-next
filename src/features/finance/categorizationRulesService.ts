import { getSupabaseClient } from '@/lib/supabase/client'
import type { CategorizationRule, RuleMatchField } from './categorizationRules'

/** Track C, CI-C1 — household categorization rules (RLS-scoped table). */

const MATCH_FIELDS: readonly RuleMatchField[] = ['merchant', 'description', 'any']

function toRule(row: {
  id: string
  pattern: string
  match_field: string
  category_id: string
  priority: number
  enabled: boolean
  created_at: string
}): CategorizationRule {
  const field = MATCH_FIELDS.includes(row.match_field as RuleMatchField)
    ? (row.match_field as RuleMatchField)
    : 'any'
  return { ...row, match_field: field }
}

export async function listCategorizationRules(householdId: string): Promise<CategorizationRule[]> {
  const { data, error } = await getSupabaseClient()
    .from('categorization_rules')
    .select('id, pattern, match_field, category_id, priority, enabled, created_at')
    .eq('household_id', householdId)
    .order('priority', { ascending: true })
    .order('created_at', { ascending: true })
  if (error) throw error
  return (data ?? []).map(toRule)
}

export interface CategorizationRuleInput {
  pattern: string
  matchField: RuleMatchField
  categoryId: string
  priority?: number
  enabled?: boolean
}

export async function createCategorizationRule(
  householdId: string,
  input: CategorizationRuleInput,
): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('categorization_rules')
    .insert({
      household_id: householdId,
      pattern: input.pattern.trim(),
      match_field: input.matchField,
      category_id: input.categoryId,
      priority: input.priority ?? 100,
      enabled: input.enabled ?? true,
    })
  if (error) throw error
}

export async function updateCategorizationRule(
  id: string,
  patch: Partial<CategorizationRuleInput>,
): Promise<void> {
  const row: {
    pattern?: string
    match_field?: string
    category_id?: string
    priority?: number
    enabled?: boolean
  } = {}
  if (patch.pattern !== undefined) row.pattern = patch.pattern.trim()
  if (patch.matchField !== undefined) row.match_field = patch.matchField
  if (patch.categoryId !== undefined) row.category_id = patch.categoryId
  if (patch.priority !== undefined) row.priority = patch.priority
  if (patch.enabled !== undefined) row.enabled = patch.enabled
  const { error } = await getSupabaseClient().from('categorization_rules').update(row).eq('id', id)
  if (error) throw error
}

export async function deleteCategorizationRule(id: string): Promise<void> {
  const { error } = await getSupabaseClient().from('categorization_rules').delete().eq('id', id)
  if (error) throw error
}
