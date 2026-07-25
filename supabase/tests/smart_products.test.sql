-- Behavioural tests for Etapa 3C.1 smart products (atomic create, rollback,
-- type gating, tenant isolation). Run with: supabase test db (needs Docker).
-- Everything happens inside a rolled-back transaction.

begin;
select plan(13);

-- Two real auth users (exist only inside this rolled-back transaction).
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'a3c1@example.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'b3c1@example.test');

-- A complete profile for user A — ensure_personal_setup() refuses to create a
-- household until country/fiscal/locale/base currency/timezone are all set.
-- User B sets up its household directly below and never calls it.
insert into public.profiles
  (id, country_code, fiscal_residence_country_code, locale, base_currency, timezone, onboarding_completed)
values
  ('00000000-0000-0000-0000-0000000000a1', 'RO', 'RO', 'ro-RO', 'RON', 'Europe/Chisinau', true);

set local role authenticated;

-- --- User B sets up a household with a known id (for the isolation test) -----
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
insert into public.households (id, created_by, base_currency)
  values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '00000000-0000-0000-0000-0000000000b1', 'RON');
insert into public.household_members (household_id, user_id, role)
  values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '00000000-0000-0000-0000-0000000000b1', 'owner');

-- --- User A sets up their household ------------------------------------------
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
select lives_ok(
  $$ select public.ensure_personal_setup() $$,
  'A can set up their personal household');

-- 1. Atomic create: card account + debt_details.
select lives_ok(
  $$ select public.create_account_with_debt(
       p_household_id => (select public.ensure_personal_setup()),
       p_name => 'My Card', p_type => 'card', p_currency => 'RON',
       p_current_balance => '1500', p_apr => '24', p_credit_limit => '5000') $$,
  'A creates a card account and its details atomically');

-- 2. The owed magnitude is stored with the correct negative sign.
select is(
  (select initial_balance from public.accounts where name = 'My Card')::numeric,
  (-1500)::numeric,
  'owed is stored as a negative balance');

-- 3. The debt_details row exists 1:1.
select is(
  (select count(*) from public.debt_details d
     join public.accounts a on a.id = d.account_id where a.name = 'My Card')::int,
  1, 'debt_details created 1:1 with the card');

-- 4. Atomic create: savings account + savings_details.
select lives_ok(
  $$ select public.create_account_with_savings(
       p_household_id => (select public.ensure_personal_setup()),
       p_name => 'Emergency', p_currency => 'RON', p_current_balance => '2000',
       p_apy => '4.5') $$,
  'A creates a savings account and its details atomically');

-- 5. The savings_details row exists 1:1 and the balance is positive.
select is(
  (select count(*) from public.savings_details s
     join public.accounts a on a.id = s.account_id
     where a.name = 'Emergency' and a.initial_balance = 2000)::int,
  1, 'savings_details created 1:1 with a positive balance');

-- 6. A failing detail rolls back the whole create (no orphan account).
select throws_ok(
  $$ select public.create_account_with_debt(
       p_household_id => (select public.ensure_personal_setup()),
       p_name => 'BadCard', p_type => 'card', p_currency => 'RON',
       p_current_balance => '100', p_apr => '2000') $$,
  NULL, 'an out-of-range APR rejects the entire create');
select is(
  (select count(*) from public.accounts where name = 'BadCard')::int,
  0, 'no orphan account remains after the failed create');

-- 7. Card-only terms on a loan are rejected.
select throws_ok(
  $$ select public.create_account_with_debt(
       p_household_id => (select public.ensure_personal_setup()),
       p_name => 'Loan', p_type => 'loan', p_currency => 'RON',
       p_current_balance => '5000', p_credit_limit => '9000') $$,
  NULL, 'card terms on a loan are rejected');

-- 8. A cannot create an account in B''s household.
select throws_ok(
  $$ select public.create_account_with_debt(
       p_household_id => 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
       p_name => 'Sneaky', p_type => 'card', p_currency => 'RON',
       p_current_balance => '1') $$,
  NULL, 'A cannot create in another household');

-- 9. savings_details cannot attach to a card account.
select throws_ok(
  $$ insert into public.savings_details (household_id, account_id, savings_kind)
     select a.household_id, a.id, 'flexible'
     from public.accounts a where a.name = 'My Card' $$,
  NULL, 'savings_details on a card account is rejected');

-- 10. debt_details cannot attach to a savings asset account.
select throws_ok(
  $$ insert into public.debt_details (household_id, account_id, apr)
     select a.household_id, a.id, 5
     from public.accounts a where a.name = 'Emergency' $$,
  NULL, 'debt_details on an asset account is rejected');

-- 11. overdraft_limit is rejected on a non-checking account.
select throws_ok(
  $$ insert into public.accounts (household_id, name, type, currency, overdraft_limit)
     select (select public.ensure_personal_setup()), 'Cash', 'cash', 'RON', 500 $$,
  NULL, 'overdraft on a non-checking account is rejected');

select * from finish();
rollback;
