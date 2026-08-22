import { getSupabaseClient } from '@/lib/supabase/client'
import { bounded, emptyBounded, RECON_LIMITS } from './queryScope'
import type { BoundedList } from './queryScope'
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

/**
 * Gate 9b-a — statement imports, newest first, capped, optionally narrowed to
 * one account.
 *
 * `ReconcilePage` offers only the imports of the account being reconciled
 * (`i.account_id === account.id`), so that filter moves into the query. The
 * statements list is genuinely household-wide — one row per imported file —
 * and keeps that scope, now ordered, capped and truncation-aware.
 *
 * A single import is fetched by id with {@link getImport}, never by scanning
 * this list, so a deep link keeps working past the cap.
 */
export async function listImports(
  householdId: string,
  accountId?: string,
): Promise<BoundedList<BankStatementImportRow>> {
  let query = getSupabaseClient()
    .from('bank_statement_imports')
    .select(IMPORT_SELECT)
    .eq('household_id', householdId)
  if (accountId) query = query.eq('account_id', accountId)

  const { data, error } = await query
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(RECON_LIMITS.imports + 1)
    .returns<BankStatementImportRow[]>()
  if (error) throw error
  return bounded(data ?? [], RECON_LIMITS.imports)
}

/**
 * Gate 9b-a — one import, by id.
 *
 * The detail page used to find its import inside the household-wide list. With
 * a cap on that list, scanning it would silently 404 an old import; asking for
 * the row directly is both cheaper and immune to the cap. RLS still restricts
 * the row to the caller's household.
 */
export async function getImport(importId: string): Promise<BankStatementImportRow | null> {
  const { data, error } = await getSupabaseClient()
    .from('bank_statement_imports')
    .select(IMPORT_SELECT)
    .eq('id', importId)
    .maybeSingle<BankStatementImportRow>()
  if (error) throw error
  return data ?? null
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

/**
 * Gate 9b-a — statement lines, narrowed in the DATABASE to the import or the
 * account the caller is actually working on.
 *
 * Before, every consumer fetched every non-archived line in the household and
 * filtered client-side; a single import may hold up to `MAX_LINES` (50 000)
 * rows. Both scopes below are semantically identical to that client filter:
 * `import_id` is exactly what `StatementImportDetailPage` filtered on, and
 * `account_id` is exactly what `StatementImportPage`'s dedup estimate filtered
 * on. A line's account is fixed at insert and DB-checked against the import's
 * account currency, so an import scope is always a subset of its account scope.
 */
export interface LineScope {
  importId?: string
  accountId?: string
}

export async function listLines(
  householdId: string,
  scope: LineScope = {},
): Promise<BoundedList<BankStatementLineRow>> {
  let query = getSupabaseClient()
    .from('bank_statement_lines')
    .select(LINE_SELECT)
    .eq('household_id', householdId)
    .eq('is_archived', false)
  if (scope.importId) query = query.eq('import_id', scope.importId)
  if (scope.accountId) query = query.eq('account_id', scope.accountId)

  const { data, error } = await query
    .order('booking_date', { ascending: false })
    .order('id', { ascending: false })
    .limit(RECON_LIMITS.lines + 1)
    .returns<BankStatementLineRow[]>()
  if (error) throw error
  return bounded(data ?? [], RECON_LIMITS.lines)
}

/**
 * Premium 1.0 Gate 11-b — F-9b-2 is closed.
 *
 * Both of these used to be `.from('bank_statement_lines').update({ status })`
 * filtered by id alone. Three things were wrong with that, and only the first
 * was in the finding's title:
 *
 *   * the state machine lived HERE, in `linePermissions()`, and nothing
 *     enforced it — a direct call could ignore a line inside a completed
 *     reconciliation, or slam a `matched` line back to `unmatched` while its
 *     match rows still pointed at it;
 *   * nothing was audited, while every other reconciliation state change
 *     writes `reconciliation_audit_events`;
 *   * the table's blanket UPDATE grant exposed `raw_amount`, `balance_delta`,
 *     `fingerprint` and `booking_date` exactly as easily as the status.
 *
 * The rules are unchanged — they moved to where they can be enforced. A guard
 * trigger now refuses any client UPDATE on that table, so these two RPCs are
 * the only way through and this file cannot regress to the old shape.
 */
export async function ignoreLine(lineId: string, reason: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('ignore_statement_line', {
    p_line_id: lineId,
    p_reason: reason,
  })
  if (error) throw error
}

export async function restoreLine(lineId: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('restore_statement_line', {
    p_line_id: lineId,
  })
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

/**
 * Gate 9b-a — matches, narrowed in the DATABASE to one account.
 *
 * `computeLiveReconciliation` already discards every match whose `account_id`
 * differs from the reconciled account (`if (m.account_id !== accountId)
 * continue`), so pushing that same predicate into the query cannot change any
 * reconciliation figure. On the import detail page the import has exactly one
 * account and every one of its lines carries that account, so the displayed
 * set is unchanged too. A match row carrying a different account than its line
 * is not producible by any UI path and is inert in every RPC —
 * `confirm_statement_match` requires an effect on the match's own account in
 * the LINE's currency, and `complete_account_reconciliation` only sums matches
 * where `mt.account_id = v_r.account_id`.
 */
export async function listMatches(
  householdId: string,
  accountId: string,
): Promise<BoundedList<StatementMatchRow>> {
  const { data, error } = await getSupabaseClient()
    .from('statement_transaction_matches')
    .select(MATCH_SELECT)
    .eq('household_id', householdId)
    .eq('account_id', accountId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(RECON_LIMITS.matches + 1)
    .returns<StatementMatchRow[]>()
  if (error) throw error
  return bounded(data ?? [], RECON_LIMITS.matches)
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

/**
 * Signed transaction effects per account (matching candidates), non-archived.
 *
 * Gate 9b-a — narrowed in the DATABASE to the account being reconciled.
 *
 * PROOF THAT THE MATCHING RESULT IS UNCHANGED: `suggestMatches` rejects every
 * candidate with `c.account_id !== line.account_id` as its very first
 * eligibility test, and every line of an import carries the import's account.
 * So the rows this filter removes are exactly the rows the engine would have
 * discarded — the eligible candidate set is identical, and no scoring input
 * changes. Nothing is filtered by date or amount here: those are the engine's
 * own scoring dimensions, not eligibility, and narrowing on them WOULD drop
 * valid candidates.
 *
 * BOTH TRANSFER LEGS ARE PRESERVED: `transaction_effects` emits one row per
 * (transaction, account) — the source leg with `account_id`, and the
 * destination leg with `to_account_id` — so filtering by `account_id` keeps
 * precisely the leg that touches this account, whichever side it is.
 */
export async function listTransactionEffects(
  householdId: string,
  accountId: string,
): Promise<BoundedList<TransactionEffectRow>> {
  const { data, error } = await getSupabaseClient()
    .from('transaction_effects')
    .select('transaction_id, account_id, currency, effect::text, status, occurred_at, is_archived')
    .eq('household_id', householdId)
    .eq('account_id', accountId)
    .eq('is_archived', false)
    .order('occurred_at', { ascending: false })
    .order('transaction_id', { ascending: false })
    .limit(RECON_LIMITS.effects + 1)
    .returns<TransactionEffectRow[]>()
  if (error) throw error
  return bounded(data ?? [], RECON_LIMITS.effects)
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
  /**
   * Gate 9b-c-a — supplied by the CALLER, and stable across retries of the same
   * intent.
   *
   * `account_reconciliations.client_request_id` is UNIQUE, so the database can
   * collapse a duplicate create — but only if the retry presents the same key.
   * Minting it here, per call, defeated that: a retry after an ambiguous
   * failure looked like a brand-new request and created a second
   * reconciliation. The key now belongs to the user's INTENT
   * (`useIdempotencyKey`), not to the function call.
   */
  clientRequestId: string
}

export async function createReconciliation(input: CreateReconciliationInput): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('create_account_reconciliation', {
    p_client_request_id: input.clientRequestId,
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

/**
 * Gate 9b-a — reconciliations, optionally narrowed to one account.
 *
 * `ReconcilePage` filters to `r.account_id === accountId` client-side, so the
 * account scope is the same predicate moved into the query. The import detail
 * page needs every reconciliation that could lock its lines, and keeps the
 * household scope (now ordered and capped).
 */
export async function listReconciliations(
  householdId: string,
  accountId?: string,
): Promise<BoundedList<AccountReconciliationRow>> {
  let query = getSupabaseClient()
    .from('account_reconciliations')
    .select(RECON_SELECT)
    .eq('household_id', householdId)
  if (accountId) query = query.eq('account_id', accountId)

  const { data, error } = await query
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(RECON_LIMITS.reconciliations + 1)
    .returns<AccountReconciliationRow[]>()
  if (error) throw error
  return bounded(data ?? [], RECON_LIMITS.reconciliations)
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
/**
 * Gate 9b-a — snapshotted items, optionally narrowed to one account.
 *
 * `computeImportLock` only ever consults items belonging to reconciliations of
 * the import's own account, so the account scope removes nothing it reads.
 */
export async function listReconciliationItems(
  householdId: string,
  accountId?: string,
): Promise<BoundedList<ReconciliationItemRow>> {
  let query = getSupabaseClient()
    .from('reconciliation_items')
    .select('id, household_id, reconciliation_id, transaction_id, account_id, statement_line_id, is_archived, created_at')
    .eq('household_id', householdId)
    .eq('is_archived', false)
  if (accountId) query = query.eq('account_id', accountId)

  const { data, error } = await query
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(RECON_LIMITS.items + 1)
    .returns<ReconciliationItemRow[]>()
  if (error) throw error
  return bounded(data ?? [], RECON_LIMITS.items)
}

/**
 * Gate 9b-a — audit events, narrowed in the DATABASE to the reconciliations
 * whose trail is being rendered.
 *
 * `ReconcilePage` kept only the events whose `reconciliation_id` is one of the
 * account's reconciliations; `in (…)` is that same predicate, evaluated by the
 * database. With no ids the household trail is still available, ordered and
 * capped — an EMPTY id list is not the same thing and correctly returns
 * nothing, exactly as the client filter did.
 */
export async function listAudit(
  householdId: string,
  reconciliationIds?: string[],
): Promise<BoundedList<ReconciliationAuditRow>> {
  if (reconciliationIds && reconciliationIds.length === 0) {
    return emptyBounded<ReconciliationAuditRow>(RECON_LIMITS.audit)
  }

  let query = getSupabaseClient()
    .from('reconciliation_audit_events')
    .select('id, household_id, reconciliation_id, action, actor_id, metadata, created_at')
    .eq('household_id', householdId)
  if (reconciliationIds) query = query.in('reconciliation_id', reconciliationIds)

  const { data, error } = await query
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(RECON_LIMITS.audit + 1)
    .returns<ReconciliationAuditRow[]>()
  if (error) throw error
  return bounded(data ?? [], RECON_LIMITS.audit)
}

/**
 * Gate 9b-a — the fingerprints already stored for one account.
 *
 * The import wizard needs a SET OF FINGERPRINTS to pre-detect duplicates; it
 * used to obtain it by loading every statement line in the household and
 * keeping `l.account_id === accountId`. This asks for the one column it uses,
 * for that one account — the same values, a fraction of the payload.
 *
 * Duplicate prevention itself does NOT depend on this set: the partial unique
 * index `bank_statement_lines_dedup_uk (account_id, fingerprint)` is the
 * authority, and `addLines` upserts with `ignoreDuplicates`. A truncated set
 * can only make the wizard's PREVIEW under-count duplicates, never let one
 * through, which is why the page discloses truncation instead of hiding it.
 */
export async function listAccountFingerprints(
  householdId: string,
  accountId: string,
): Promise<BoundedList<{ fingerprint: string }>> {
  const { data, error } = await getSupabaseClient()
    .from('bank_statement_lines')
    .select('fingerprint')
    .eq('household_id', householdId)
    .eq('account_id', accountId)
    .eq('is_archived', false)
    .order('fingerprint', { ascending: true })
    .limit(RECON_LIMITS.fingerprints + 1)
    .returns<{ fingerprint: string }[]>()
  if (error) throw error
  return bounded(data ?? [], RECON_LIMITS.fingerprints)
}

/**
 * Gate 9b-a — the `import_id` of each non-archived line of the given imports,
 * for the statements list's per-import line count.
 *
 * The list used to count by loading every line row in the household. There is
 * no aggregate available to this client (adding one is a schema change, out of
 * scope here), so the count is still a scan — but of ONE column, restricted to
 * the imports actually on screen, ordered by `import_id` and capped.
 *
 * Ordering by `import_id` is what makes truncation usable rather than
 * merely honest: the scan is complete for every import that sorts before the
 * cut, so `lineCountsByImport` can report those counts as exact and the rest
 * as unknown, instead of showing a number that is quietly too small.
 */
export async function listImportLineCounts(
  householdId: string,
  importIds: string[],
): Promise<BoundedList<{ import_id: string }>> {
  if (importIds.length === 0) return emptyBounded<{ import_id: string }>(RECON_LIMITS.lineCounts)

  const { data, error } = await getSupabaseClient()
    .from('bank_statement_lines')
    .select('import_id')
    .eq('household_id', householdId)
    .in('import_id', importIds)
    .eq('is_archived', false)
    .order('import_id', { ascending: true })
    .order('id', { ascending: true })
    .limit(RECON_LIMITS.lineCounts + 1)
    .returns<{ import_id: string }[]>()
  if (error) throw error
  return bounded(data ?? [], RECON_LIMITS.lineCounts)
}
