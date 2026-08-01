-- Etapa 7C.1 — proves RLS, not an application-level check, is what isolates
-- one household's exportable data from another's for export-household's
-- underlying queries. Run with: `supabase test db` (needs Docker).
--
-- The export handler (src/features/dataExport/exportHandler.ts) reads every
-- table through a client authenticated AS THE CALLER (anon key + forwarded
-- JWT — never service_role), so whatever RLS allows that client to select
-- is exactly what an export can ever contain. This file does not re-run the
-- handler itself (that's exportHandler.test.ts, with mocked deps) — it
-- proves the one thing a mock can never prove: that Postgres itself refuses
-- to return household B's rows to household A's owner, for the exact
-- select shape exportHandler.ts issues (`buildSelect()`'s column lists,
-- filtered by household_id or `id`, or entirely RLS-only for
-- transaction_splits).
--
-- A representative sample of tables is covered — one from each of the three
-- `ExportScope` kinds in tables.ts ('household', 'self', 'rls-only'), plus a
-- spread of financial domains — rather than all 27, because every
-- 'household'-scope table in this schema shares the IDENTICAL RLS policy
-- shape (`exists (select 1 from household_members m where m.household_id =
-- <table>.household_id and m.user_id = auth.uid())`), already confirmed
-- directly against the migrations during Etapa 7C.0's audit
-- (docs/data-lifecycle.md § 2.2). Tables guarded by an RPC-only write
-- trigger (receipts, debt_payments, goal_reserve_events, savings_interest_
-- events) are intentionally excluded from this fixture to avoid needing
-- their RPCs just to seed a read-only isolation test — their RLS SELECT
-- policy is the same shape as every other household-scoped table's.
--
-- Rolled back at the end; nothing here is committed.

begin;
select plan(25);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000d0a01', 'export-rls-owner-a@example.test'),
  ('00000000-0000-0000-0000-0000000d0b01', 'export-rls-owner-b@example.test');

-- Seed both households and every fixture row as the privileged test-setup
-- role (before switching to `authenticated` below) — same convention
-- receipt_transactions.test.sql uses for its own fx_rates fixture.
insert into public.households (id, created_by, base_currency, name) values
  ('00000000-0000-0000-0000-0000000d0a00', '00000000-0000-0000-0000-0000000d0a01', 'RON', 'Household A'),
  ('00000000-0000-0000-0000-0000000d0b00', '00000000-0000-0000-0000-0000000d0b01', 'RON', 'Household B');
-- household_members_bootstrap_check requires an authenticated session whose
-- own auth.uid() matches the row being inserted — not true yet here (still
-- the privileged test-setup role, seeding BOTH households' owners in one
-- go) — disabled around this direct-SQL seed, same convention
-- checkoutPortalEdgeLocal.test.ts's createHousehold()/addMember() use.
alter table public.household_members disable trigger household_members_bootstrap_check;
insert into public.household_members (household_id, user_id, role) values
  ('00000000-0000-0000-0000-0000000d0a00', '00000000-0000-0000-0000-0000000d0a01', 'owner'),
  ('00000000-0000-0000-0000-0000000d0b00', '00000000-0000-0000-0000-0000000d0b01', 'owner');
alter table public.household_members enable trigger household_members_bootstrap_check;

insert into public.profiles (id, base_currency, country_code, fiscal_residence_country_code, locale, timezone, onboarding_completed) values
  ('00000000-0000-0000-0000-0000000d0a01', 'RON', 'RO', 'RO', 'ro', 'Europe/Bucharest', true),
  ('00000000-0000-0000-0000-0000000d0b01', 'RON', 'RO', 'RO', 'ro', 'Europe/Bucharest', true);

insert into public.accounts (id, household_id, name, type, currency, initial_balance) values
  ('00000000-0000-0000-0000-0000000d0a10', '00000000-0000-0000-0000-0000000d0a00', 'A Cash', 'cash', 'RON', 100),
  ('00000000-0000-0000-0000-0000000d0b10', '00000000-0000-0000-0000-0000000d0b00', 'B Cash', 'cash', 'RON', 200);

insert into public.categories (id, household_id, kind, name) values
  ('00000000-0000-0000-0000-0000000d0a20', '00000000-0000-0000-0000-0000000d0a00', 'expense', 'A Groceries'),
  ('00000000-0000-0000-0000-0000000d0b20', '00000000-0000-0000-0000-0000000d0b00', 'expense', 'B Groceries');

insert into public.transactions (id, household_id, account_id, type, source, status, currency, amount, occurred_at) values
  ('00000000-0000-0000-0000-0000000d0a30', '00000000-0000-0000-0000-0000000d0a00', '00000000-0000-0000-0000-0000000d0a10', 'expense', 'manual', 'cleared', 'RON', 10.00, '2026-07-20'),
  ('00000000-0000-0000-0000-0000000d0b30', '00000000-0000-0000-0000-0000000d0b00', '00000000-0000-0000-0000-0000000d0b10', 'expense', 'manual', 'cleared', 'RON', 20.00, '2026-07-20');

insert into public.transaction_splits (id, transaction_id, amount) values
  ('00000000-0000-0000-0000-0000000d0a31', '00000000-0000-0000-0000-0000000d0a30', 10.00),
  ('00000000-0000-0000-0000-0000000d0b31', '00000000-0000-0000-0000-0000000d0b30', 20.00);

insert into public.savings_goals (id, household_id, currency, funding_mode, goal_type, priority, status, target_amount, title) values
  ('00000000-0000-0000-0000-0000000d0a40', '00000000-0000-0000-0000-0000000d0a00', 'RON', 'virtual_reserve', 'other', 'medium', 'active', 500.00, 'A Goal'),
  ('00000000-0000-0000-0000-0000000d0b40', '00000000-0000-0000-0000-0000000d0b00', 'RON', 'virtual_reserve', 'other', 'medium', 'active', 600.00, 'B Goal');

insert into public.bank_statement_imports (id, household_id, account_id, imported_by, currency, file_hash, format, status, client_request_id) values
  ('00000000-0000-0000-0000-0000000d0a50', '00000000-0000-0000-0000-0000000d0a00', '00000000-0000-0000-0000-0000000d0a10', '00000000-0000-0000-0000-0000000d0a01', 'RON', repeat('a', 64), 'csv', 'staging', '00000000-0000-0000-0000-0000000d0a51'),
  ('00000000-0000-0000-0000-0000000d0b50', '00000000-0000-0000-0000-0000000d0b00', '00000000-0000-0000-0000-0000000d0b10', '00000000-0000-0000-0000-0000000d0b01', 'RON', repeat('b', 64), 'csv', 'staging', '00000000-0000-0000-0000-0000000d0b51');

select ok(true, 'fixtures for household A and household B seeded');

-- =============================================================================
-- Switch to household A's owner — every assertion below runs as this session.
-- =============================================================================
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000d0a01","role":"authenticated"}', true);

-- --- household-scope tables: own household visible, RLS refuses the other ---

select is((select count(*) from public.accounts where household_id = '00000000-0000-0000-0000-0000000d0a00')::int,
  1, 'owner A sees their own account row');
select is((select count(*) from public.accounts where household_id = '00000000-0000-0000-0000-0000000d0b00')::int,
  0, 'owner A gets zero rows attempting household B''s accounts by id (IDOR refused)');
select is((select count(*) from public.accounts)::int,
  1, 'an unfiltered select on accounts returns ONLY household A''s row — RLS itself, not the filter, is the boundary');

select is((select count(*) from public.categories where household_id = '00000000-0000-0000-0000-0000000d0a00')::int,
  1, 'owner A sees their own category row');
select is((select count(*) from public.categories)::int,
  1, 'an unfiltered select on categories returns only household A''s row');

select is((select count(*) from public.transactions where household_id = '00000000-0000-0000-0000-0000000d0a00')::int,
  1, 'owner A sees their own transaction row');
select is((select count(*) from public.transactions where household_id = '00000000-0000-0000-0000-0000000d0b00')::int,
  0, 'owner A gets zero rows attempting household B''s transactions by id (IDOR refused)');
select is((select count(*) from public.transactions)::int,
  1, 'an unfiltered select on transactions returns only household A''s row');

select is((select count(*) from public.savings_goals where household_id = '00000000-0000-0000-0000-0000000d0a00')::int,
  1, 'owner A sees their own savings goal row');
select is((select count(*) from public.savings_goals)::int,
  1, 'an unfiltered select on savings_goals returns only household A''s row');

select is((select count(*) from public.bank_statement_imports where household_id = '00000000-0000-0000-0000-0000000d0a00')::int,
  1, 'owner A sees their own statement-import row');
select is((select count(*) from public.bank_statement_imports)::int,
  1, 'an unfiltered select on bank_statement_imports returns only household A''s row');

-- --- rls-only scope: transaction_splits has NO household_id column at all,
--     so exportHandler.ts issues no .eq() filter for it — correctness rests
--     entirely on RLS, exactly what this proves. ---

select is((select count(*) from public.transaction_splits)::int,
  1, 'owner A''s unfiltered select on transaction_splits returns only the split under THEIR OWN transaction (via the transactions-household join)');
select is((select amount from public.transaction_splits limit 1)::numeric,
  10.00::numeric, 'the one visible split is household A''s own (10.00), never household B''s (20.00)');

-- --- self scope: profiles is keyed by auth.users.id, not household_id ---

select is((select count(*) from public.profiles)::int,
  1, 'owner A''s unfiltered select on profiles returns only their OWN row, never household B''s owner');
select is((select id from public.profiles limit 1),
  '00000000-0000-0000-0000-0000000d0a01', 'the one visible profile is owner A''s own');

-- =============================================================================
-- Switch to household B's owner — the mirror image, proving isolation is not
-- one-directional (A blocked from B does not by itself prove B is blocked
-- from A too, in case of an asymmetric policy bug).
-- =============================================================================
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000d0b01","role":"authenticated"}', true);

select is((select count(*) from public.accounts)::int,
  1, 'owner B''s unfiltered select on accounts returns only THEIR OWN row');
select is((select name from public.accounts limit 1),
  'B Cash', 'the one visible account is household B''s own, never household A''s');
select is((select count(*) from public.transactions where household_id = '00000000-0000-0000-0000-0000000d0a00')::int,
  0, 'owner B gets zero rows attempting household A''s transactions by id (IDOR refused, mirrored)');
select is((select count(*) from public.transaction_splits)::int,
  1, 'owner B''s unfiltered select on transaction_splits returns only their own split');
select is((select amount from public.transaction_splits limit 1)::numeric,
  20.00::numeric, 'the one visible split is household B''s own (20.00)');
select is((select count(*) from public.profiles)::int,
  1, 'owner B''s unfiltered select on profiles returns only their own row');
select is((select id from public.profiles limit 1),
  '00000000-0000-0000-0000-0000000d0b01', 'the one visible profile is owner B''s own');
select is((select count(*) from public.bank_statement_imports)::int,
  1, 'owner B''s unfiltered select on bank_statement_imports returns only their own row');

select * from finish();
rollback;
