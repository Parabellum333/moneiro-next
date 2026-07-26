-- ===========================================================================
-- Micro-etapa 5B.3 (F-06) — covering index for the composite FK
-- reconciliation_items_txn_same_household (transaction_id, household_id),
-- flagged by the Database Advisor as an unindexed foreign key. Every other
-- single-column FK on this table was already covered in
-- 20260723221340_reconciliation_import_lifecycle_and_fk_indexes.sql; this
-- composite one was deliberately left for its own migration then (see that
-- file's own F6 section) and is the one remaining INFO advisory.
--
-- No column, data, constraint, RLS policy, grant, function or trigger is
-- touched — a pure B-tree index addition.
--
-- Rollback: drop index if exists public.reconciliation_items_txn_household_idx;
-- ===========================================================================
create index if not exists reconciliation_items_txn_household_idx
  on public.reconciliation_items (transaction_id, household_id);
