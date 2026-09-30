import { getSupabaseClient } from '@/lib/supabase/client'

/** Track C, CI-C6 — household transaction templates (RLS-scoped table). */

export interface TransactionTemplate {
  id: string
  name: string
  type: 'expense' | 'income'
  /** Exact decimal string (read as text, never a float). */
  amount: string
  currency: string
  account_id: string
  category_id: string | null
  merchant: string | null
  position: number
}

const SELECT = 'id, name, type, amount::text, currency, account_id, category_id, merchant, position'

type Row = Omit<TransactionTemplate, 'type'> & { type: string }

function toTemplate(row: Row): TransactionTemplate {
  return { ...row, type: row.type === 'income' ? 'income' : 'expense' }
}

export async function listTemplates(householdId: string): Promise<TransactionTemplate[]> {
  const { data, error } = await getSupabaseClient()
    .from('transaction_templates')
    .select(SELECT)
    .eq('household_id', householdId)
    .order('position', { ascending: true })
    .order('created_at', { ascending: true })
    .returns<Row[]>()
  if (error) throw error
  return (data ?? []).map(toTemplate)
}

export interface TemplateInput {
  name: string
  type: 'expense' | 'income'
  amount: string
  currency: string
  accountId: string
  categoryId: string | null
}

export async function createTemplate(householdId: string, input: TemplateInput): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('transaction_templates')
    .insert({
      household_id: householdId,
      name: input.name.trim(),
      type: input.type,
      // The column is numeric; the decimal string crosses as-is (never parsed to a float).
      amount: input.amount as unknown as number,
      currency: input.currency,
      account_id: input.accountId,
      category_id: input.categoryId,
    })
  if (error) throw error
}

export async function deleteTemplate(id: string): Promise<void> {
  const { error } = await getSupabaseClient().from('transaction_templates').delete().eq('id', id)
  if (error) throw error
}
