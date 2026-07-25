-- RLS + integrity for the planning tables (recurring, budgets, debts).
-- Run with: supabase test db  (requires a local Supabase stack / Docker).
-- Two users, two households, plus a viewer; verifies read isolation, that
-- viewers cannot write, and that cross-household references are blocked.

begin;
select plan(11);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'a@example.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'b@example.test'),
  ('00000000-0000-0000-0000-0000000000c1', 'c@example.test');

-- Households with a base currency, owners, and a viewer on A's household.
insert into public.households (id, created_by, base_currency) values
  ('00000000-0000-0000-0000-00000000ea01', '00000000-0000-0000-0000-0000000000a1', 'RON'),
  ('00000000-0000-0000-0000-00000000eb01', '00000000-0000-0000-0000-0000000000b1', 'EUR');
-- Bulk fixture seeding for three distinct identities (including a viewer) in
-- one statement, so the owner-only self-bootstrap trigger cannot be satisfied
-- per-row; bypass it just for this fixture insert (matches debt_contracts.test.sql).
alter table public.household_members disable trigger household_members_bootstrap_check;
insert into public.household_members (household_id, user_id, role) values
  ('00000000-0000-0000-0000-00000000ea01', '00000000-0000-0000-0000-0000000000a1', 'owner'),
  ('00000000-0000-0000-0000-00000000eb01', '00000000-0000-0000-0000-0000000000b1', 'owner'),
  ('00000000-0000-0000-0000-00000000ea01', '00000000-0000-0000-0000-0000000000c1', 'viewer');
alter table public.household_members enable trigger household_members_bootstrap_check;

insert into public.accounts (id, household_id, name, type, currency) values
  ('00000000-0000-0000-0000-0000000ac0a1', '00000000-0000-0000-0000-00000000ea01', 'A', 'cash', 'RON'),
  ('00000000-0000-0000-0000-0000000ac0a2', '00000000-0000-0000-0000-00000000ea01', 'A2', 'savings', 'RON'),
  ('00000000-0000-0000-0000-0000000ac0b1', '00000000-0000-0000-0000-00000000eb01', 'B', 'cash', 'EUR');
insert into public.categories (id, household_id, key, kind, is_default) values
  ('00000000-0000-0000-0000-0000000ca0a1', '00000000-0000-0000-0000-00000000ea01', 'groceries', 'expense', true);

-- --- A (owner) creates a recurring rule ------------------------------------
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
select lives_ok($$
  insert into public.recurring_rules (id, household_id, kind, account_id, category_id,
    amount, currency, frequency, start_date, next_due_date)
  values ('00000000-0000-0000-0000-0000000ec0a1', '00000000-0000-0000-0000-00000000ea01',
    'expense', '00000000-0000-0000-0000-0000000ac0a1', '00000000-0000-0000-0000-0000000ca0a1',
    100, 'RON', 'monthly', '2026-01-15', '2026-01-15')
$$, 'A can create a recurring rule');

-- A cannot reference B's account (cross-household composite FK).
select throws_ok($$
  insert into public.recurring_rules (household_id, kind, account_id, amount, currency,
    frequency, start_date, next_due_date)
  values ('00000000-0000-0000-0000-00000000ea01', 'expense',
    '00000000-0000-0000-0000-0000000ac0b1', 50, 'EUR', 'monthly', '2026-01-15', '2026-01-15')
$$, '23503', null, 'A cannot reference B''s account in a rule');

-- --- Viewer C can read A's rule but cannot write ---------------------------
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select is((select count(*)::int from public.recurring_rules), 1,
  'viewer can read the household rule');
select throws_ok($$
  insert into public.recurring_rules (household_id, kind, account_id, amount, currency,
    frequency, start_date, next_due_date)
  values ('00000000-0000-0000-0000-00000000ea01', 'expense',
    '00000000-0000-0000-0000-0000000ac0a1', 10, 'RON', 'monthly', '2026-02-15', '2026-02-15')
$$, '42501', null, 'viewer cannot write a rule');

-- --- B sees nothing of A's data --------------------------------------------
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
select is((select count(*)::int from public.recurring_rules), 0,
  'B cannot read A''s rules');
select throws_ok($$
  insert into public.recurring_rules (household_id, kind, account_id, amount, currency,
    frequency, start_date, next_due_date)
  values ('00000000-0000-0000-0000-00000000ea01', 'expense',
    '00000000-0000-0000-0000-0000000ac0a1', 10, 'RON', 'monthly', '2026-02-15', '2026-02-15')
$$, '42501', null, 'B cannot insert into A''s household');

-- --- Budget isolation -------------------------------------------------------
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
insert into public.budget_periods (household_id, month, currency)
values ('00000000-0000-0000-0000-00000000ea01', '2026-01-01', 'RON');
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
select is((select count(*)::int from public.budget_periods), 0,
  'B cannot read A''s budget periods');

-- Budget currency must equal the household base (EUR household, RON budget).
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
select throws_ok($$
  insert into public.budget_periods (household_id, month, currency)
  values ('00000000-0000-0000-0000-00000000eb01', '2026-01-01', 'RON')
$$, '23503', null, 'budget currency must match the household base currency');

-- --- Category correctness (composite FKs) -----------------------------------
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
insert into public.categories (id, household_id, key, kind, is_default) values
  ('00000000-0000-0000-0000-0000000cb0a1', '00000000-0000-0000-0000-00000000ea01', 'salary', 'income', true);
insert into public.budget_periods (id, household_id, month, currency)
values ('00000000-0000-0000-0000-0000000bd0a1', '00000000-0000-0000-0000-00000000ea01', '2026-02-01', 'RON');

-- A budget allocation cannot use an income category.
select throws_ok($$
  insert into public.budget_allocations (household_id, period_id, category_id, amount)
  values ('00000000-0000-0000-0000-00000000ea01', '00000000-0000-0000-0000-0000000bd0a1',
    '00000000-0000-0000-0000-0000000cb0a1', 100)
$$, '23503', null, 'budget allocation rejects an income category');

-- An expense recurring rule cannot use an income category.
select throws_ok($$
  insert into public.recurring_rules (household_id, kind, account_id, category_id,
    amount, currency, frequency, start_date, next_due_date)
  values ('00000000-0000-0000-0000-00000000ea01', 'expense',
    '00000000-0000-0000-0000-0000000ac0a1', '00000000-0000-0000-0000-0000000cb0a1',
    10, 'RON', 'monthly', '2026-03-15', '2026-03-15')
$$, '23503', null, 'expense rule rejects an income category');

-- A transfer rule cannot carry a category.
select throws_ok($$
  insert into public.recurring_rules (household_id, kind, account_id, to_account_id,
    to_amount, to_currency, category_id, amount, currency, frequency, start_date, next_due_date)
  values ('00000000-0000-0000-0000-00000000ea01', 'transfer',
    '00000000-0000-0000-0000-0000000ac0a1', '00000000-0000-0000-0000-0000000ac0a2',
    5, 'RON', '00000000-0000-0000-0000-0000000ca0a1', 5, 'RON', 'monthly',
    '2026-03-15', '2026-03-15')
$$, '23514', null, 'transfer rule rejects a category');

select * from finish();
rollback;
