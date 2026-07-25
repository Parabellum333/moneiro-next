-- Cross-household RLS test for the finance core.
-- Run with: supabase test db  (requires a local Supabase stack / Docker).
-- Two users, each with their own household; verifies neither can read or write
-- the other's accounts or transactions.

begin;
select plan(14);

-- Two real auth users (exist only inside this rolled-back transaction).
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'a@example.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'b@example.test');

-- Complete profiles for both users — ensure_personal_setup() refuses to create
-- a household until country/fiscal/locale/base currency/timezone are all set.
insert into public.profiles
  (id, country_code, fiscal_residence_country_code, locale, base_currency, timezone, onboarding_completed)
values
  ('00000000-0000-0000-0000-0000000000a1', 'RO', 'RO', 'ro-RO', 'RON', 'Europe/Chisinau', true),
  ('00000000-0000-0000-0000-0000000000b1', 'RO', 'RO', 'ro-RO', 'EUR', 'Europe/Chisinau', true);

-- --- User A sets up their household + an account ---------------------------
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);

-- Captures each user's own ids while they're the acting user, so a later
-- cross-user attack attempt can reference the REAL id directly instead of
-- through a live SELECT that RLS would silently empty (a select filtered to
-- zero rows makes an INSERT ... SELECT a silent no-op — nothing to throw). A
-- temp table carries no RLS of its own and stays readable across the
-- request.jwt.claims switches below, within this same rolled-back transaction.
-- Created AFTER the role switch so `authenticated` owns it (and can insert
-- into it) throughout, regardless of which identity's jwt claims are active.
create temp table _ids (key text primary key, id uuid not null);

select lives_ok(
  $$ select public.ensure_personal_setup() $$,
  'A can set up their personal household');

insert into public.accounts (household_id, name, type, currency)
select public.ensure_personal_setup(), 'A wallet', 'cash', 'RON';

select is(
  (select count(*)::int from public.accounts),
  1, 'A sees exactly their own account');

-- Default categories were seeded for A.
select ok(
  (select count(*) from public.categories) >= 16,
  'A has default categories');

insert into _ids values
  ('a_household', (select id from public.households where created_by = '00000000-0000-0000-0000-0000000000a1'));

-- --- User B sets up their household + an account ---------------------------
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);

select lives_ok(
  $$ select public.ensure_personal_setup() $$,
  'B can set up their personal household');

insert into public.accounts (household_id, name, type, currency)
select public.ensure_personal_setup(), 'B wallet', 'cash', 'EUR';

insert into _ids values
  ('b_account', (select id from public.accounts where name = 'B wallet'));

-- B cannot see A's account.
select is(
  (select count(*)::int from public.accounts where name = 'A wallet'),
  0, 'B cannot read A''s account');

-- B cannot insert an account into A's household.
select throws_ok(
  format($f$ insert into public.accounts (household_id, name, type, currency)
     values (%L, 'B intruder', 'cash', 'EUR') $f$,
    (select id from _ids where key = 'a_household')),
  '42501', null,
  'B cannot insert into A''s household');

-- B cannot update A's account (0 rows visible → 0 affected).
with updated as (
  update public.accounts set name = 'hacked' where name = 'A wallet' returning 1
)
select is((select count(*)::int from updated), 0, 'B cannot update A''s account');

-- --- Back to A: still only sees their own -----------------------------------
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
select is(
  (select count(*)::int from public.accounts),
  1, 'A still sees only their own account');

-- --- Structural integrity: composite FKs reject cross-household references ---
-- A knows B's account id and tries to reference it (a known-UUID attack).
select throws_ok(
  format($f$
    insert into public.accounts (household_id, name, type, currency)
    select public.ensure_personal_setup(), 'X', 'cash', 'RON';
    insert into public.transactions (household_id, type, account_id, to_account_id,
      to_amount, to_currency, amount, currency, occurred_at)
    select (select id from public.households where created_by = '00000000-0000-0000-0000-0000000000a1'),
           'transfer', a.id, %L, 10, 'EUR', 10, a.currency, '2026-01-01'
    from public.accounts a
    where a.household_id = (select id from public.households
                            where created_by = '00000000-0000-0000-0000-0000000000a1')
    limit 1
  $f$, (select id from _ids where key = 'b_account')),
  '23503', null,
  'A cannot transfer to B''s account (composite FK blocks cross-household)');

-- Currency mismatch is rejected by the (account_id, currency) composite FK.
select throws_ok(
  $$ insert into public.transactions (household_id, type, account_id, amount, currency, occurred_at)
     select a.household_id, 'expense', a.id, 5, 'JPY', '2026-01-01'
     from public.accounts a
     where a.name = 'A wallet' $$,
  '23503', null,
  'A cannot record a transaction in a currency other than the account currency');

-- household_id is immutable on transactions.
insert into public.transactions (household_id, type, account_id, amount, currency, occurred_at)
select a.household_id, 'income', a.id, 5, a.currency, '2026-01-01'
from public.accounts a where a.name = 'A wallet';
select throws_ok(
  $$ update public.transactions set household_id = gen_random_uuid()
     where type = 'income' $$,
  'P0001', null,
  'household_id cannot be moved via UPDATE');

-- --- Base currency invariants ----------------------------------------------
-- A household cannot exist without a base currency (NOT NULL).
select throws_ok(
  $$ insert into public.households (created_by, base_currency)
     values ('00000000-0000-0000-0000-0000000000a1', null) $$,
  '23502', null,
  'household base_currency is NOT NULL');

-- Base currency cannot change once transactions exist (A already has one).
select throws_ok(
  $$ update public.households set base_currency = 'JPY'
     where created_by = '00000000-0000-0000-0000-0000000000a1' $$,
  'P0001', null,
  'base_currency cannot change once transactions exist');

-- A user whose profile is incomplete cannot set up a household. `authenticated`
-- has no INSERT grant on auth.users (and, with A's jwt claims still active,
-- profiles_insert_own would refuse a row for a different id), so seed both
-- with the privileged role, then switch back for the actual assertion.
reset role;
insert into auth.users (id, email)
values ('00000000-0000-0000-0000-0000000000c1', 'c@example.test');
insert into public.profiles (id, onboarding_completed)
values ('00000000-0000-0000-0000-0000000000c1', false);
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select throws_ok(
  $$ select public.ensure_personal_setup() $$,
  'P0001', null,
  'ensure_personal_setup refuses an incomplete profile');

select * from finish();
rollback;
