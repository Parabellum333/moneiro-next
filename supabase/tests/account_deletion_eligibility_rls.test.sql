-- Etapa 7C.2a — proves the two things the account-deletion-status handler's
-- own unit tests (mocked deps) cannot prove: that get_household_entitlements()
-- itself refuses a cross-household call (not just that the handler happens
-- to always pass the caller's own household id), and that
-- household_members_select's RLS shape genuinely restricts a caller to
-- their own row ONLY — even within their own household when a second
-- member row exists — which is exactly why account-deletion-status needs a
-- narrow service_role read for member_count (see the function's own module
-- doc comment). Run with: `supabase test db` (needs Docker). Rolled back at
-- the end; nothing here is committed. All fixtures are local/synthetic.

begin;
select plan(11);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000e0a01', 'del-elig-owner-a@example.test'),
  ('00000000-0000-0000-0000-0000000e0a02', 'del-elig-member-a@example.test'),
  ('00000000-0000-0000-0000-0000000e0b01', 'del-elig-owner-b@example.test');

insert into public.households (id, created_by, base_currency, name) values
  ('00000000-0000-0000-0000-0000000e0a00', '00000000-0000-0000-0000-0000000e0a01', 'RON', 'Household A'),
  ('00000000-0000-0000-0000-0000000e0b00', '00000000-0000-0000-0000-0000000e0b01', 'RON', 'Household B');

-- household_members_bootstrap_check requires an authenticated session whose
-- own auth.uid() matches the row being inserted — disabled around this
-- direct-SQL seed of multiple rows/households at once, same convention
-- household_export_rls.test.sql already uses.
alter table public.household_members disable trigger household_members_bootstrap_check;
insert into public.household_members (household_id, user_id, role) values
  ('00000000-0000-0000-0000-0000000e0a00', '00000000-0000-0000-0000-0000000e0a01', 'owner'),
  -- A second member of household A — nothing in the app can create this
  -- today (no invite flow exists), but the RLS/handler-derivation logic
  -- must already be correct for the day it does; seeded directly here.
  ('00000000-0000-0000-0000-0000000e0a00', '00000000-0000-0000-0000-0000000e0a02', 'member'),
  ('00000000-0000-0000-0000-0000000e0b00', '00000000-0000-0000-0000-0000000e0b01', 'owner');
alter table public.household_members enable trigger household_members_bootstrap_check;

insert into public.profiles (id, base_currency, country_code, fiscal_residence_country_code, locale, timezone, onboarding_completed) values
  ('00000000-0000-0000-0000-0000000e0a01', 'RON', 'RO', 'RO', 'ro', 'Europe/Bucharest', true),
  ('00000000-0000-0000-0000-0000000e0a02', 'RON', 'RO', 'RO', 'ro', 'Europe/Bucharest', true),
  ('00000000-0000-0000-0000-0000000e0b01', 'RON', 'RO', 'RO', 'ro', 'Europe/Bucharest', true);

-- Household A: an active Pro subscription (so get_household_entitlements(A)
-- returns a distinctly non-default plan, proving a real row was read, not
-- just "no subscription" for both households).
insert into public.billing_customers (household_id, ls_customer_id) values
  ('00000000-0000-0000-0000-0000000e0a00', 'ls-cust-del-elig-a');
insert into public.subscriptions
  (household_id, ls_customer_id, ls_subscription_id, variant_id, status, provider_updated_at)
values
  ('00000000-0000-0000-0000-0000000e0a00', 'ls-cust-del-elig-a', 'ls-sub-del-elig-a', 'variant-1', 'active', now());
-- Household B: no subscription row at all (plan defaults to 'free').

-- =========================================================================
-- As household A's owner
-- =========================================================================
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000e0a01","role":"authenticated"}', true);

select is(
  (select plan from public.get_household_entitlements('00000000-0000-0000-0000-0000000e0a00')),
  'pro', 'household A owner reads their own household''s real entitlements (pro, from the seeded active subscription)');

select throws_ok($$
  select public.get_household_entitlements('00000000-0000-0000-0000-0000000e0b00')
$$, 'P0001', null, 'household A owner cannot read household B''s entitlements — get_household_entitlements itself rejects a mismatched household id, not just the handler''s own derivation');

select is((select count(*) from public.household_members where user_id = auth.uid())::int,
  1, 'household A owner''s unfiltered-by-household select sees exactly their own membership row');

select is((select count(*) from public.household_members where household_id = '00000000-0000-0000-0000-0000000e0b00')::int,
  0, 'household A owner gets zero rows filtering by household B''s id (RLS, not the WHERE clause, is what blocks this)');

select is((select count(*) from public.household_members)::int,
  1, 'household A owner''s COMPLETELY unfiltered select on household_members still returns only 1 row — never the second, real member of their OWN household; this is exactly why account-deletion-status needs a service_role read for member_count, not a userClient one');

-- =========================================================================
-- As household A's SECOND member (role='member', not owner)
-- =========================================================================
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000e0a02","role":"authenticated"}', true);

select is(
  (select role from public.household_members where user_id = auth.uid()),
  'member', 'the second household-A user''s own row correctly shows role=''member'', not owner — the data an account-deletion-status caller''s not_owner branch depends on');

select is(
  (select plan from public.get_household_entitlements('00000000-0000-0000-0000-0000000e0a00')),
  'pro', 'a non-owner MEMBER of household A can still call get_household_entitlements for their own household (the RPC''s own check is membership, not ownership)');

select is((select count(*) from public.household_members)::int,
  1, 'the second member''s own unfiltered select on household_members likewise returns only their own row, never the owner''s');

-- =========================================================================
-- As household B's owner (symmetric checks)
-- =========================================================================
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000e0b01","role":"authenticated"}', true);

select is(
  (select plan from public.get_household_entitlements('00000000-0000-0000-0000-0000000e0b00')),
  'free', 'household B owner reads their own household''s real entitlements (free — no subscription row seeded)');

select throws_ok($$
  select public.get_household_entitlements('00000000-0000-0000-0000-0000000e0a00')
$$, 'P0001', null, 'household B owner cannot read household A''s entitlements either — symmetric rejection');

select is((select count(*) from public.household_members)::int,
  1, 'household B owner''s unfiltered select on household_members returns only their own row');

select * from finish();
rollback;
