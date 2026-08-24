-- Gate 22: account/category archive and restore lifecycle consistency.
-- All fixtures are synthetic and the transaction is rolled back.
begin;
select plan(45);

select has_function('public', 'archive_account', array['uuid']);
select has_function('public', 'restore_account', array['uuid']);
select has_function('public', 'archive_category', array['uuid']);
select has_function('public', 'restore_category', array['uuid']);

select is(prosecdef, false) from pg_proc where oid = 'public.archive_account(uuid)'::regprocedure;
select is(prosecdef, false) from pg_proc where oid = 'public.restore_account(uuid)'::regprocedure;
select is(prosecdef, false) from pg_proc where oid = 'public.archive_category(uuid)'::regprocedure;
select is(prosecdef, false) from pg_proc where oid = 'public.restore_category(uuid)'::regprocedure;

select is(proconfig, array['search_path=""']) from pg_proc where oid = 'public.archive_account(uuid)'::regprocedure;
select is(proconfig, array['search_path=""']) from pg_proc where oid = 'public.restore_account(uuid)'::regprocedure;
select is(proconfig, array['search_path=""']) from pg_proc where oid = 'public.archive_category(uuid)'::regprocedure;
select is(proconfig, array['search_path=""']) from pg_proc where oid = 'public.restore_category(uuid)'::regprocedure;

select ok(not has_function_privilege('anon', 'public.archive_account(uuid)', 'EXECUTE'));
select ok(not has_function_privilege('anon', 'public.restore_account(uuid)', 'EXECUTE'));
select ok(not has_function_privilege('anon', 'public.archive_category(uuid)', 'EXECUTE'));
select ok(not has_function_privilege('anon', 'public.restore_category(uuid)', 'EXECUTE'));
select ok(has_function_privilege('authenticated', 'public.archive_account(uuid)', 'EXECUTE'));
select ok(has_function_privilege('authenticated', 'public.restore_account(uuid)', 'EXECUTE'));
select ok(has_function_privilege('authenticated', 'public.archive_category(uuid)', 'EXECUTE'));
select ok(has_function_privilege('authenticated', 'public.restore_category(uuid)', 'EXECUTE'));

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000022a1', 'gate22-owner@example.test'),
  ('00000000-0000-0000-0000-0000000022b1', 'gate22-other@example.test'),
  ('00000000-0000-0000-0000-0000000022c1', 'gate22-viewer@example.test');

insert into public.profiles
  (id, country_code, fiscal_residence_country_code, locale, base_currency, timezone, onboarding_completed)
values
  ('00000000-0000-0000-0000-0000000022a1', 'RO', 'RO', 'ro-RO', 'RON', 'Europe/Chisinau', true),
  ('00000000-0000-0000-0000-0000000022b1', 'RO', 'RO', 'ro-RO', 'RON', 'Europe/Chisinau', true),
  ('00000000-0000-0000-0000-0000000022c1', 'RO', 'RO', 'ro-RO', 'RON', 'Europe/Chisinau', true);

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000022a1","role":"authenticated"}', true);
select public.ensure_personal_setup();

insert into public.accounts (id, household_id, name, type, currency, initial_balance)
select '00000000-0000-0000-0000-0000000022a2', public.ensure_personal_setup(),
       'Lifecycle account', 'cash', 'RON', '100.0000';
insert into public.categories (id, household_id, name, kind, is_default)
select '00000000-0000-0000-0000-0000000022a3', public.ensure_personal_setup(),
       'Lifecycle category', 'income', false;
insert into public.transactions
  (id, household_id, type, account_id, category_id, amount, currency, occurred_at)
select '00000000-0000-0000-0000-0000000022a4', public.ensure_personal_setup(),
       'income', '00000000-0000-0000-0000-0000000022a2',
       '00000000-0000-0000-0000-0000000022a3', '25.0000', 'RON', current_date;

select throws_ok(
  $$ update public.accounts set is_archived = true where id = '00000000-0000-0000-0000-0000000022a2' $$,
  'P0001', 'account archive state must change through its lifecycle function');
select lives_ok(
  $$ select public.archive_account('00000000-0000-0000-0000-0000000022a2') $$);
select is((select is_archived from public.accounts where id = '00000000-0000-0000-0000-0000000022a2'), true);
select is((select balance::text from public.account_balances where account_id = '00000000-0000-0000-0000-0000000022a2'), '125.0000');
select is((select count(*)::integer from public.transactions where account_id = '00000000-0000-0000-0000-0000000022a2'), 1);
select throws_ok(
  $$ update public.accounts set is_archived = false where id = '00000000-0000-0000-0000-0000000022a2' $$,
  'P0001', 'account archive state must change through its lifecycle function',
  'the account lifecycle context is reset after the RPC');
select lives_ok(
  $$ select public.restore_account('00000000-0000-0000-0000-0000000022a2') $$);
select is((select is_archived from public.accounts where id = '00000000-0000-0000-0000-0000000022a2'), false);
select is((select balance::text from public.account_balances where account_id = '00000000-0000-0000-0000-0000000022a2'), '125.0000');
select throws_ok(
  $$ select public.restore_account('00000000-0000-0000-0000-0000000022a2') $$,
  'P0001', 'only an archived account can be restored');

select throws_ok(
  $$ update public.categories set is_archived = true where id = '00000000-0000-0000-0000-0000000022a3' $$,
  'P0001', 'category archive state must change through its lifecycle function');
select lives_ok(
  $$ select public.archive_category('00000000-0000-0000-0000-0000000022a3') $$);
select is((select is_archived from public.categories where id = '00000000-0000-0000-0000-0000000022a3'), true);
select is((select category_id from public.transactions where id = '00000000-0000-0000-0000-0000000022a4'),
          '00000000-0000-0000-0000-0000000022a3'::uuid);
select throws_ok(
  $$ insert into public.categories (household_id, name, kind, is_default)
     select public.ensure_personal_setup(), ' lifecycle CATEGORY ', 'income', false $$,
  '23505', null, 'the archived name remains reserved');
select throws_ok(
  $$ update public.categories set is_archived = false where id = '00000000-0000-0000-0000-0000000022a3' $$,
  'P0001', 'category archive state must change through its lifecycle function',
  'the category lifecycle context is reset after the RPC');
select lives_ok(
  $$ select public.restore_category('00000000-0000-0000-0000-0000000022a3') $$);
select is((select is_archived from public.categories where id = '00000000-0000-0000-0000-0000000022a3'), false);
select throws_ok(
  $$ select public.restore_category('00000000-0000-0000-0000-0000000022a3') $$,
  'P0001', 'only an archived category can be restored');
select throws_ok(
  $$ select public.archive_category((select id from public.categories where key = 'groceries')) $$,
  'P0001', 'a system category cannot be archived or restored');

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000022b1","role":"authenticated"}', true);
select public.ensure_personal_setup();
insert into public.accounts (id, household_id, name, type, currency)
select '00000000-0000-0000-0000-0000000022b2', public.ensure_personal_setup(), 'Foreign account', 'cash', 'RON';
insert into public.categories (id, household_id, name, kind, is_default)
select '00000000-0000-0000-0000-0000000022b3', public.ensure_personal_setup(), 'Foreign category', 'expense', false;

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000022a1","role":"authenticated"}', true);
select throws_ok(
  $$ select public.archive_account('00000000-0000-0000-0000-0000000022b2') $$,
  'P0001', 'account not found or inaccessible');
select throws_ok(
  $$ select public.archive_category('00000000-0000-0000-0000-0000000022b3') $$,
  'P0001', 'category not found or inaccessible');

reset role;
alter table public.household_members disable trigger household_members_bootstrap_check;
insert into public.household_members (household_id, user_id, role)
select household_id, '00000000-0000-0000-0000-0000000022c1', 'viewer'
from public.household_members where user_id = '00000000-0000-0000-0000-0000000022a1';
alter table public.household_members enable trigger household_members_bootstrap_check;
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000022c1","role":"authenticated"}', true);
select throws_ok(
  $$ select public.archive_account('00000000-0000-0000-0000-0000000022a2') $$,
  'P0001', 'account not found or inaccessible',
  'a viewer cannot acquire the lifecycle row lock through UPDATE RLS');

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000022a1","role":"authenticated"}', true);
select is((select is_archived from public.accounts where id = '00000000-0000-0000-0000-0000000022a2'), false);
select is((select is_archived from public.categories where id = '00000000-0000-0000-0000-0000000022a3'), false);

select * from finish();
rollback;
