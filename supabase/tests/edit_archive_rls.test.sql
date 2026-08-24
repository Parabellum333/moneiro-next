-- Micro-etapa 5B.1 — behavioural test for the edit/archive controls.
-- Run with: supabase test db  (requires a local Supabase stack / Docker).
--
-- Proves, against a real database, that:
--   * a user can edit and soft-archive their OWN transaction;
--   * user B can neither read, edit nor archive user A's rows (RLS);
--   * `anon` reaches nothing at all;
--   * a transaction owned by a receipt cannot be edited or archived directly;
--   * a system category can be neither renamed nor archived, while a custom one
--     can be created and archived — and a duplicate name is refused;
--   * nothing is ever hard-deleted (no DELETE grant exists).

begin;
select plan(23);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'a@example.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'b@example.test');

-- Complete profiles for both users — ensure_personal_setup() refuses to create
-- a household until country/fiscal/locale/base currency/timezone are all set.
insert into public.profiles
  (id, country_code, fiscal_residence_country_code, locale, base_currency, timezone, onboarding_completed)
values
  ('00000000-0000-0000-0000-0000000000a1', 'RO', 'RO', 'ro-RO', 'RON', 'Europe/Chisinau', true),
  ('00000000-0000-0000-0000-0000000000b1', 'RO', 'RO', 'ro-RO', 'RON', 'Europe/Chisinau', true);

-- --- User A: household, account, transaction --------------------------------
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
select public.ensure_personal_setup();

insert into public.accounts (household_id, name, type, currency)
select public.ensure_personal_setup(), 'A wallet', 'cash', 'RON';
insert into public.accounts (household_id, name, type, currency)
select public.ensure_personal_setup(), 'A second', 'checking', 'RON';

insert into public.transactions (household_id, type, account_id, amount, currency, occurred_at)
select public.ensure_personal_setup(), 'expense', a.id, '25.0000', 'RON', current_date
from public.accounts a where a.name = 'A wallet';

-- --- F-01: the owner can edit their own transaction -------------------------
select lives_ok(
  $$ update public.transactions set amount = '30.0000', merchant = 'Shop'
     where currency = 'RON' and amount = '25.0000' $$,
  'A can edit their own transaction');

select is(
  (select amount::text from public.transactions limit 1),
  '30.0000', 'the edited amount is stored exactly (no float drift)');

-- The base snapshot is re-derived by the trigger, never sent by the client.
select is(
  (select base_amount::text from public.transactions limit 1),
  '30.0000', 'base_amount is recomputed from the new amount');

-- Moving it to another account in the SAME currency is allowed.
select lives_ok(
  $$ update public.transactions
     set account_id = (select id from public.accounts where name = 'A second')
     where merchant = 'Shop' $$,
  'A can move the transaction to another account in the same currency');

-- --- F-01: soft archive, never a delete -------------------------------------
select throws_ok(
  $$ update public.transactions set is_archived = true where merchant = 'Shop' $$,
  'P0001', 'transaction archive state must change through its lifecycle function',
  'a direct archive is refused');

select lives_ok(
  $$ select public.archive_transaction((select id from public.transactions where merchant = 'Shop')) $$,
  'A can archive their own transaction through the lifecycle RPC');

select is(
  (select count(*)::int from public.transactions where is_archived),
  1, 'the archived transaction is KEPT (soft archive, not deleted)');

select throws_ok(
  $$ delete from public.transactions $$,
  '42501', null,
  'no DELETE is granted on transactions');

-- restore it for the ownership checks below
select public.restore_transaction((select id from public.transactions where merchant = 'Shop'));

-- --- F-01: a receipt-owned transaction is locked to its RPC ------------------
-- The receipt tables are RPC-only, so announce the context for this one insert
-- and turn it off again before asserting that a bare UPDATE is refused.
select set_config('app.receipt_ctx', 'on', true);
insert into public.receipts (
  household_id, transaction_id, image_sha256, content_fingerprint, receipt_date, receipt_currency,
  receipt_total, account_currency, account_charge_amount, client_request_id, created_by
)
select t.household_id, t.id, repeat('a', 64), 'fp-5b1-test', current_date, 'RON',
       '30.0000', 'RON', '30.0000', gen_random_uuid(),
       '00000000-0000-0000-0000-0000000000a1'
from public.transactions t limit 1;
select set_config('app.receipt_ctx', 'off', true);

select throws_ok(
  $$ update public.transactions set amount = '99.0000' where merchant = 'Shop' $$,
  'P0001', 'this transaction belongs to a receipt',
  'a receipt-owned transaction cannot be edited directly');

select throws_ok(
  $$ select public.archive_transaction((select id from public.transactions where merchant = 'Shop')) $$,
  'P0001', 'this transaction belongs to a receipt',
  'a receipt-owned transaction cannot be archived through the generic lifecycle');

-- Bookkeeping fields stay editable — the receipt totals do not depend on them.
select lives_ok(
  $$ update public.transactions set description = 'note' where merchant = 'Shop' $$,
  'the description of an owned transaction stays editable');

-- --- F-02: categories --------------------------------------------------------
select lives_ok(
  $$ insert into public.categories (household_id, name, kind, is_default)
     select public.ensure_personal_setup(), 'Hobby', 'expense', false $$,
  'A can create a custom category');

select throws_ok(
  $$ insert into public.categories (household_id, name, kind, is_default)
     select public.ensure_personal_setup(), '  hobby ', 'expense', false $$,
  '23505', null,
  'a duplicate custom name is refused (case/space-insensitive)');

select throws_ok(
  $$ insert into public.categories (household_id, name, kind, is_default)
     select public.ensure_personal_setup(), '   ', 'expense', false $$,
  '23514', null,
  'a whitespace-only category name is refused');

-- Categorize the existing transaction with the custom category first, so
-- archiving it can be proven not to touch transactions that already use it.
update public.transactions set category_id = (select id from public.categories where name = 'Hobby')
  where merchant = 'Shop';

select lives_ok(
  $$ select public.archive_category((select id from public.categories where name = 'Hobby')) $$,
  'A can archive their own custom category');

-- Archiving is a soft-archive only: historical transactions keep their
-- category exactly as it was (the FK is never nulled, nothing cascades).
select is(
  (select c.name from public.transactions t join public.categories c on c.id = t.category_id
   where t.merchant = 'Shop'),
  'Hobby', 'a historical transaction keeps its category after the category is archived');

-- The (household, lower(btrim(name))) unique index covers archived rows too
-- (categories_household_custom_name_uk), so an archived custom name stays
-- reserved — a household cannot create a second category with that name,
-- which is what lets a later restore never collide.
select throws_ok(
  $$ insert into public.categories (household_id, name, kind, is_default)
     select public.ensure_personal_setup(), 'Hobby', 'expense', false $$,
  '23505', null,
  'an archived custom category''s name stays reserved and cannot be reused');

select throws_ok(
  $$ update public.categories set is_archived = true where key = 'groceries' $$,
  'P0001', 'a system category cannot be renamed or archived',
  'a system category cannot be archived');

select throws_ok(
  $$ update public.categories set name = 'Renamed' where key = 'groceries' $$,
  'P0001', 'a system category cannot be renamed or archived',
  'a system category cannot be renamed');

-- is_essential must stay editable on system categories (emergency fund).
select lives_ok(
  $$ update public.categories set is_essential = true where key = 'groceries' $$,
  'is_essential stays editable on a system category');

-- --- User B sees and touches nothing of A's ---------------------------------
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
select public.ensure_personal_setup();

select is(
  (select count(*)::int from public.transactions where merchant = 'Shop'),
  0, 'B cannot see A''s transaction');

-- An UPDATE that matches no visible row affects nothing (RLS filters it away).
update public.transactions set is_archived = true where merchant = 'Shop';
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
select is(
  (select count(*)::int from public.transactions where merchant = 'Shop' and is_archived),
  0, 'B could not archive A''s transaction');

-- --- anon reaches nothing -----------------------------------------------------
-- anon has no grant at all on transactions (not merely RLS-filtered to zero
-- rows), so the query itself is refused before RLS would even apply.
set local role anon;
select throws_ok(
  $$ select count(*) from public.transactions $$,
  '42501', null,
  'anon sees no transaction');

select * from finish();
rollback;
