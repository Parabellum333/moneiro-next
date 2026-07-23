import { getSupabaseClient } from '@/lib/supabase/client'
import type { DebtDetailInsert } from '@/lib/supabase/database.types'
import type { DebtDetailView, DebtStrategy } from './model'

function asDebtWrite(row: Record<string, unknown>): DebtDetailInsert {
  return row as unknown as DebtDetailInsert
}

const DEBT_SELECT =
  'id, household_id, account_id, creditor, initial_principal::text, apr::text, ' +
  'min_payment::text, due_day, statement_day, start_date, strategy, is_archived'

export interface DebtInput {
  accountId: string
  creditor: string | null
  initialPrincipal: string | null
  apr: string
  minPayment: string | null
  dueDay: number | null
  statementDay: number | null
  startDate: string | null
  strategy: DebtStrategy | null
}

export async function listDebts(householdId: string): Promise<DebtDetailView[]> {
  const { data, error } = await getSupabaseClient()
    .from('debt_details')
    .select(DEBT_SELECT)
    .eq('household_id', householdId)
    .returns<DebtDetailView[]>()
  if (error) throw error
  return data ?? []
}

/** Creates or updates the debt details for a liability account (1:1). */
export async function upsertDebt(
  householdId: string,
  input: DebtInput,
): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('debt_details')
    .upsert(
      asDebtWrite({
        household_id: householdId,
        account_id: input.accountId,
        creditor: input.creditor,
        initial_principal: input.initialPrincipal,
        apr: input.apr,
        min_payment: input.minPayment,
        due_day: input.dueDay,
        statement_day: input.statementDay,
        start_date: input.startDate,
        strategy: input.strategy,
      }),
      { onConflict: 'account_id' },
    )
  if (error) throw error
}

export async function archiveDebt(id: string): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('debt_details')
    .update({ is_archived: true })
    .eq('id', id)
  if (error) throw error
}
