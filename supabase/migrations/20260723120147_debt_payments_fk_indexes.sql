-- Covering indexes for the two remaining debt_payments foreign keys
-- (interest / fee transaction), so FK constraint checks and lookups are indexed.
-- Flagged by the performance advisor (unindexed_foreign_keys). New migration.

create index if not exists debt_payments_interest_txn_idx
  on public.debt_payments (interest_transaction_id)
  where interest_transaction_id is not null;

create index if not exists debt_payments_fee_txn_idx
  on public.debt_payments (fee_transaction_id)
  where fee_transaction_id is not null;
