-- Etapa 4C — covering indexes for the receipt foreign keys (keeps the advisor
-- clean; matches the debt_payments_fk_indexes / reconciliation FK-index pattern).
-- The auth.users FKs (created_by, actor) and the composite same-household FKs get
-- a covering index each.
create index if not exists receipts_created_by_idx on public.receipts (created_by);
create index if not exists receipt_audit_actor_idx on public.receipt_audit_events (actor);
create index if not exists receipt_items_receipt_household_idx on public.receipt_items (receipt_id, household_id);
create index if not exists receipt_audit_receipt_household_idx on public.receipt_audit_events (receipt_id, household_id);
