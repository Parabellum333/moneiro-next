-- Gate 23: generic transaction archive/restore, transfer atomicity, permanent
-- parent ownership and bounded archived history. Synthetic data only; rollback.
begin;
select plan(60);

select has_function('public', 'archive_transaction', array['uuid']);
select has_function('public', 'restore_transaction', array['uuid']);
select has_function('public', 'list_archived_transactions_page',
  array['uuid','integer','date','timestamptz','uuid']);
select is(prosecdef, false) from pg_proc where oid = 'public.archive_transaction(uuid)'::regprocedure;
select is(prosecdef, false) from pg_proc where oid = 'public.restore_transaction(uuid)'::regprocedure;
select is(prosecdef, false) from pg_proc where oid =
  'public.list_archived_transactions_page(uuid,integer,date,timestamptz,uuid)'::regprocedure;
select is(proconfig, array['search_path=""']) from pg_proc where oid = 'public.archive_transaction(uuid)'::regprocedure;
select is(proconfig, array['search_path=""']) from pg_proc where oid = 'public.restore_transaction(uuid)'::regprocedure;
select is(proconfig, array['search_path=""']) from pg_proc where oid =
  'public.list_archived_transactions_page(uuid,integer,date,timestamptz,uuid)'::regprocedure;
select ok(not has_function_privilege('anon', 'public.archive_transaction(uuid)', 'EXECUTE'));
select ok(not has_function_privilege('anon', 'public.restore_transaction(uuid)', 'EXECUTE'));
select ok(not has_function_privilege('anon',
  'public.list_archived_transactions_page(uuid,integer,date,timestamptz,uuid)', 'EXECUTE'));
select ok(has_function_privilege('authenticated', 'public.archive_transaction(uuid)', 'EXECUTE'));
select ok(has_function_privilege('authenticated', 'public.restore_transaction(uuid)', 'EXECUTE'));
select ok(has_function_privilege('authenticated',
  'public.list_archived_transactions_page(uuid,integer,date,timestamptz,uuid)', 'EXECUTE'));
select has_index('public', 'transactions', 'transactions_household_archived_keyset_idx',
  'archived history has its exact partial keyset index');

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000023a1', 'gate23-owner@example.test'),
  ('00000000-0000-0000-0000-0000000023b1', 'gate23-other@example.test'),
  ('00000000-0000-0000-0000-0000000023c1', 'gate23-viewer@example.test');
insert into public.profiles
  (id, country_code, fiscal_residence_country_code, locale, base_currency, timezone, onboarding_completed)
values
  ('00000000-0000-0000-0000-0000000023a1', 'RO', 'RO', 'ro-RO', 'RON', 'Europe/Chisinau', true),
  ('00000000-0000-0000-0000-0000000023b1', 'RO', 'RO', 'ro-RO', 'RON', 'Europe/Chisinau', true),
  ('00000000-0000-0000-0000-0000000023c1', 'RO', 'RO', 'ro-RO', 'RON', 'Europe/Chisinau', true);

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000023a1","role":"authenticated"}', true);
select public.ensure_personal_setup();

insert into public.accounts (id, household_id, name, type, currency, initial_balance)
select '00000000-0000-0000-0000-0000000023a2', public.ensure_personal_setup(),
       'Gate 23 source', 'checking', 'RON', 100;
insert into public.accounts (id, household_id, name, type, currency, initial_balance)
select '00000000-0000-0000-0000-0000000023a3', public.ensure_personal_setup(),
       'Gate 23 destination', 'savings', 'RON', 10;
insert into public.transactions
  (id, household_id, type, source, account_id, amount, currency, merchant, occurred_at)
select '00000000-0000-0000-0000-000000002301', public.ensure_personal_setup(),
       'expense', 'manual', '00000000-0000-0000-0000-0000000023a2', 20, 'RON',
       'Lifecycle expense', date '2026-08-20';
insert into public.transactions
  (id, household_id, type, source, account_id, amount, currency,
   to_account_id, to_amount, to_currency, description, occurred_at)
select '00000000-0000-0000-0000-000000002302', public.ensure_personal_setup(),
       'transfer', 'manual', '00000000-0000-0000-0000-0000000023a2', 40, 'RON',
       '00000000-0000-0000-0000-0000000023a3', 40, 'RON', 'Atomic transfer',
       date '2026-08-21';

select throws_ok(
  $$ update public.transactions set is_archived = true
     where id = '00000000-0000-0000-0000-000000002301' $$,
  'P0001', 'transaction archive state must change through its lifecycle function');
select lives_ok($$ select public.archive_transaction('00000000-0000-0000-0000-000000002301') $$);
select is((select is_archived from public.transactions where id = '00000000-0000-0000-0000-000000002301'), true);
select is((select count(*)::integer from public.transactions where id = '00000000-0000-0000-0000-000000002301'), 1,
  'soft archive keeps the expense row');
select is((select balance::text from public.account_balances where account_id = '00000000-0000-0000-0000-0000000023a2'), '60.0000',
  'archiving the expense removes exactly its -20 effect');
select is((select balance::text from public.account_balances where account_id = '00000000-0000-0000-0000-0000000023a3'), '50.0000',
  'the unrelated transfer destination remains unchanged');
select throws_ok($$ select public.archive_transaction('00000000-0000-0000-0000-000000002301') $$,
  'P0001', 'only an active transaction can be archived');
select lives_ok($$ select public.restore_transaction('00000000-0000-0000-0000-000000002301') $$);
select is((select balance::text from public.account_balances where account_id = '00000000-0000-0000-0000-0000000023a2'), '40.0000',
  'restoring the expense reinstates exactly its original effect');

select is(
  (select concat_ws('|', account_id, amount::text, currency, to_account_id, to_amount::text, to_currency)
   from public.transactions where id = '00000000-0000-0000-0000-000000002302'),
  '00000000-0000-0000-0000-0000000023a2|40.0000|RON|00000000-0000-0000-0000-0000000023a3|40.0000|RON',
  'the transfer starts with both exact legs');
select lives_ok($$ select public.archive_transaction('00000000-0000-0000-0000-000000002302') $$);
select is((select balance::text from public.account_balances where account_id = '00000000-0000-0000-0000-0000000023a2'), '80.0000',
  'archiving one transfer row removes the source leg');
select is((select balance::text from public.account_balances where account_id = '00000000-0000-0000-0000-0000000023a3'), '10.0000',
  'archiving the same row removes the destination leg atomically');
select is((select amount::text from public.transactions where id = '00000000-0000-0000-0000-000000002302'), '40.0000');
select is((select to_amount::text from public.transactions where id = '00000000-0000-0000-0000-000000002302'), '40.0000');
select is((select count(*)::integer from public.transactions where id = '00000000-0000-0000-0000-000000002302'), 1,
  'archive never duplicates or splits a transfer');
select lives_ok($$ select public.restore_transaction('00000000-0000-0000-0000-000000002302') $$);
select is((select balance::text from public.account_balances where account_id = '00000000-0000-0000-0000-0000000023a2'), '40.0000');
select is((select balance::text from public.account_balances where account_id = '00000000-0000-0000-0000-0000000023a3'), '50.0000');
select is((select count(*)::integer from public.transactions where id = '00000000-0000-0000-0000-000000002302'), 1,
  'restore keeps the transfer as the original single row');
select is(
  (select concat_ws('|', account_id, amount::text, currency, to_account_id, to_amount::text, to_currency)
   from public.transactions where id = '00000000-0000-0000-0000-000000002302'),
  '00000000-0000-0000-0000-0000000023a2|40.0000|RON|00000000-0000-0000-0000-0000000023a3|40.0000|RON',
  'restore preserves both transfer legs byte-for-byte at the numeric boundary');

select public.archive_transaction('00000000-0000-0000-0000-000000002301');
select lives_ok($$ select public.archive_account('00000000-0000-0000-0000-0000000023a2') $$);
select throws_ok($$ select public.restore_transaction('00000000-0000-0000-0000-000000002301') $$,
  'P0001', 'restore the transaction accounts first');
select is((select is_archived from public.transactions where id = '00000000-0000-0000-0000-000000002301'), true,
  'a failed restore leaves the row archived');
select lives_ok($$ select public.restore_account('00000000-0000-0000-0000-0000000023a2') $$);
select lives_ok($$ select public.restore_transaction('00000000-0000-0000-0000-000000002301') $$);

-- Receipt ownership: generic lifecycle refuses; the paired receipt lifecycle
-- still passes the new direct-write guard and keeps parent/child synchronized.
select set_config('app.receipt_ctx', 'on', true);
insert into public.receipts (
  id, household_id, transaction_id, image_sha256, content_fingerprint,
  receipt_date, receipt_currency, receipt_total, account_currency,
  account_charge_amount, client_request_id, created_by
)
select '00000000-0000-0000-0000-0000000023e1', t.household_id, t.id,
       repeat('3', 64), 'gate23-receipt', t.occurred_at, 'RON', 20, 'RON', 20,
       '00000000-0000-0000-0000-0000000023e2',
       '00000000-0000-0000-0000-0000000023a1'
from public.transactions t where t.id = '00000000-0000-0000-0000-000000002301';
select set_config('app.receipt_ctx', 'off', true);
select throws_ok($$ select public.archive_transaction('00000000-0000-0000-0000-000000002301') $$,
  'P0001', 'this transaction belongs to a receipt');
select lives_ok($$ select public.archive_receipt('00000000-0000-0000-0000-0000000023e1') $$);
select is((select is_archived from public.receipts where id = '00000000-0000-0000-0000-0000000023e1'), true);
select is((select is_archived from public.transactions where id = '00000000-0000-0000-0000-000000002301'), true);
select lives_ok($$ select public.restore_receipt('00000000-0000-0000-0000-0000000023e1') $$);
select is((select is_archived from public.receipts where id = '00000000-0000-0000-0000-0000000023e1'), false);
select is((select is_archived from public.transactions where id = '00000000-0000-0000-0000-000000002301'), false);
-- Parent RPC markers are transaction-local in production. pgTAP runs this
-- whole file inside one outer transaction, so clear the fixture marker before
-- testing that a different parent family is independently enforced.
select set_config('app.receipt_ctx', 'off', true);

-- An archived interest event still owns its archived leg.
insert into public.transactions
  (id, household_id, type, source, account_id, amount, currency, occurred_at, is_archived)
select '00000000-0000-0000-0000-000000002303', public.ensure_personal_setup(),
       'income', 'manual', '00000000-0000-0000-0000-0000000023a3', 5, 'RON',
       date '2026-08-22', true;
select set_config('app.savings_ctx', 'on', true);
insert into public.savings_interest_events
  (id, household_id, savings_account_id, event_date, currency, gross_amount,
   withholding_amount, fee_amount, net_amount, income_transaction_id,
   client_request_id, is_archived)
select '00000000-0000-0000-0000-0000000023f1', public.ensure_personal_setup(),
       '00000000-0000-0000-0000-0000000023a3', date '2026-08-22', 'RON',
       5, 0, 0, 5, '00000000-0000-0000-0000-000000002303',
       '00000000-0000-0000-0000-0000000023f2', true;
select set_config('app.savings_ctx', 'off', true);
select throws_ok($$ select public.restore_transaction('00000000-0000-0000-0000-000000002303') $$,
  'P0001', 'this transaction belongs to an interest event',
  'archiving the parent never releases ownership of an interest leg');

-- A paid recurring occurrence permanently owns its linked transaction.
insert into public.transactions
  (id, household_id, type, source, account_id, amount, currency, occurred_at)
select '00000000-0000-0000-0000-000000002304', public.ensure_personal_setup(),
       'expense', 'manual', '00000000-0000-0000-0000-0000000023a2', 7, 'RON', date '2026-08-23';
insert into public.recurring_rules
  (id, household_id, kind, account_id, amount, currency, frequency, start_date, next_due_date)
select '00000000-0000-0000-0000-0000000023d1', public.ensure_personal_setup(),
       'expense', '00000000-0000-0000-0000-0000000023a2', 7, 'RON',
       'monthly', date '2026-08-23', date '2026-09-23';
insert into public.recurring_occurrences
  (id, household_id, rule_id, due_date, status, transaction_id)
select '00000000-0000-0000-0000-0000000023d2', public.ensure_personal_setup(),
       '00000000-0000-0000-0000-0000000023d1', date '2026-08-23', 'paid',
       '00000000-0000-0000-0000-000000002304';
select throws_ok($$ select public.archive_transaction('00000000-0000-0000-0000-000000002304') $$,
  'P0001', 'this transaction paid a scheduled bill');

-- Household and role isolation.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000023b1","role":"authenticated"}', true);
select public.ensure_personal_setup();
insert into public.accounts (id, household_id, name, type, currency)
select '00000000-0000-0000-0000-0000000023b2', public.ensure_personal_setup(), 'Foreign', 'cash', 'RON';
insert into public.transactions (id, household_id, type, account_id, amount, currency, occurred_at)
select '00000000-0000-0000-0000-0000000023b3', public.ensure_personal_setup(), 'expense',
       '00000000-0000-0000-0000-0000000023b2', 1, 'RON', current_date;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000023a1","role":"authenticated"}', true);
select throws_ok($$ select public.archive_transaction('00000000-0000-0000-0000-0000000023b3') $$,
  'P0001', 'transaction not found or inaccessible');

reset role;
alter table public.household_members disable trigger household_members_bootstrap_check;
insert into public.household_members (household_id, user_id, role)
select household_id, '00000000-0000-0000-0000-0000000023c1', 'viewer'
from public.household_members where user_id = '00000000-0000-0000-0000-0000000023a1';
alter table public.household_members enable trigger household_members_bootstrap_check;
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000023c1","role":"authenticated"}', true);
select throws_ok($$ select public.archive_transaction('00000000-0000-0000-0000-000000002302') $$,
  'P0001', 'transaction not found or inaccessible');

set local role anon;
select throws_ok($$ select public.archive_transaction('00000000-0000-0000-0000-000000002302') $$,
  '42501', null, 'anon cannot execute the archive RPC');
select throws_ok($$ select * from public.list_archived_transactions_page(
  '00000000-0000-0000-0000-000000000000', 100, null, null, null) $$,
  '42501', null, 'anon cannot execute the archived-history RPC');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000023a1","role":"authenticated"}', true);
select lives_ok($$ select public.archive_transaction('00000000-0000-0000-0000-000000002302') $$);
select ok(
  (select array_agg(id order by id) @> array[
     '00000000-0000-0000-0000-000000002302'::uuid,
     '00000000-0000-0000-0000-000000002303'::uuid]
   from public.list_archived_transactions_page(public.ensure_personal_setup(), 100, null, null, null)),
  'archived history exposes generic and parent-owned rows without losing either');
select is(
  (select amount from public.list_archived_transactions_page(
     public.ensure_personal_setup(), 100, null, null, null)
   where id = '00000000-0000-0000-0000-000000002302'),
  '40.0000', 'archived history returns money as an exact decimal string');
select lives_ok($$ select public.restore_transaction('00000000-0000-0000-0000-000000002302') $$);
select ok(not has_table_privilege('authenticated', 'public.transactions', 'DELETE'),
  'transaction lifecycle never grants hard delete');

select * from finish();
rollback;
