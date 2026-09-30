-- Gate 24: reversible lifecycle symmetry for Planning and import profiles.
-- All fixtures and assertions are rolled back.
begin;
select no_plan();

insert into auth.users (id, email) values
  ('24000000-0000-0000-0000-0000000000a1', 'gate24-owner@example.test'),
  ('24000000-0000-0000-0000-0000000000a2', 'gate24-viewer@example.test'),
  ('24000000-0000-0000-0000-0000000000b1', 'gate24-outsider@example.test');

alter table public.household_members disable trigger household_members_bootstrap_check;
insert into public.households (id, created_by, base_currency) values
  ('24000000-0000-0000-0000-000000000a00', '24000000-0000-0000-0000-0000000000a1', 'RON'),
  ('24000000-0000-0000-0000-000000000b00', '24000000-0000-0000-0000-0000000000b1', 'RON');
insert into public.household_members (household_id, user_id, role) values
  ('24000000-0000-0000-0000-000000000a00', '24000000-0000-0000-0000-0000000000a1', 'owner'),
  ('24000000-0000-0000-0000-000000000a00', '24000000-0000-0000-0000-0000000000a2', 'viewer'),
  ('24000000-0000-0000-0000-000000000b00', '24000000-0000-0000-0000-0000000000b1', 'owner');
alter table public.household_members enable trigger household_members_bootstrap_check;

insert into public.accounts
  (id, household_id, name, type, currency, initial_balance, is_liability, available_for_spending)
values
  ('24000000-0000-0000-0000-00000000a101', '24000000-0000-0000-0000-000000000a00', 'Cash', 'checking', 'RON', 1000, false, true),
  ('24000000-0000-0000-0000-00000000a102', '24000000-0000-0000-0000-000000000a00', 'Savings', 'savings', 'RON', 1000, false, false),
  ('24000000-0000-0000-0000-00000000b101', '24000000-0000-0000-0000-000000000b00', 'Other', 'checking', 'RON', 1000, false, true);

insert into public.savings_goals
  (id, household_id, title, goal_type, currency, target_amount, funding_mode, linked_account_id, status)
values
  ('24000000-0000-0000-0000-00000000a201', '24000000-0000-0000-0000-000000000a00', 'Linked goal', 'other', 'RON', 2000, 'dedicated_account', '24000000-0000-0000-0000-00000000a102', 'paused'),
  ('24000000-0000-0000-0000-00000000a202', '24000000-0000-0000-0000-000000000a00', 'Reserve goal', 'other', 'RON', 2000, 'virtual_reserve', null, 'active');

insert into public.recurring_rules
  (id, household_id, kind, account_id, amount, currency, frequency, start_date, next_due_date, status)
values
  ('24000000-0000-0000-0000-00000000a301', '24000000-0000-0000-0000-000000000a00', 'expense', '24000000-0000-0000-0000-00000000a101', 25, 'RON', 'monthly', '2026-01-01', '2026-09-01', 'suspended');

insert into public.budget_periods (id, household_id, month, currency) values
  ('24000000-0000-0000-0000-00000000a401', '24000000-0000-0000-0000-000000000a00', '2026-09-01', 'RON');

insert into public.statement_import_profiles
  (id, household_id, created_by, name, account_id, delimiter, date_format, decimal_separator, sign_convention, column_mapping)
values
  ('24000000-0000-0000-0000-00000000a501', '24000000-0000-0000-0000-000000000a00', '24000000-0000-0000-0000-0000000000a1', 'Main CSV', '24000000-0000-0000-0000-00000000a101', ',', 'YYYY-MM-DD', '.', 'signed', '{"amount":"Amount"}');

select set_config('app.savings_ctx', 'on', true);
insert into public.goal_reserve_events
  (id, household_id, goal_id, account_id, event_type, amount, currency, occurred_at, client_request_id, is_archived)
values
  ('24000000-0000-0000-0000-00000000a601', '24000000-0000-0000-0000-000000000a00', '24000000-0000-0000-0000-00000000a202', '24000000-0000-0000-0000-00000000a101', 'reserve', 50, 'RON', '2026-08-01', '24000000-0000-0000-0000-00000000a611', false),
  ('24000000-0000-0000-0000-00000000a602', '24000000-0000-0000-0000-000000000a00', '24000000-0000-0000-0000-00000000a202', '24000000-0000-0000-0000-00000000a101', 'release', 40, 'RON', '2026-08-02', '24000000-0000-0000-0000-00000000a612', false),
  ('24000000-0000-0000-0000-00000000a603', '24000000-0000-0000-0000-000000000a00', '24000000-0000-0000-0000-00000000a202', '24000000-0000-0000-0000-00000000a101', 'reserve', 1500, 'RON', '2026-08-03', '24000000-0000-0000-0000-00000000a613', true);

insert into public.transactions
  (id, household_id, type, status, source, account_id, amount, currency, base_amount, base_currency, occurred_at)
values
  ('24000000-0000-0000-0000-00000000a701', '24000000-0000-0000-0000-000000000a00', 'income', 'cleared', 'manual', '24000000-0000-0000-0000-00000000a102', 10, 'RON', 10, 'RON', '2026-08-04'),
  ('24000000-0000-0000-0000-00000000a702', '24000000-0000-0000-0000-000000000a00', 'expense', 'cleared', 'manual', '24000000-0000-0000-0000-00000000a102', 1, 'RON', 1, 'RON', '2026-08-04'),
  ('24000000-0000-0000-0000-00000000a703', '24000000-0000-0000-0000-000000000a00', 'expense', 'cleared', 'manual', '24000000-0000-0000-0000-00000000a102', 1, 'RON', 1, 'RON', '2026-08-04');
insert into public.savings_interest_events
  (id, household_id, savings_account_id, event_date, currency, gross_amount, withholding_amount, fee_amount, net_amount,
   income_transaction_id, withholding_transaction_id, fee_transaction_id, client_request_id)
values
  ('24000000-0000-0000-0000-00000000a710', '24000000-0000-0000-0000-000000000a00', '24000000-0000-0000-0000-00000000a102', '2026-08-04', 'RON', 10, 1, 1, 8,
   '24000000-0000-0000-0000-00000000a701', '24000000-0000-0000-0000-00000000a702', '24000000-0000-0000-0000-00000000a703', '24000000-0000-0000-0000-00000000a711');
select set_config('app.savings_ctx', '', true);

-- Exact public surface, invoker mode and least-privilege grants.
select has_function('public', function_name, array['uuid'])
from unnest(array[
  'archive_savings_goal', 'restore_savings_goal',
  'archive_recurring_rule', 'restore_recurring_rule',
  'archive_budget_period', 'restore_budget_period',
  'archive_goal_reserve_event', 'restore_goal_reserve_event',
  'archive_savings_interest', 'restore_savings_interest',
  'archive_statement_import_profile', 'restore_statement_import_profile'
]) function_name;

select is(p.prosecdef, false, p.proname || ' is SECURITY INVOKER')
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname = any(array[
  'archive_savings_goal', 'restore_savings_goal',
  'archive_recurring_rule', 'restore_recurring_rule',
  'archive_budget_period', 'restore_budget_period',
  'archive_goal_reserve_event', 'restore_goal_reserve_event',
  'archive_savings_interest', 'restore_savings_interest',
  'archive_statement_import_profile', 'restore_statement_import_profile'
]);

select ok(has_function_privilege('authenticated', format('public.%I(uuid)', function_name), 'EXECUTE'), function_name || ' is executable by authenticated')
from unnest(array[
  'archive_savings_goal', 'restore_savings_goal',
  'archive_recurring_rule', 'restore_recurring_rule',
  'archive_budget_period', 'restore_budget_period',
  'archive_goal_reserve_event', 'restore_goal_reserve_event',
  'archive_savings_interest', 'restore_savings_interest',
  'archive_statement_import_profile', 'restore_statement_import_profile'
]) function_name;

select ok(not has_function_privilege('anon', format('public.%I(uuid)', function_name), 'EXECUTE'), function_name || ' is denied to anon')
from unnest(array[
  'archive_savings_goal', 'restore_savings_goal',
  'archive_recurring_rule', 'restore_recurring_rule',
  'archive_budget_period', 'restore_budget_period',
  'archive_goal_reserve_event', 'restore_goal_reserve_event',
  'archive_savings_interest', 'restore_savings_interest',
  'archive_statement_import_profile', 'restore_statement_import_profile'
]) function_name;

select has_column('public', 'savings_goals', 'archived_from_status', 'goals retain exact archive provenance');
select has_column('public', 'recurring_rules', 'archived_from_status', 'rules retain exact archive provenance');
select hasnt_function('public', 'change_goal_reserve_event_archive_state', array['uuid', 'boolean']);
select hasnt_function('public', 'change_savings_interest_archive_state', array['uuid', 'boolean']);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"24000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);

-- Multi-state rows preserve the exact status; direct crossings and archived edits fail.
select throws_ok($$update public.savings_goals set status = 'archived' where id = '24000000-0000-0000-0000-00000000a201'$$, 'P0001');
select lives_ok($$select public.archive_savings_goal('24000000-0000-0000-0000-00000000a201')$$);
select is((select status from public.savings_goals where id = '24000000-0000-0000-0000-00000000a201'), 'archived');
select is((select archived_from_status from public.savings_goals where id = '24000000-0000-0000-0000-00000000a201'), 'paused');
select throws_ok($$update public.savings_goals set title = 'forbidden' where id = '24000000-0000-0000-0000-00000000a201'$$, 'P0001');
select lives_ok($$select public.restore_savings_goal('24000000-0000-0000-0000-00000000a201')$$);
select is((select status from public.savings_goals where id = '24000000-0000-0000-0000-00000000a201'), 'paused');
select ok((select archived_from_status is null from public.savings_goals where id = '24000000-0000-0000-0000-00000000a201'));

select lives_ok($$select public.archive_recurring_rule('24000000-0000-0000-0000-00000000a301')$$);
select is((select archived_from_status from public.recurring_rules where id = '24000000-0000-0000-0000-00000000a301'), 'suspended');
select throws_ok($$update public.recurring_rules set amount = 30 where id = '24000000-0000-0000-0000-00000000a301'$$, 'P0001');
select lives_ok($$select public.restore_recurring_rule('24000000-0000-0000-0000-00000000a301')$$);
select is((select status from public.recurring_rules where id = '24000000-0000-0000-0000-00000000a301'), 'suspended');

-- Viewer and outsider cannot mutate an owner row.
select set_config('request.jwt.claims', '{"sub":"24000000-0000-0000-0000-0000000000a2","role":"authenticated"}', true);
select throws_ok($$select public.archive_savings_goal('24000000-0000-0000-0000-00000000a201')$$, 'P0001');
select set_config('request.jwt.claims', '{"sub":"24000000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
select throws_ok($$select public.archive_savings_goal('24000000-0000-0000-0000-00000000a201')$$, 'P0001');
select set_config('request.jwt.claims', '{"sub":"24000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);

-- Dependencies and identity conflicts are explicit and non-destructive.
select lives_ok($$select public.archive_savings_goal('24000000-0000-0000-0000-00000000a201')$$);
select lives_ok($$select public.archive_account('24000000-0000-0000-0000-00000000a102')$$);
select throws_ok($$select public.restore_savings_goal('24000000-0000-0000-0000-00000000a201')$$, 'P0001');
select lives_ok($$select public.restore_account('24000000-0000-0000-0000-00000000a102')$$);
select lives_ok($$select public.restore_savings_goal('24000000-0000-0000-0000-00000000a201')$$);

select lives_ok($$select public.archive_budget_period('24000000-0000-0000-0000-00000000a401')$$);
select is((select status from public.budget_periods where id = '24000000-0000-0000-0000-00000000a401'), 'archived');
insert into public.budget_periods (id, household_id, month, currency) values
  ('24000000-0000-0000-0000-00000000a402', '24000000-0000-0000-0000-000000000a00', '2026-09-01', 'RON');
select throws_ok($$select public.restore_budget_period('24000000-0000-0000-0000-00000000a401')$$, 'P0001');
select throws_ok($$update public.budget_periods set currency = 'EUR' where id = '24000000-0000-0000-0000-00000000a401'$$, 'P0001');

select lives_ok($$select public.archive_statement_import_profile('24000000-0000-0000-0000-00000000a501')$$);
select ok((select is_archived from public.statement_import_profiles where id = '24000000-0000-0000-0000-00000000a501'));
select throws_ok($$update public.statement_import_profiles set name = 'forbidden' where id = '24000000-0000-0000-0000-00000000a501'$$, 'P0001');
insert into public.statement_import_profiles
  (id, household_id, created_by, name, account_id, delimiter, date_format, decimal_separator, sign_convention, column_mapping)
values
  ('24000000-0000-0000-0000-00000000a502', '24000000-0000-0000-0000-000000000a00', '24000000-0000-0000-0000-0000000000a1', 'main csv', '24000000-0000-0000-0000-00000000a101', ',', 'YYYY-MM-DD', '.', 'signed', '{"amount":"Amount"}');
select throws_ok($$select public.restore_statement_import_profile('24000000-0000-0000-0000-00000000a501')$$, 'P0001');

-- Reserve archive/restore is symmetric and re-checks financial invariants.
select throws_ok($$update public.goal_reserve_events set is_archived = true where id = '24000000-0000-0000-0000-00000000a601'$$, 'P0001');
select throws_ok($$select public.archive_goal_reserve_event('24000000-0000-0000-0000-00000000a601')$$, 'P0001');
select lives_ok($$select public.archive_goal_reserve_event('24000000-0000-0000-0000-00000000a602')$$);
select ok((select is_archived from public.goal_reserve_events where id = '24000000-0000-0000-0000-00000000a602'));
select lives_ok($$select public.restore_goal_reserve_event('24000000-0000-0000-0000-00000000a602')$$);
select ok((select not is_archived from public.goal_reserve_events where id = '24000000-0000-0000-0000-00000000a602'));
select throws_ok($$select public.restore_goal_reserve_event('24000000-0000-0000-0000-00000000a603')$$, 'P0001');

-- Interest owns all legs in both directions and rejects a split lifecycle.
select lives_ok($$select public.archive_savings_interest('24000000-0000-0000-0000-00000000a710')$$);
select is((select count(*)::int from public.transactions where id in ('24000000-0000-0000-0000-00000000a701','24000000-0000-0000-0000-00000000a702','24000000-0000-0000-0000-00000000a703') and is_archived), 3);
select lives_ok($$select public.restore_savings_interest('24000000-0000-0000-0000-00000000a710')$$);
select is((select count(*)::int from public.transactions where id in ('24000000-0000-0000-0000-00000000a701','24000000-0000-0000-0000-00000000a702','24000000-0000-0000-0000-00000000a703') and not is_archived), 3);
select lives_ok($$select public.archive_savings_interest('24000000-0000-0000-0000-00000000a710')$$);
select set_config('app.savings_ctx', 'on', true);
update public.transactions set is_archived = false where id = '24000000-0000-0000-0000-00000000a703';
select set_config('app.savings_ctx', '', true);
select throws_ok($$select public.restore_savings_interest('24000000-0000-0000-0000-00000000a710')$$, 'P0001');

-- Archived event rows remain reachable through the bounded history contracts.
select is((select count(*)::int from public.list_goal_reserve_events_page('24000000-0000-0000-0000-000000000a00', '24000000-0000-0000-0000-00000000a202', 100) where is_archived), 1);
select is((select count(*)::int from public.list_savings_interest_events_page('24000000-0000-0000-0000-000000000a00', '24000000-0000-0000-0000-00000000a102', 100) where is_archived), 1);

select * from finish();
rollback;
