-- Gate 27: report summaries preserve exact decimals, status, currency,
-- household isolation and the canonical account-balance effect formula.
begin;
select no_plan();

insert into auth.users (id, email) values
  ('27000000-0000-0000-0000-0000000000a1', 'gate27-owner@example.test'),
  ('27000000-0000-0000-0000-0000000000a2', 'gate27-viewer@example.test'),
  ('27000000-0000-0000-0000-0000000000b1', 'gate27-outsider@example.test');

alter table public.household_members disable trigger household_members_bootstrap_check;
insert into public.households (id, created_by, base_currency) values
  ('27000000-0000-0000-0000-000000000a00', '27000000-0000-0000-0000-0000000000a1', 'RON'),
  ('27000000-0000-0000-0000-000000000b00', '27000000-0000-0000-0000-0000000000b1', 'RON');
insert into public.household_members (household_id, user_id, role) values
  ('27000000-0000-0000-0000-000000000a00', '27000000-0000-0000-0000-0000000000a1', 'owner'),
  ('27000000-0000-0000-0000-000000000a00', '27000000-0000-0000-0000-0000000000a2', 'viewer'),
  ('27000000-0000-0000-0000-000000000b00', '27000000-0000-0000-0000-0000000000b1', 'owner');
alter table public.household_members enable trigger household_members_bootstrap_check;

-- The fixture needs four active accounts to prove current net-worth inclusion
-- and exclusion independently. Mark only this rolled-back synthetic household
-- Pro instead of weakening or bypassing the real Free account limit.
insert into public.billing_customers (household_id, ls_customer_id) values
  ('27000000-0000-0000-0000-000000000a00', 'gate27-pro-customer');
insert into public.subscriptions
  (household_id, ls_customer_id, ls_subscription_id, variant_id, status, provider_updated_at)
values
  ('27000000-0000-0000-0000-000000000a00', 'gate27-pro-customer',
   'gate27-pro-subscription', 'variant-monthly', 'active', now());

insert into public.accounts
  (id, household_id, name, type, currency, initial_balance,
   include_in_net_worth, is_liability, available_for_spending, is_archived)
values
  ('27000000-0000-0000-0000-00000000a101', '27000000-0000-0000-0000-000000000a00', 'RON asset', 'checking', 'RON', 1000, true, false, true, false),
  ('27000000-0000-0000-0000-00000000a102', '27000000-0000-0000-0000-000000000a00', 'RON card', 'card', 'RON', -100, true, true, false, false),
  ('27000000-0000-0000-0000-00000000a103', '27000000-0000-0000-0000-000000000a00', 'EUR asset', 'checking', 'EUR', 200, true, false, true, false),
  ('27000000-0000-0000-0000-00000000a104', '27000000-0000-0000-0000-000000000a00', 'Archived', 'checking', 'RON', 999, true, false, true, true),
  ('27000000-0000-0000-0000-00000000a105', '27000000-0000-0000-0000-000000000a00', 'Excluded', 'checking', 'RON', 888, false, false, true, false),
  ('27000000-0000-0000-0000-00000000b101', '27000000-0000-0000-0000-000000000b00', 'Other', 'checking', 'RON', 777, true, false, true, false);

insert into public.categories (id, household_id, key, kind, is_default) values
  ('27000000-0000-0000-0000-00000000c101', '27000000-0000-0000-0000-000000000a00', 'salary', 'income', true),
  ('27000000-0000-0000-0000-00000000c102', '27000000-0000-0000-0000-000000000a00', 'groceries', 'expense', true),
  ('27000000-0000-0000-0000-00000000c201', '27000000-0000-0000-0000-000000000b00', 'salary', 'income', true);

insert into public.transactions
  (id, household_id, type, status, source, account_id, category_id,
   amount, currency, to_account_id, to_amount, to_currency, occurred_at,
   is_archived)
values
  ('27000000-0000-0000-0000-00000000d101', '27000000-0000-0000-0000-000000000a00', 'income', 'cleared', 'manual', '27000000-0000-0000-0000-00000000a101', '27000000-0000-0000-0000-00000000c101', 100, 'RON', null, null, null, '2026-01-01', false),
  ('27000000-0000-0000-0000-00000000d102', '27000000-0000-0000-0000-000000000a00', 'expense', 'cleared', 'manual', '27000000-0000-0000-0000-00000000a101', '27000000-0000-0000-0000-00000000c102', 40, 'RON', null, null, null, '2026-01-01', false),
  ('27000000-0000-0000-0000-00000000d103', '27000000-0000-0000-0000-000000000a00', 'expense', 'pending', 'manual', '27000000-0000-0000-0000-00000000a101', '27000000-0000-0000-0000-00000000c102', 10, 'RON', null, null, null, '2026-01-01', false),
  ('27000000-0000-0000-0000-00000000d104', '27000000-0000-0000-0000-000000000a00', 'transfer', 'cleared', 'manual', '27000000-0000-0000-0000-00000000a101', null, 100, 'RON', '27000000-0000-0000-0000-00000000a102', 100, 'RON', '2026-01-02', false),
  ('27000000-0000-0000-0000-00000000d105', '27000000-0000-0000-0000-000000000a00', 'expense', 'cleared', 'manual', '27000000-0000-0000-0000-00000000a102', '27000000-0000-0000-0000-00000000c102', 20, 'RON', null, null, null, '2026-01-02', false),
  ('27000000-0000-0000-0000-00000000d106', '27000000-0000-0000-0000-000000000a00', 'income', 'cleared', 'manual', '27000000-0000-0000-0000-00000000a103', '27000000-0000-0000-0000-00000000c101', 50, 'EUR', null, null, null, '2026-01-02', false),
  ('27000000-0000-0000-0000-00000000d107', '27000000-0000-0000-0000-000000000a00', 'transfer', 'cleared', 'manual', '27000000-0000-0000-0000-00000000a101', null, 50, 'RON', '27000000-0000-0000-0000-00000000a103', 10, 'EUR', '2026-01-02', false),
  ('27000000-0000-0000-0000-00000000d108', '27000000-0000-0000-0000-000000000a00', 'adjustment', 'cleared', 'manual', '27000000-0000-0000-0000-00000000a101', null, 5, 'RON', null, null, null, '2026-01-02', false),
  ('27000000-0000-0000-0000-00000000d109', '27000000-0000-0000-0000-000000000a00', 'expense', 'cleared', 'manual', '27000000-0000-0000-0000-00000000a101', '27000000-0000-0000-0000-00000000c102', 999, 'RON', null, null, null, '2026-01-02', true),
  ('27000000-0000-0000-0000-00000000d201', '27000000-0000-0000-0000-000000000b00', 'income', 'cleared', 'manual', '27000000-0000-0000-0000-00000000b101', '27000000-0000-0000-0000-00000000c201', 777, 'RON', null, null, null, '2026-01-01', false);

select has_function('public', 'get_report_cash_flow_daily', array['uuid','date','date','uuid[]','uuid[]','text[]']);
select has_function('public', 'get_report_spending_by_category', array['uuid','date','date','uuid[]','uuid[]','text[]']);
select has_function('public', 'get_report_net_worth_daily', array['uuid','date','date','uuid[]','text[]']);
select is((select prosecdef from pg_proc where oid = 'public.get_report_cash_flow_daily(uuid,date,date,uuid[],uuid[],text[])'::regprocedure), false);
select is((select prosecdef from pg_proc where oid = 'public.get_report_spending_by_category(uuid,date,date,uuid[],uuid[],text[])'::regprocedure), false);
select is((select prosecdef from pg_proc where oid = 'public.get_report_net_worth_daily(uuid,date,date,uuid[],text[])'::regprocedure), false);
select ok(has_function_privilege('authenticated', 'public.get_report_cash_flow_daily(uuid,date,date,uuid[],uuid[],text[])', 'EXECUTE'));
select ok(not has_function_privilege('anon', 'public.get_report_cash_flow_daily(uuid,date,date,uuid[],uuid[],text[])', 'EXECUTE'));
select ok(not has_function_privilege('anon', 'public.get_report_spending_by_category(uuid,date,date,uuid[],uuid[],text[])', 'EXECUTE'));
select ok(not has_function_privilege('anon', 'public.get_report_net_worth_daily(uuid,date,date,uuid[],text[])', 'EXECUTE'));

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"27000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);

select is((select income_amount from public.get_report_cash_flow_daily(
  '27000000-0000-0000-0000-000000000a00', '2026-01-01', '2026-01-03')
  where report_date = '2026-01-01' and currency = 'RON' and status = 'cleared'), '100.0000',
  'cash flow keeps the exact cleared RON income');
select is((select expense_amount from public.get_report_cash_flow_daily(
  '27000000-0000-0000-0000-000000000a00', '2026-01-01', '2026-01-03')
  where report_date = '2026-01-01' and currency = 'RON' and status = 'cleared'), '40.0000',
  'cash flow keeps the exact cleared RON expense');
select is((select expense_amount from public.get_report_cash_flow_daily(
  '27000000-0000-0000-0000-000000000a00', '2026-01-01', '2026-01-03')
  where report_date = '2026-01-01' and currency = 'RON' and status = 'pending'), '10.0000',
  'pending expense remains a separate auditable row');
select is((select count(*)::int from public.get_report_cash_flow_daily(
  '27000000-0000-0000-0000-000000000a00', '2026-01-01', '2026-01-03')
  where income_amount = '0' and expense_amount = '0'), 0,
  'transfers and adjustments never appear as cash-flow income or expense');
select is((select income_amount from public.get_report_cash_flow_daily(
  '27000000-0000-0000-0000-000000000a00', '2026-01-01', '2026-01-03', null, null, array['EUR'])
  where report_date = '2026-01-02'), '50.0000',
  'currency filtering returns EUR without converting it to RON');

select is((select expense_amount from public.get_report_spending_by_category(
  '27000000-0000-0000-0000-000000000a00', '2026-01-01', '2026-01-03')
  where category_key = 'groceries' and currency = 'RON' and status = 'cleared'), '60.0000',
  'category spending sums exact active cleared expenses');
select is((select transaction_count from public.get_report_spending_by_category(
  '27000000-0000-0000-0000-000000000a00', '2026-01-01', '2026-01-03')
  where category_key = 'groceries' and currency = 'RON' and status = 'cleared'), 2::bigint,
  'category row exposes its source transaction count');

select is((select net_worth from public.get_report_net_worth_daily(
  '27000000-0000-0000-0000-000000000a00', '2026-01-01', '2026-01-03')
  where report_date = '2026-01-01' and currency = 'RON'), '950.0000',
  'day one RON net worth is initial balances plus exact day-one effects');
select is((select net_worth from public.get_report_net_worth_daily(
  '27000000-0000-0000-0000-000000000a00', '2026-01-01', '2026-01-03')
  where report_date = '2026-01-02' and currency = 'RON'), '885.0000',
  'same-currency transfer cancels while expense, FX source leg and adjustment remain');
select is((select net_worth from public.get_report_net_worth_daily(
  '27000000-0000-0000-0000-000000000a00', '2026-01-01', '2026-01-03')
  where report_date = '2026-01-02' and currency = 'EUR'), '260.0000',
  'EUR net worth remains separate and includes only the EUR destination leg');
select is((select account_count from public.get_report_net_worth_daily(
  '27000000-0000-0000-0000-000000000a00', '2026-01-01', '2026-01-03')
  where report_date = '2026-01-03' and currency = 'RON'), 2::bigint,
  'archived and include-in-net-worth=false accounts are excluded');
select is((select effect_count from public.get_report_net_worth_daily(
  '27000000-0000-0000-0000-000000000a00', '2026-01-01', '2026-01-03')
  where report_date = '2026-01-02' and currency = 'RON'), 8::bigint,
  'net-worth provenance counts each applied account leg');
select is((select count(*)::int from public.get_report_net_worth_daily(
  '27000000-0000-0000-0000-000000000a00', '2026-01-01', '2026-01-03')),
  6, 'three dates by two currencies produce a bounded six-row series');

select throws_ok($$select * from public.get_report_cash_flow_daily(
  '27000000-0000-0000-0000-000000000a00', '2026-01-02', '2026-01-01')$$, '22023');
select throws_ok($$select * from public.get_report_spending_by_category(
  '27000000-0000-0000-0000-000000000a00', '2025-01-01', '2026-01-02')$$, '22023');
select throws_ok($$select * from public.get_report_net_worth_daily(
  '27000000-0000-0000-0000-000000000a00', '2026-01-01', '2026-01-02', null, array['ron'])$$, '22023');

-- Viewer reads the same summaries; no write privilege is introduced.
select set_config('request.jwt.claims', '{"sub":"27000000-0000-0000-0000-0000000000a2","role":"authenticated"}', true);
select is((select count(*)::int from public.get_report_cash_flow_daily(
  '27000000-0000-0000-0000-000000000a00', '2026-01-01', '2026-01-03')), 4,
  'viewer reads the same four per-date/currency/status cash-flow rows');

-- Authenticated outsider sees no accounts or transactions through invoker RLS.
select set_config('request.jwt.claims', '{"sub":"27000000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
select is((select count(*)::int from public.get_report_cash_flow_daily(
  '27000000-0000-0000-0000-000000000a00', '2026-01-01', '2026-01-03')), 0,
  'outsider sees no cash-flow rows');
select is((select count(*)::int from public.get_report_spending_by_category(
  '27000000-0000-0000-0000-000000000a00', '2026-01-01', '2026-01-03')), 0,
  'outsider sees no spending rows');
select is((select count(*)::int from public.get_report_net_worth_daily(
  '27000000-0000-0000-0000-000000000a00', '2026-01-01', '2026-01-03')), 0,
  'outsider sees no net-worth rows');

select * from finish();
rollback;
