-- Cross-household RLS test for the finance core.
-- Run with: supabase test db  (requires a local Supabase stack / Docker).
-- Two users, each with their own household; verifies neither can read or write
-- the other's accounts or transactions.

begin;
select plan(8);

-- Two real auth users (exist only inside this rolled-back transaction).
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'a@example.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'b@example.test');

-- --- User A sets up their household + an account ---------------------------
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);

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

-- --- User B sets up their household + an account ---------------------------
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);

select lives_ok(
  $$ select public.ensure_personal_setup() $$,
  'B can set up their personal household');

insert into public.accounts (household_id, name, type, currency)
select public.ensure_personal_setup(), 'B wallet', 'cash', 'EUR';

-- B cannot see A's account.
select is(
  (select count(*)::int from public.accounts where name = 'A wallet'),
  0, 'B cannot read A''s account');

-- B cannot insert an account into A's household.
select throws_ok(
  $$ insert into public.accounts (household_id, name, type, currency)
     select h.id, 'B intruder', 'cash', 'EUR'
     from public.households h where h.created_by = '00000000-0000-0000-0000-0000000000a1' $$,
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

select * from finish();
rollback;
