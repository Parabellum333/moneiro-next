-- Covering indexes for the composite foreign keys added in finance_hardening,
-- so no unindexed_foreign_keys remain. Each index leads with the FK's columns.
create index if not exists transactions_account_household_idx
  on public.transactions (account_id, household_id);
create index if not exists transactions_account_currency_idx
  on public.transactions (account_id, currency);
create index if not exists transactions_category_household_idx
  on public.transactions (category_id, household_id);
create index if not exists transactions_to_account_household_idx
  on public.transactions (to_account_id, household_id);
create index if not exists transactions_to_account_currency_idx
  on public.transactions (to_account_id, to_currency);
