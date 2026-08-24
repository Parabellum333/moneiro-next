-- Gate 21 / F-11-10: bounded Planning histories and whole-history aggregates.
-- Run against the fresh local stack only: npx supabase test db --local

begin;
select plan(52);

insert into auth.users (id, email) values
  ('21000000-0000-0000-0000-0000000000a1', 'gate21-a@example.test'),
  ('21000000-0000-0000-0000-0000000000b1', 'gate21-b@example.test');

alter table public.household_members disable trigger household_members_bootstrap_check;
insert into public.households (id, created_by, base_currency) values
  ('21000000-0000-0000-0000-000000000a00', '21000000-0000-0000-0000-0000000000a1', 'RON'),
  ('21000000-0000-0000-0000-000000000b00', '21000000-0000-0000-0000-0000000000b1', 'RON');
insert into public.household_members (household_id, user_id, role) values
  ('21000000-0000-0000-0000-000000000a00', '21000000-0000-0000-0000-0000000000a1', 'owner'),
  ('21000000-0000-0000-0000-000000000b00', '21000000-0000-0000-0000-0000000000b1', 'owner');
alter table public.household_members enable trigger household_members_bootstrap_check;

insert into public.accounts
  (id, household_id, name, type, currency, initial_balance, is_liability, available_for_spending)
values
  ('21000000-0000-0000-0000-00000000a101', '21000000-0000-0000-0000-000000000a00', 'A cash', 'checking', 'RON', 1000, false, true),
  ('21000000-0000-0000-0000-00000000a102', '21000000-0000-0000-0000-000000000a00', 'A savings', 'savings', 'RON', 1000, false, false),
  ('21000000-0000-0000-0000-00000000a103', '21000000-0000-0000-0000-000000000a00', 'A loan', 'loan', 'RON', -1000, true, false),
  ('21000000-0000-0000-0000-00000000b102', '21000000-0000-0000-0000-000000000b00', 'B savings', 'savings', 'RON', 1000, false, false),
  ('21000000-0000-0000-0000-00000000b103', '21000000-0000-0000-0000-000000000b00', 'B loan', 'loan', 'RON', -1000, true, false);

insert into public.debt_details (id, household_id, account_id, apr) values
  ('21000000-0000-0000-0000-00000000ad01', '21000000-0000-0000-0000-000000000a00', '21000000-0000-0000-0000-00000000a103', 8),
  ('21000000-0000-0000-0000-00000000bd01', '21000000-0000-0000-0000-000000000b00', '21000000-0000-0000-0000-00000000b103', 9);
insert into public.savings_details (id, household_id, account_id, apy) values
  ('21000000-0000-0000-0000-00000000aa01', '21000000-0000-0000-0000-000000000a00', '21000000-0000-0000-0000-00000000a102', 4),
  ('21000000-0000-0000-0000-00000000ba01', '21000000-0000-0000-0000-000000000b00', '21000000-0000-0000-0000-00000000b102', 5);
insert into public.savings_goals
  (id, household_id, title, goal_type, currency, target_amount, funding_mode)
values
  ('21000000-0000-0000-0000-00000000ae01', '21000000-0000-0000-0000-000000000a00', 'A goal', 'other', 'RON', 1000, 'virtual_reserve'),
  ('21000000-0000-0000-0000-00000000be01', '21000000-0000-0000-0000-000000000b00', 'B goal', 'other', 'RON', 1000, 'virtual_reserve');

insert into public.debt_rate_periods
  (id, household_id, debt_detail_id, effective_from, annual_rate, source)
select ('21000000-0000-0000-0000-' || lpad((1000 + n)::text, 12, '0'))::uuid,
       '21000000-0000-0000-0000-000000000a00', '21000000-0000-0000-0000-00000000ad01',
       date '2026-01-01' + n, 5 + n, 'manual'
from generate_series(1, 5) n;
insert into public.debt_rate_periods
  (id, household_id, debt_detail_id, effective_from, annual_rate, source)
values ('21000000-0000-0000-0000-000000009001', '21000000-0000-0000-0000-000000000b00',
        '21000000-0000-0000-0000-00000000bd01', date '2026-01-01', 9, 'manual');

insert into public.savings_rate_periods
  (id, household_id, savings_detail_id, effective_from, annual_rate, source)
select ('21000000-0000-0000-0000-' || lpad((2000 + n)::text, 12, '0'))::uuid,
       '21000000-0000-0000-0000-000000000a00', '21000000-0000-0000-0000-00000000aa01',
       date '2026-02-01' + n, 3 + n, 'manual'
from generate_series(1, 5) n;
insert into public.savings_rate_periods
  (id, household_id, savings_detail_id, effective_from, annual_rate, source)
values ('21000000-0000-0000-0000-000000009002', '21000000-0000-0000-0000-000000000b00',
        '21000000-0000-0000-0000-00000000ba01', date '2026-01-01', 5, 'manual');

select set_config('app.savings_ctx', 'on', true);
insert into public.goal_reserve_events
  (id, household_id, goal_id, account_id, event_type, amount, currency, occurred_at, client_request_id, is_archived, created_at)
values
  ('21000000-0000-0000-0000-000000003001', '21000000-0000-0000-0000-000000000a00', '21000000-0000-0000-0000-00000000ae01', '21000000-0000-0000-0000-00000000a101', 'reserve', 100, 'RON', '2026-03-01', '21000000-0000-0000-0000-000000004001', false, '2026-03-01 10:00Z'),
  ('21000000-0000-0000-0000-000000003002', '21000000-0000-0000-0000-000000000a00', '21000000-0000-0000-0000-00000000ae01', '21000000-0000-0000-0000-00000000a101', 'release', 25, 'RON', '2026-03-02', '21000000-0000-0000-0000-000000004002', false, '2026-03-02 10:00Z'),
  ('21000000-0000-0000-0000-000000003003', '21000000-0000-0000-0000-000000000a00', '21000000-0000-0000-0000-00000000ae01', '21000000-0000-0000-0000-00000000a101', 'adjustment', 5, 'RON', '2026-03-03', '21000000-0000-0000-0000-000000004003', false, '2026-03-03 10:00Z'),
  ('21000000-0000-0000-0000-000000003004', '21000000-0000-0000-0000-000000000a00', '21000000-0000-0000-0000-00000000ae01', '21000000-0000-0000-0000-00000000a101', 'reserve', 999, 'RON', '2026-03-04', '21000000-0000-0000-0000-000000004004', true, '2026-03-04 10:00Z'),
  ('21000000-0000-0000-0000-000000003005', '21000000-0000-0000-0000-000000000b00', '21000000-0000-0000-0000-00000000be01', '21000000-0000-0000-0000-00000000b102', 'reserve', 50, 'RON', '2026-03-01', '21000000-0000-0000-0000-000000004005', false, '2026-03-01 10:00Z');

insert into public.transactions
  (id, household_id, type, status, source, account_id, amount, currency, base_amount, base_currency, occurred_at)
values
  ('21000000-0000-0000-0000-000000005001', '21000000-0000-0000-0000-000000000a00', 'income', 'cleared', 'manual', '21000000-0000-0000-0000-00000000a102', 10, 'RON', 10, 'RON', '2026-04-01'),
  ('21000000-0000-0000-0000-000000005002', '21000000-0000-0000-0000-000000000a00', 'income', 'cleared', 'manual', '21000000-0000-0000-0000-00000000a102', 20, 'RON', 20, 'RON', '2026-04-02'),
  ('21000000-0000-0000-0000-000000005003', '21000000-0000-0000-0000-000000000a00', 'income', 'cleared', 'manual', '21000000-0000-0000-0000-00000000a102', 30, 'RON', 30, 'RON', '2026-04-03'),
  ('21000000-0000-0000-0000-000000005004', '21000000-0000-0000-0000-000000000a00', 'income', 'cleared', 'manual', '21000000-0000-0000-0000-00000000a102', 40, 'RON', 40, 'RON', '2026-04-04'),
  ('21000000-0000-0000-0000-000000005005', '21000000-0000-0000-0000-000000000b00', 'income', 'cleared', 'manual', '21000000-0000-0000-0000-00000000b102', 50, 'RON', 50, 'RON', '2026-04-01');
insert into public.savings_interest_events
  (id, household_id, savings_account_id, event_date, currency, gross_amount, withholding_amount, fee_amount, net_amount, income_transaction_id, client_request_id, is_archived, created_at)
values
  ('21000000-0000-0000-0000-000000006001', '21000000-0000-0000-0000-000000000a00', '21000000-0000-0000-0000-00000000a102', '2026-04-01', 'RON', 10, 1, 2, 7, '21000000-0000-0000-0000-000000005001', '21000000-0000-0000-0000-000000007001', false, '2026-04-01 10:00Z'),
  ('21000000-0000-0000-0000-000000006002', '21000000-0000-0000-0000-000000000a00', '21000000-0000-0000-0000-00000000a102', '2026-04-02', 'RON', 20, 2, 3, 15, '21000000-0000-0000-0000-000000005002', '21000000-0000-0000-0000-000000007002', false, '2026-04-02 10:00Z'),
  ('21000000-0000-0000-0000-000000006003', '21000000-0000-0000-0000-000000000a00', '21000000-0000-0000-0000-00000000a102', '2026-04-03', 'RON', 30, 3, 4, 23, '21000000-0000-0000-0000-000000005003', '21000000-0000-0000-0000-000000007003', false, '2026-04-03 10:00Z'),
  ('21000000-0000-0000-0000-000000006004', '21000000-0000-0000-0000-000000000a00', '21000000-0000-0000-0000-00000000a102', '2026-04-04', 'RON', 40, 4, 5, 31, '21000000-0000-0000-0000-000000005004', '21000000-0000-0000-0000-000000007004', true, '2026-04-04 10:00Z'),
  ('21000000-0000-0000-0000-000000006005', '21000000-0000-0000-0000-000000000b00', '21000000-0000-0000-0000-00000000b102', '2026-04-01', 'RON', 50, 5, 5, 40, '21000000-0000-0000-0000-000000005005', '21000000-0000-0000-0000-000000007005', false, '2026-04-01 10:00Z');

-- 1..6 exact function signatures.
select has_function('public', 'list_debt_rate_periods_page', array['uuid','uuid','integer','date','uuid']);
select has_function('public', 'list_goal_reserve_events_page', array['uuid','uuid','integer','date','timestamptz','uuid']);
select has_function('public', 'list_savings_interest_events_page', array['uuid','uuid','integer','date','timestamptz','uuid']);
select has_function('public', 'list_savings_rate_periods_page', array['uuid','uuid','integer','date','uuid']);
select has_function('public', 'summarize_savings_interest', array['uuid']);
select has_function('public', 'summarize_goal_account_reserves', array['uuid']);

-- 7..18 invoker + stable.
select is(prosecdef, false) from pg_proc where oid='public.list_debt_rate_periods_page(uuid,uuid,integer,date,uuid)'::regprocedure;
select is(prosecdef, false) from pg_proc where oid='public.list_goal_reserve_events_page(uuid,uuid,integer,date,timestamptz,uuid)'::regprocedure;
select is(prosecdef, false) from pg_proc where oid='public.list_savings_interest_events_page(uuid,uuid,integer,date,timestamptz,uuid)'::regprocedure;
select is(prosecdef, false) from pg_proc where oid='public.list_savings_rate_periods_page(uuid,uuid,integer,date,uuid)'::regprocedure;
select is(prosecdef, false) from pg_proc where oid='public.summarize_savings_interest(uuid)'::regprocedure;
select is(prosecdef, false) from pg_proc where oid='public.summarize_goal_account_reserves(uuid)'::regprocedure;
select is(provolatile::text, 's') from pg_proc where oid='public.list_debt_rate_periods_page(uuid,uuid,integer,date,uuid)'::regprocedure;
select is(provolatile::text, 's') from pg_proc where oid='public.list_goal_reserve_events_page(uuid,uuid,integer,date,timestamptz,uuid)'::regprocedure;
select is(provolatile::text, 's') from pg_proc where oid='public.list_savings_interest_events_page(uuid,uuid,integer,date,timestamptz,uuid)'::regprocedure;
select is(provolatile::text, 's') from pg_proc where oid='public.list_savings_rate_periods_page(uuid,uuid,integer,date,uuid)'::regprocedure;
select is(provolatile::text, 's') from pg_proc where oid='public.summarize_savings_interest(uuid)'::regprocedure;
select is(provolatile::text, 's') from pg_proc where oid='public.summarize_goal_account_reserves(uuid)'::regprocedure;

-- 19..24 authenticated-only execution.
select ok(has_function_privilege('authenticated','public.list_debt_rate_periods_page(uuid,uuid,integer,date,uuid)','EXECUTE'));
select ok(has_function_privilege('authenticated','public.list_goal_reserve_events_page(uuid,uuid,integer,date,timestamptz,uuid)','EXECUTE'));
select ok(has_function_privilege('authenticated','public.list_savings_interest_events_page(uuid,uuid,integer,date,timestamptz,uuid)','EXECUTE'));
select ok(has_function_privilege('authenticated','public.list_savings_rate_periods_page(uuid,uuid,integer,date,uuid)','EXECUTE'));
select ok(has_function_privilege('authenticated','public.summarize_savings_interest(uuid)','EXECUTE'));
select ok(has_function_privilege('authenticated','public.summarize_goal_account_reserves(uuid)','EXECUTE'));

-- 25..28 supporting keyset indexes.
select has_index('public','debt_rate_periods','debt_rate_periods_keyset_idx','debt rate keyset index exists');
select has_index('public','goal_reserve_events','goal_reserve_events_keyset_idx','reserve-event keyset index exists');
select has_index('public','savings_interest_events','savings_interest_events_keyset_idx','interest-event keyset index exists');
select has_index('public','savings_rate_periods','savings_rate_periods_keyset_idx','savings rate keyset index exists');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"21000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);

-- 29..32 debt rate page and cursor.
select is((select count(*)::int from public.list_debt_rate_periods_page('21000000-0000-0000-0000-000000000a00','21000000-0000-0000-0000-00000000ad01',2)), 3);
select is((select array_agg(effective_from order by effective_from desc) from public.list_debt_rate_periods_page('21000000-0000-0000-0000-000000000a00','21000000-0000-0000-0000-00000000ad01',2)), array[date '2026-01-06',date '2026-01-05',date '2026-01-04']);
select is((select count(*)::int from public.list_debt_rate_periods_page('21000000-0000-0000-0000-000000000a00','21000000-0000-0000-0000-00000000ad01',2,date '2026-01-05','21000000-0000-0000-0000-000000001004')), 3);
select throws_ok($$select * from public.list_debt_rate_periods_page('21000000-0000-0000-0000-000000000a00','21000000-0000-0000-0000-00000000ad01',2,date '2026-01-05',null)$$,'22023');

-- 33..38 remaining pages include lifecycle-visible archived rows and preserve
-- exact text wire shape at the SQL boundary.
select is((select count(*)::int from public.list_goal_reserve_events_page('21000000-0000-0000-0000-000000000a00','21000000-0000-0000-0000-00000000ae01',2)), 3);
select is((select amount from public.list_goal_reserve_events_page('21000000-0000-0000-0000-000000000a00','21000000-0000-0000-0000-00000000ae01',2) order by occurred_at desc limit 1), '999.0000');
select is((select count(*)::int from public.list_savings_interest_events_page('21000000-0000-0000-0000-000000000a00','21000000-0000-0000-0000-00000000a102',2)), 3);
select is((select net_amount from public.list_savings_interest_events_page('21000000-0000-0000-0000-000000000a00','21000000-0000-0000-0000-00000000a102',2) order by event_date desc limit 1), '31.0000');
select is((select count(*)::int from public.list_savings_rate_periods_page('21000000-0000-0000-0000-000000000a00','21000000-0000-0000-0000-00000000aa01',2)), 3);
select is((select annual_rate from public.list_savings_rate_periods_page('21000000-0000-0000-0000-000000000a00','21000000-0000-0000-0000-00000000aa01',2) order by effective_from desc limit 1), '8.000000');

-- 39..41 whole-history totals exclude archived rows and do not depend on pages.
select is((select net_amount from public.summarize_savings_interest('21000000-0000-0000-0000-000000000a00')), '45.0000');
select is((select event_count from public.summarize_savings_interest('21000000-0000-0000-0000-000000000a00')), 3);
select is((select reserved from public.summarize_goal_account_reserves('21000000-0000-0000-0000-000000000a00')), '80.0000');

-- 42..47 every cross-household target and aggregate is refused.
select throws_ok($$select * from public.list_debt_rate_periods_page('21000000-0000-0000-0000-000000000a00','21000000-0000-0000-0000-00000000bd01')$$,'42501');
select throws_ok($$select * from public.list_goal_reserve_events_page('21000000-0000-0000-0000-000000000a00','21000000-0000-0000-0000-00000000be01')$$,'42501');
select throws_ok($$select * from public.list_savings_interest_events_page('21000000-0000-0000-0000-000000000a00','21000000-0000-0000-0000-00000000b102')$$,'42501');
select throws_ok($$select * from public.list_savings_rate_periods_page('21000000-0000-0000-0000-000000000a00','21000000-0000-0000-0000-00000000ba01')$$,'42501');
select throws_ok($$select * from public.summarize_savings_interest('21000000-0000-0000-0000-000000000b00')$$,'42501');
select throws_ok($$select * from public.summarize_goal_account_reserves('21000000-0000-0000-0000-000000000b00')$$,'42501');

-- 48..52 unauthenticated/null/limit semantics and no duplicate first-page ids.
select set_config('request.jwt.claims', null, true);
select throws_ok($$select * from public.list_debt_rate_periods_page('21000000-0000-0000-0000-000000000a00','21000000-0000-0000-0000-00000000ad01')$$,'28000');
select throws_ok($$select * from public.summarize_savings_interest('21000000-0000-0000-0000-000000000a00')$$,'28000');
select set_config('request.jwt.claims', '{"sub":"21000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
select throws_ok($$select * from public.summarize_savings_interest(null)$$,'22023');
select is((select count(*)::int from public.list_debt_rate_periods_page('21000000-0000-0000-0000-000000000a00','21000000-0000-0000-0000-00000000ad01',0)), 2);
select is((select count(distinct id)::int from public.list_debt_rate_periods_page('21000000-0000-0000-0000-000000000a00','21000000-0000-0000-0000-00000000ad01',100)), 5);

select * from finish();
rollback;
