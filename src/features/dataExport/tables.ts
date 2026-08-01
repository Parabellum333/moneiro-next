/**
 * Etapa 7C.1 — the export field allowlist, per docs/data-lifecycle.md § 3.
 * This is the ONLY place table/column names for the export are listed —
 * `exportHandler.ts` never does `select('*')` against a household table.
 *
 * Every column list below was transcribed directly from
 * `src/lib/supabase/database.types.ts` (the generated `Row` shapes), then
 * had three categories removed, matching docs/data-lifecycle.md's own
 * excluded-categories philosophy:
 *  - `household_id` — redundant (the manifest states the household once).
 *  - `client_request_id` — an internal idempotency/dedup key, not
 *    user-meaningful data.
 *  - Any column referencing `auth.users` for provenance/actor tracking
 *    (`created_by`, `imported_by`, `confirmed_by`, `completed_by`,
 *    `reopened_by`, `actor`, `actor_id`) and any bare `*_fx_rate_id`
 *    (a system reference-table id; the meaningful rate/date/origin/provider
 *    fields are already inline on the same row) — "internal data that
 *    doesn't belong to the user" per the architecture doc.
 * Every other column, including each table's own `id` and its FKs to
 * OTHER exported tables (`account_id`, `category_id`, `transaction_id`,
 * etc.), is kept — those ids are needed to reconstruct relationships
 * within the user's own exported data.
 */

/**
 * - `household`: filtered server-side by `household_id = <the caller's household>`.
 * - `self`: filtered by `id = <the caller's own user id>` (only `profiles`).
 * - `rls-only`: no column to filter on client-side at all (`transaction_splits`
 *   has no `household_id`) — correctness here rests entirely on the table's
 *   own RLS policy (`transaction_splits_select`, scoped via a join through
 *   `transactions.household_id`), which is exactly the same authority every
 *   other row in this export ultimately rests on too.
 */
export type ExportScope = 'household' | 'self' | 'rls-only'

export interface ExportTableSpec {
  /** The real Postgres/PostgREST table name. */
  table: string
  /** Deterministic output filename inside the archive. */
  filename: string
  scope: ExportScope
  /** Allowlisted columns, in output column order. */
  columns: readonly string[]
  /**
   * Subset of `columns` that are `numeric` in Postgres and must be cast to
   * `::text` in the PostgREST select — left as JSON `number`, a `numeric`
   * value can silently lose precision (JS's only numeric type is a
   * float64). Casting keeps the exact lexical decimal, matching the
   * lossless-amounts requirement in docs/data-lifecycle.md § 3. Columns
   * already typed `string` in `database.types.ts` (every `receipts`/
   * `receipt_items` money field — Postgres already returns those as text)
   * are deliberately NOT listed here; casting an already-text column would
   * be a harmless no-op, but listing only genuine `number` columns keeps
   * this list an accurate map of "PostgREST would otherwise coerce this to
   * a lossy float".
   */
  moneyColumns: readonly string[]
}

export const EXPORT_TABLES: readonly ExportTableSpec[] = [
  {
    table: 'profiles',
    filename: 'profile.csv',
    scope: 'self',
    columns: [
      'base_currency', 'country_code', 'created_at', 'display_name',
      'fiscal_residence_country_code', 'locale', 'onboarding_completed',
      'simple_mode', 'timezone', 'updated_at',
    ],
    moneyColumns: [],
  },
  {
    table: 'accounts',
    filename: 'accounts.csv',
    scope: 'household',
    columns: [
      'available_for_spending', 'created_at', 'currency', 'id',
      'include_in_net_worth', 'initial_balance', 'institution', 'is_archived',
      'is_liability', 'name', 'overdraft_limit', 'type', 'updated_at',
    ],
    moneyColumns: ['initial_balance', 'overdraft_limit'],
  },
  {
    table: 'categories',
    filename: 'categories.csv',
    scope: 'household',
    columns: [
      'created_at', 'id', 'is_archived', 'is_default', 'is_essential', 'key',
      'kind', 'name', 'updated_at',
    ],
    moneyColumns: [],
  },
  {
    table: 'transactions',
    filename: 'transactions.csv',
    scope: 'household',
    columns: [
      'account_id', 'amount', 'base_amount', 'base_currency', 'category_id',
      'created_at', 'currency', 'description', 'exchange_rate',
      'exchange_rate_date', 'exchange_rate_origin', 'exchange_rate_provider',
      'id', 'is_archived', 'merchant', 'occurred_at', 'source', 'status',
      'to_account_id', 'to_amount', 'to_currency', 'transfer_exchange_rate',
      'transfer_exchange_rate_date', 'transfer_exchange_rate_origin',
      'transfer_exchange_rate_provider', 'type', 'updated_at',
    ],
    moneyColumns: ['amount', 'base_amount', 'to_amount', 'exchange_rate', 'transfer_exchange_rate'],
  },
  {
    table: 'transaction_splits',
    filename: 'transaction_splits.csv',
    scope: 'rls-only',
    columns: ['amount', 'category_id', 'created_at', 'description', 'id', 'transaction_id', 'updated_at'],
    moneyColumns: ['amount'],
  },
  {
    table: 'recurring_rules',
    filename: 'recurring_rules.csv',
    scope: 'household',
    columns: [
      'account_id', 'amount', 'category_id', 'category_kind', 'created_at',
      'currency', 'description', 'end_date', 'frequency', 'goal_id', 'id',
      'include_in_safe_to_spend', 'kind', 'merchant', 'next_due_date',
      'start_date', 'status', 'to_account_id', 'to_amount', 'to_currency',
      'updated_at',
    ],
    moneyColumns: ['amount', 'to_amount'],
  },
  {
    table: 'recurring_occurrences',
    filename: 'recurring_occurrences.csv',
    scope: 'household',
    columns: ['created_at', 'due_date', 'id', 'rule_id', 'status', 'transaction_id', 'updated_at'],
    moneyColumns: [],
  },
  {
    table: 'budget_periods',
    filename: 'budget_periods.csv',
    scope: 'household',
    columns: ['created_at', 'currency', 'id', 'month', 'status', 'updated_at'],
    moneyColumns: [],
  },
  {
    table: 'budget_allocations',
    filename: 'budget_allocations.csv',
    scope: 'household',
    columns: ['amount', 'category_id', 'category_kind', 'created_at', 'id', 'period_id', 'updated_at'],
    moneyColumns: ['amount'],
  },
  {
    table: 'debt_details',
    filename: 'debt_details.csv',
    scope: 'household',
    columns: [
      'account_id', 'allows_extra_payment', 'amortization_method', 'annual_fee',
      'apr', 'balloon_amount', 'contract_status', 'created_at', 'credit_limit',
      'creditor', 'due_day', 'first_payment_date', 'grace_period_days', 'id',
      'initial_principal', 'interest_basis', 'interest_calculation_method',
      'interest_only_installments', 'interest_rate_type', 'is_archived',
      'last_payment_date', 'maturity_date', 'min_payment', 'min_payment_floor',
      'min_payment_mode', 'min_payment_percent', 'next_payment_date',
      'original_term_installments', 'payment_frequency', 'periodic_fee',
      'prepayment_penalty_type', 'prepayment_penalty_value', 'product_kind',
      'promo_apr', 'promo_end_date', 'rate_reset_date',
      'remaining_installments', 'scheduled_payment', 'start_date',
      'statement_day', 'strategy', 'term_months', 'updated_at',
    ],
    moneyColumns: [
      'annual_fee', 'apr', 'balloon_amount', 'credit_limit', 'initial_principal',
      'min_payment', 'min_payment_floor', 'min_payment_percent', 'periodic_fee',
      'prepayment_penalty_value', 'promo_apr', 'scheduled_payment',
    ],
  },
  {
    table: 'debt_payments',
    filename: 'debt_payments.csv',
    scope: 'household',
    columns: [
      'advanced_next_payment_date', 'created_at', 'debt_account_id',
      'debt_currency', 'debt_detail_id', 'fee_source_amount',
      'fee_transaction_id', 'fulfills_scheduled_payment', 'id',
      'interest_source_amount', 'interest_transaction_id', 'is_archived',
      'notes', 'payment_date', 'payment_kind', 'previous_next_payment_date',
      'principal_debt_amount', 'principal_source_amount',
      'principal_transaction_id', 'source_account_id', 'source_currency',
      'total_source_amount', 'transfer_exchange_rate', 'updated_at',
    ],
    moneyColumns: [
      'fee_source_amount', 'interest_source_amount', 'principal_debt_amount',
      'principal_source_amount', 'total_source_amount', 'transfer_exchange_rate',
    ],
  },
  {
    table: 'debt_rate_periods',
    filename: 'debt_rate_periods.csv',
    scope: 'household',
    columns: ['annual_rate', 'created_at', 'debt_detail_id', 'effective_from', 'id', 'note', 'source'],
    moneyColumns: ['annual_rate'],
  },
  {
    table: 'savings_details',
    filename: 'savings_details.csv',
    scope: 'household',
    columns: [
      'account_id', 'apy', 'auto_renewal', 'compounding', 'contract_status',
      'contribution_frequency', 'created_at', 'early_withdrawal_penalty_type',
      'early_withdrawal_penalty_value', 'goal_amount', 'goal_date', 'id',
      'interest_method', 'interest_payout_frequency', 'is_archived',
      'maturity_date', 'notice_period_days', 'planned_contribution',
      'product_type', 'rate_kind', 'rate_type', 'savings_kind', 'start_date',
      'term_months', 'updated_at', 'withholding_tax_rate',
    ],
    moneyColumns: ['apy', 'early_withdrawal_penalty_value', 'goal_amount', 'planned_contribution', 'withholding_tax_rate'],
  },
  {
    table: 'savings_goals',
    filename: 'savings_goals.csv',
    scope: 'household',
    columns: [
      'created_at', 'currency', 'emergency_months', 'funding_mode', 'goal_type',
      'id', 'include_in_safe_to_spend', 'linked_account_id', 'note', 'priority',
      'status', 'target_amount', 'target_date', 'title', 'updated_at',
    ],
    moneyColumns: ['target_amount'],
  },
  {
    table: 'goal_reserve_events',
    filename: 'goal_reserve_events.csv',
    scope: 'household',
    columns: [
      'account_id', 'amount', 'created_at', 'currency', 'event_type', 'goal_id',
      'id', 'is_archived', 'note', 'occurred_at',
    ],
    moneyColumns: ['amount'],
  },
  {
    table: 'savings_rate_periods',
    filename: 'savings_rate_periods.csv',
    scope: 'household',
    columns: ['annual_rate', 'created_at', 'effective_from', 'id', 'note', 'savings_detail_id', 'source'],
    moneyColumns: ['annual_rate'],
  },
  {
    table: 'savings_interest_events',
    filename: 'savings_interest_events.csv',
    scope: 'household',
    columns: [
      'created_at', 'currency', 'event_date', 'fee_amount', 'fee_transaction_id',
      'gross_amount', 'id', 'income_transaction_id', 'is_archived', 'net_amount',
      'note', 'savings_account_id', 'updated_at', 'withholding_amount',
      'withholding_transaction_id',
    ],
    moneyColumns: ['fee_amount', 'gross_amount', 'net_amount', 'withholding_amount'],
  },
  {
    table: 'bank_statement_imports',
    filename: 'bank_statement_imports.csv',
    scope: 'household',
    columns: [
      'account_id', 'created_at', 'currency', 'file_hash', 'file_name',
      'format', 'id', 'period_end', 'period_start', 'statement_closing_balance',
      'statement_opening_balance', 'status', 'updated_at',
    ],
    moneyColumns: ['statement_closing_balance', 'statement_opening_balance'],
  },
  {
    table: 'bank_statement_lines',
    filename: 'bank_statement_lines.csv',
    scope: 'household',
    columns: [
      'account_id', 'balance_after', 'balance_delta', 'booking_date',
      'created_at', 'currency', 'description', 'external_id', 'fingerprint',
      'id', 'ignored_reason', 'import_id', 'is_archived', 'merchant',
      'raw_amount', 'reference', 'status', 'value_date',
    ],
    moneyColumns: ['balance_after', 'balance_delta', 'raw_amount'],
  },
  {
    table: 'statement_transaction_matches',
    filename: 'statement_transaction_matches.csv',
    scope: 'household',
    columns: [
      'account_id', 'allocated_amount', 'confidence', 'confirmed_at',
      'created_at', 'id', 'reasons', 'statement_line_id', 'status',
      'transaction_id',
    ],
    moneyColumns: ['allocated_amount'],
  },
  {
    table: 'account_reconciliations',
    filename: 'account_reconciliations.csv',
    scope: 'household',
    columns: [
      'account_id', 'calculated_closing_balance', 'completed_at', 'created_at',
      'currency', 'difference', 'id', 'import_id', 'note', 'period_end',
      'period_start', 'reopened_at', 'statement_closing_balance',
      'statement_opening_balance', 'status', 'updated_at',
    ],
    moneyColumns: ['calculated_closing_balance', 'difference', 'statement_closing_balance', 'statement_opening_balance'],
  },
  {
    table: 'reconciliation_items',
    filename: 'reconciliation_items.csv',
    scope: 'household',
    columns: ['account_id', 'created_at', 'effect_amount', 'id', 'is_archived', 'reconciliation_id', 'statement_line_id', 'transaction_id'],
    moneyColumns: ['effect_amount'],
  },
  {
    table: 'reconciliation_audit_events',
    filename: 'reconciliation_audit_events.csv',
    scope: 'household',
    columns: ['action', 'created_at', 'id', 'metadata', 'reconciliation_id'],
    moneyColumns: [],
  },
  {
    table: 'statement_import_profiles',
    filename: 'statement_import_profiles.csv',
    scope: 'household',
    columns: [
      'account_id', 'column_mapping', 'created_at', 'date_format',
      'decimal_separator', 'delimiter', 'encoding', 'format', 'has_header',
      'id', 'institution_name', 'is_archived', 'name', 'sign_convention',
      'thousands_separator', 'updated_at',
    ],
    moneyColumns: [],
  },
  {
    table: 'receipts',
    filename: 'receipts.csv',
    scope: 'household',
    columns: [
      'account_charge_amount', 'account_currency', 'content_fingerprint',
      'created_at', 'description', 'discount', 'id', 'image_sha256',
      'is_archived', 'merchant', 'ocr_locale', 'possible_duplicate_confirmed',
      'receipt_currency', 'receipt_date', 'receipt_exchange_rate',
      'receipt_exchange_rate_date', 'receipt_exchange_rate_origin',
      'receipt_exchange_rate_provider', 'receipt_total', 'subtotal', 'tax',
      'tip', 'transaction_id', 'updated_at',
    ],
    // Already `string` in database.types.ts — Postgres returns these as text
    // already (see the module doc comment); no cast needed.
    moneyColumns: [],
  },
  {
    table: 'receipt_items',
    filename: 'receipt_items.csv',
    scope: 'household',
    columns: ['created_at', 'description', 'id', 'line_total', 'position', 'quantity', 'receipt_id', 'unit_price'],
    moneyColumns: [],
  },
  {
    table: 'receipt_audit_events',
    filename: 'receipt_audit_events.csv',
    scope: 'household',
    columns: ['created_at', 'detail', 'event_type', 'id', 'receipt_id'],
    moneyColumns: [],
  },
] as const

/** Builds the exact PostgREST `select=` column list for one table's spec. */
export function buildSelect(spec: ExportTableSpec): string {
  const moneySet = new Set(spec.moneyColumns)
  return spec.columns.map((c) => (moneySet.has(c) ? `${c}::text` : c)).join(', ')
}
