import { getSupabaseClient } from '@/lib/supabase/client'
import type {
  AccountReconciliationRow,
  BankStatementImportInsert,
  BankStatementImportRow,
  BankStatementLineInsert,
  BankStatementLineRow,
  ReconciliationAuditRow,
  ReconciliationItemRow,
  StatementMatchInsert,
  StatementMatchRow,
  TransactionEffectRow,
} from '@/lib/supabase/database.types'

/**
 * Data access for statement imports, lines, matches and reconciliations. Money
 * crosses as decimal strings. Sensitive operations (confirm/complete/reopen/
 * adjustment/create-from-line) go through the atomic RPCs; staging reads/writes
 * use the RLS-protected tables. Nothing here computes money in JS.
 */

// --- Imports & lines ---------------------------------------------------------

const IMPORT_SELECT =
  'id, household_id, account_id, currency, format, file_name, file_hash, ' +
  'period_start, period_end, statement_opening_balance::text, statement_closing_balance::text, ' +
  'status, created_at'

export interface CreateImportInput {
  householdId: string
  accountId: string
  currency: string
  format: string
  fileName: string | null
  fileHash: string
  periodStart: string | null
  periodEnd: string | null
  openingBalance: string | null
  closingBalance: string | null
  importedBy: string
  /** Stable per import attempt so a retry does not create a duplicate import. */
  clientRequestId: string
}

/** Creates the import row idempotently: a retry with the same clientRequestId
 *  returns the already-created import instead of inserting a duplicate. */
export async function createImport(input: CreateImportInput): Promise<string> {
  const client = getSupabaseClient()
  const { data, error } = await client
    .from('bank_statement_imports')
    .insert({
      household_id: input.householdId,
      account_id: input.accountId,
      currency: input.currency,
      format: input.format,
      file_name: input.fileName,
      file_hash: input.fileHash,
      period_start: input.periodStart,
      period_end: input.periodEnd,
      statement_opening_balance: input.openingBalance,
      statement_closing_balance: input.closingBalance,
      imported_by: input.importedBy,
      client_request_id: input.clientRequestId,
    } as unknown as BankStatementImportInsert)
    .select('id')
    .single()
  if (error) {
    // Unique violation on client_request_id → the import already exists (retry).
    if ((error as { code?: string }).code === '23505') {
      const existing = await client
        .from('bank_statement_imports')
        .select('id')
        .eq('client_request_id', input.clientRequestId)
        .single()
      if (existing.data) return (existing.data as { id: string }).id
    }
    throw error
  }
  return (data as { id: string }).id
}

/** Existing imports with the same file hash (for the repeat-import warning). */
export async function importsWithHash(accountId: string, fileHash: string): Promise<BankStatementImportRow[]> {
  const { data, error } = await getSupabaseClient()
    .from('bank_statement_imports')
    .select(IMPORT_SELECT)
    .eq('account_id', accountId)
    .eq('file_hash', fileHash)
    .returns<BankStatementImportRow[]>()
  if (error) throw error
  return data ?? []
}

export async function listImports(householdId: string): Promise<BankStatementImportRow[]> {
  const { data, error } = await getSupabaseClient()
    .from('bank_statement_imports')
    .select(IMPORT_SELECT)
    .eq('household_id', householdId)
    .order('created_at', { ascending: false })
    .returns<BankStatementImportRow[]>()
  if (error) throw error
  return data ?? []
}

const LINE_SELECT =
  'id, household_id, import_id, account_id, external_id, booking_date, value_date, ' +
  'description, merchant, reference, raw_amount::text, balance_delta::text, currency, ' +
  'balance_after::text, fingerprint, status, ignored_reason, is_archived, created_at'

export interface StatementLineInput {
  householdId: string
  importId: string
  accountId: string
  externalId: string | null
  bookingDate: string
  valueDate: string | null
  description: string
  merchant: string | null
  reference: string | null
  rawAmount: string
  balanceDelta: string
  currency: string
  balanceAfter: string | null
  fingerprint: string
}

/** Inserts normalized lines, skipping ones already present (dedup by fingerprint). */
export async function addLines(lines: StatementLineInput[]): Promise<number> {
  if (lines.length === 0) return 0
  const rows = lines.map((l) => ({
    household_id: l.householdId,
    import_id: l.importId,
    account_id: l.accountId,
    external_id: l.externalId,
    booking_date: l.bookingDate,
    value_date: l.valueDate,
    description: l.description,
    merchant: l.merchant,
    reference: l.reference,
    raw_amount: l.rawAmount,
    balance_delta: l.balanceDelta,
    currency: l.currency,
    balance_after: l.balanceAfter,
    fingerprint: l.fingerprint,
  }))
  const { data, error } = await getSupabaseClient()
    .from('bank_statement_lines')
    .upsert(rows as unknown as BankStatementLineInsert[], {
      onConflict: 'account_id,fingerprint',
      ignoreDuplicates: true,
    })
    .select('id')
  if (error) throw error
  return (data ?? []).length
}

export async function listLines(householdId: string): Promise<BankStatementLineRow[]> {
  const { data, error } = await getSupabaseClient()
    .from('bank_statement_lines')
    .select(LINE_SELECT)
    .eq('household_id', householdId)
    .eq('is_archived', false)
    .order('booking_date', { ascending: false })
    .returns<BankStatementLineRow[]>()
  if (error) throw error
  return data ?? []
}

export async function ignoreLine(lineId: string, reason: string): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('bank_statement_lines')
    .update({ status: 'ignored', ignored_reason: reason })
    .eq('id', lineId)
  if (error) throw error
}

export async function restoreLine(lineId: string): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('bank_statement_lines')
    .update({ status: 'unmatched', ignored_reason: null })
    .eq('id', lineId)
  if (error) throw error
}

// --- Matches -----------------------------------------------------------------

const MATCH_SELECT =
  'id, household_id, statement_line_id, transaction_id, account_id, ' +
  'allocated_amount::text, status, confidence, reasons, created_at'

export interface ProposeMatchInput {
  householdId: string
  statementLineId: string
  transactionId: string
  accountId: string
  allocatedAmount: string
  confidence: number | null
  reasons: string[]
}

export async function proposeMatch(input: ProposeMatchInput): Promise<string> {
  const { data, error } = await getSupabaseClient()
    .from('statement_transaction_matches')
    .insert({
      household_id: input.householdId,
      statement_line_id: input.statementLineId,
      transaction_id: input.transactionId,
      account_id: input.accountId,
      allocated_amount: input.allocatedAmount,
      confidence: input.confidence,
      reasons: input.reasons,
    } as unknown as StatementMatchInsert)
    .select('id')
    .single()
  if (error) throw error
  return (data as { id: string }).id
}

export async function listMatches(householdId: string): Promise<StatementMatchRow[]> {
  const { data, error } = await getSupabaseClient()
    .from('statement_transaction_matches')
    .select(MATCH_SELECT)
    .eq('household_id', householdId)
    .returns<StatementMatchRow[]>()
  if (error) throw error
  return data ?? []
}

export async function confirmMatch(matchId: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('confirm_statement_match', { p_match_id: matchId })
  if (error) throw error
}

export async function unconfirmMatch(matchId: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('unconfirm_statement_match', { p_match_id: matchId })
  if (error) throw error
}

export interface AllocationInput {
  transactionId: string
  allocatedAmount: string
}

/** Atomically replaces a line's confirmed allocations across transactions.
 *  Validation + writes happen in one DB transaction (no partial state). */
export async function confirmAllocations(
  lineId: string,
  allocations: AllocationInput[],
  clientRequestId: string,
): Promise<void> {
  const { error } = await getSupabaseClient().rpc('confirm_statement_allocations', {
    p_line_id: lineId,
    p_allocations: allocations.map((a) => ({
      transaction_id: a.transactionId,
      allocated_amount: a.allocatedAmount,
    })),
    p_client_request_id: clientRequestId,
  })
  if (error) throw error
}

/** Signed transaction effects per account (matching candidates), non-archived. */
export async function listTransactionEffects(householdId: string): Promise<TransactionEffectRow[]> {
  const { data, error } = await getSupabaseClient()
    .from('transaction_effects')
    .select('transaction_id, account_id, currency, effect::text, status, occurred_at, is_archived')
    .eq('household_id', householdId)
    .eq('is_archived', false)
    .returns<TransactionEffectRow[]>()
  if (error) throw error
  return data ?? []
}

// --- Reconciliations ---------------------------------------------------------

const RECON_SELECT =
  'id, household_id, account_id, currency, period_start, period_end, ' +
  'statement_opening_balance::text, statement_closing_balance::text, ' +
  'calculated_closing_balance::text, difference::text, status, import_id, ' +
  'completed_at, reopened_at, note, created_at'

export interface CreateReconciliationInput {
  accountId: string
  openingBalance: string
  closingBalance: string
  periodStart: string | null
  periodEnd: string | null
  importId: string | null
  note: string | null
}

export async function createReconciliation(input: CreateReconciliationInput): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('create_account_reconciliation', {
    p_client_request_id: crypto.randomUUID(),
    p_account_id: input.accountId,
    p_opening_balance: input.openingBalance,
    p_closing_balance: input.closingBalance,
    p_period_start: input.periodStart ?? undefined,
    p_period_end: input.periodEnd ?? undefined,
    p_import_id: input.importId ?? undefined,
    p_note: input.note ?? undefined,
  })
  if (error) throw error
  return data as string
}

export async function listReconciliations(householdId: string): Promise<AccountReconciliationRow[]> {
  const { data, error } = await getSupabaseClient()
    .from('account_reconciliations')
    .select(RECON_SELECT)
    .eq('household_id', householdId)
    .order('created_at', { ascending: false })
    .returns<AccountReconciliationRow[]>()
  if (error) throw error
  return data ?? []
}

export async function completeReconciliation(reconciliationId: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('complete_account_reconciliation', {
    p_reconciliation_id: reconciliationId,
  })
  if (error) throw error
}

export async function reopenReconciliation(reconciliationId: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('reopen_account_reconciliation', {
    p_reconciliation_id: reconciliationId,
  })
  if (error) throw error
}

export interface AdjustmentInput {
  reconciliationId: string
  amount: string
  date: string
  reason: string
}

export async function createAdjustment(input: AdjustmentInput): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('create_reconciliation_adjustment', {
    p_client_request_id: crypto.randomUUID(),
    p_reconciliation_id: input.reconciliationId,
    p_amount: input.amount,
    p_date: input.date,
    p_reason: input.reason,
  })
  if (error) throw error
  return data as string
}

export interface CreateFromLineInput {
  lineId: string
  type: string
  categoryId: string | null
  sourceAccountId: string | null
}

export async function createTransactionFromLine(input: CreateFromLineInput): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('create_transaction_from_statement_line', {
    p_client_request_id: crypto.randomUUID(),
    p_line_id: input.lineId,
    p_type: input.type,
    p_category_id: input.categoryId ?? undefined,
    p_source_account_id: input.sourceAccountId ?? undefined,
  })
  if (error) throw error
  return data as string
}

/** Non-archived reconciliation items — used to lock the exact lines/transactions
 *  that a completed reconciliation has snapshotted (the DB stays the authority). */
export async function listReconciliationItems(householdId: string): Promise<ReconciliationItemRow[]> {
  const { data, error } = await getSupabaseClient()
    .from('reconciliation_items')
    .select('id, household_id, reconciliation_id, transaction_id, account_id, statement_line_id, is_archived, created_at')
    .eq('household_id', householdId)
    .eq('is_archived', false)
    .returns<ReconciliationItemRow[]>()
  if (error) throw error
  return data ?? []
}

export async function listAudit(householdId: string): Promise<ReconciliationAuditRow[]> {
  const { data, error } = await getSupabaseClient()
    .from('reconciliation_audit_events')
    .select('id, household_id, reconciliation_id, action, actor_id, metadata, created_at')
    .eq('household_id', householdId)
    .order('created_at', { ascending: false })
    .returns<ReconciliationAuditRow[]>()
  if (error) throw error
  return data ?? []
}
