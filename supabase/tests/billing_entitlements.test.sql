-- Etapa 6A.2 — schema, RLS and status-mapping tests for the local billing
-- foundation (billing_customers, subscriptions, subscription_webhook_events,
-- get_household_entitlements()). No Edge Function, no Lemon Squeezy access —
-- every "provider" value here is a hand-built fixture.
-- Run with: supabase test db   (needs Docker). Everything is rolled back.
begin;
select plan(44);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'bill-a@example.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'bill-b@example.test'),
  ('00000000-0000-0000-0000-0000000000c1', 'bill-c@example.test'),
  ('00000000-0000-0000-0000-0000000000d1', 'bill-d@example.test');

insert into public.households (id, created_by, base_currency) values
  ('00000000-0000-0000-0000-00000000ba01', '00000000-0000-0000-0000-0000000000a1', 'RON'), -- A: status-mapping scenarios
  ('00000000-0000-0000-0000-00000000bb01', '00000000-0000-0000-0000-0000000000b1', 'EUR'), -- B: isolation / free-by-default
  ('00000000-0000-0000-0000-00000000bc01', '00000000-0000-0000-0000-0000000000c1', 'RON'), -- C: FK-mismatch fixture
  ('00000000-0000-0000-0000-00000000bd01', '00000000-0000-0000-0000-0000000000d1', 'RON'); -- D: FK-mismatch fixture, deletion cascade

alter table public.household_members disable trigger household_members_bootstrap_check;
insert into public.household_members (household_id, user_id, role) values
  ('00000000-0000-0000-0000-00000000ba01', '00000000-0000-0000-0000-0000000000a1', 'owner'),
  ('00000000-0000-0000-0000-00000000bb01', '00000000-0000-0000-0000-0000000000b1', 'owner'),
  ('00000000-0000-0000-0000-00000000bc01', '00000000-0000-0000-0000-0000000000c1', 'owner'),
  ('00000000-0000-0000-0000-00000000bd01', '00000000-0000-0000-0000-0000000000d1', 'owner');
alter table public.household_members enable trigger household_members_bootstrap_check;

-- ============================================================================
-- 1-3: table existence
-- ============================================================================
select ok(exists(select 1 from pg_tables where schemaname = 'public' and tablename = 'billing_customers'),
  'billing_customers exists');
select ok(exists(select 1 from pg_tables where schemaname = 'public' and tablename = 'subscriptions'),
  'subscriptions exists');
select ok(exists(select 1 from pg_tables where schemaname = 'public' and tablename = 'subscription_webhook_events'),
  'subscription_webhook_events exists');

-- ============================================================================
-- 4-6: RLS enabled
-- ============================================================================
select ok((select relrowsecurity from pg_class where oid = 'public.billing_customers'::regclass),
  'RLS is enabled on billing_customers');
select ok((select relrowsecurity from pg_class where oid = 'public.subscriptions'::regclass),
  'RLS is enabled on subscriptions');
select ok((select relrowsecurity from pg_class where oid = 'public.subscription_webhook_events'::regclass),
  'RLS is enabled on subscription_webhook_events');

-- ============================================================================
-- 7-13: constraints, FKs, indexes
-- ============================================================================
select ok(exists(
  select 1 from pg_constraint where conrelid = 'public.billing_customers'::regclass
    and contype = 'f' and confrelid = 'public.households'::regclass),
  'billing_customers.household_id references households');
select ok(exists(
  select 1 from pg_constraint where conrelid = 'public.subscriptions'::regclass
    and contype = 'f' and confrelid = 'public.households'::regclass),
  'subscriptions.household_id references households');
select ok(exists(
  select 1 from pg_constraint where conrelid = 'public.subscriptions'::regclass
    and contype = 'f' and confrelid = 'public.billing_customers'::regclass),
  'subscriptions has a structural (household_id, ls_customer_id) FK to billing_customers');
select ok(exists(
  select 1 from pg_constraint where conname = 'billing_customers_ls_customer_id_unique'),
  'billing_customers.ls_customer_id is unique');
select ok(exists(
  select 1 from pg_constraint where conname = 'subscriptions_ls_subscription_id_unique'),
  'subscriptions.ls_subscription_id is unique');
select ok(exists(
  select 1 from pg_constraint where conname = 'subscription_webhook_events_ls_signature_unique'),
  'subscription_webhook_events.ls_signature is unique');
select ok(
  (select count(*)::int from pg_indexes
     where schemaname = 'public' and tablename = 'subscriptions'
       and indexname in ('subscriptions_household_idx', 'subscriptions_household_current_idx')) = 2
  and exists(select 1 from pg_indexes where schemaname = 'public'
     and tablename = 'subscription_webhook_events'
     and indexname = 'subscription_webhook_events_resource_idx'),
  'all FK/lookup indexes exist (subscriptions x2, subscription_webhook_events x1)');

-- ============================================================================
-- 14-19: zero client access to the raw tables (anon + authenticated)
-- ============================================================================
set local role anon;
select throws_ok($$ select count(*) from public.billing_customers $$, '42501', null,
  'anon has zero access to billing_customers');
select throws_ok($$ select count(*) from public.subscriptions $$, '42501', null,
  'anon has zero access to subscriptions');
select throws_ok($$ select count(*) from public.subscription_webhook_events $$, '42501', null,
  'anon has zero access to subscription_webhook_events');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
select throws_ok($$ select count(*) from public.billing_customers $$, '42501', null,
  'authenticated has zero direct access to billing_customers');
select throws_ok($$ select count(*) from public.subscriptions $$, '42501', null,
  'authenticated has zero direct access to subscriptions');
select throws_ok($$ select count(*) from public.subscription_webhook_events $$, '42501', null,
  'authenticated has zero direct access to subscription_webhook_events');

-- ============================================================================
-- Fixtures for get_household_entitlements(): billing_customers for every
-- household, and a single mutable subscription row for household A (status-
-- mapping scenarios reuse this one row via UPDATE, bumping
-- provider_updated_at each time so it always remains the "current" row).
-- ============================================================================
reset role;
insert into public.billing_customers (household_id, ls_customer_id) values
  ('00000000-0000-0000-0000-00000000ba01', 'cust-a'),
  ('00000000-0000-0000-0000-00000000bb01', 'cust-b'),
  ('00000000-0000-0000-0000-00000000bc01', 'cust-c'),
  ('00000000-0000-0000-0000-00000000bd01', 'cust-d');

-- ============================================================================
-- 20: anon cannot call get_household_entitlements at all
-- ============================================================================
set local role anon;
select throws_ok(
  $$ select * from public.get_household_entitlements('00000000-0000-0000-0000-00000000ba01') $$,
  '42501', null, 'anon cannot call get_household_entitlements');

-- ============================================================================
-- 21: cross-household isolation — B is a real member of household B, but
-- calling get_household_entitlements() for household A must fail.
-- ============================================================================
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
select throws_ok(
  $$ select * from public.get_household_entitlements('00000000-0000-0000-0000-00000000ba01') $$,
  'P0001', null, 'B cannot read A''s entitlements (not a member)');

-- ============================================================================
-- 22-23: Free by default — household B has a billing_customers row but no
-- subscription at all.
-- ============================================================================
select is(
  (select plan from public.get_household_entitlements('00000000-0000-0000-0000-00000000bb01')),
  'free', 'a household with no subscription row is Free');
select is(
  (select row(accounts_limit, budgets_limit, recurring_rules_limit, goals_limit,
              statement_imports_limit, receipt_ocr_limit)::text
     from public.get_household_entitlements('00000000-0000-0000-0000-00000000bb01')),
  '(3,5,5,3,1,10)', 'Free limits match the approved matrix exactly (3/5/5/3/1/10)');

-- ============================================================================
-- Household A as the calling identity for every status-mapping scenario.
-- ============================================================================
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);

reset role;
insert into public.subscriptions (
  household_id, ls_customer_id, ls_subscription_id, variant_id,
  status, provider_updated_at
) values (
  '00000000-0000-0000-0000-00000000ba01', 'cust-a', 'ls-sub-a', 'variant-monthly',
  'active', now()
);

set local role authenticated;

-- --- 24: active -> pro, unlimited, no effective_until -----------------------
select is(
  (select row(plan, effective_until)::text from public.get_household_entitlements('00000000-0000-0000-0000-00000000ba01')),
  '(pro,)', 'active status is Pro with no effective_until (ongoing)');
select is(
  (select accounts_limit from public.get_household_entitlements('00000000-0000-0000-0000-00000000ba01')),
  null, 'Pro accounts_limit is null (unlimited)');

reset role;
update public.subscriptions
  set status = 'on_trial', provider_updated_at = now()
  where ls_subscription_id = 'ls-sub-a';
set local role authenticated;
-- --- 25: on_trial -> pro -----------------------------------------------------
select is(
  (select plan from public.get_household_entitlements('00000000-0000-0000-0000-00000000ba01')),
  'pro', 'on_trial status is Pro');

reset role;
update public.subscriptions
  set status = 'past_due', provider_updated_at = now()
  where ls_subscription_id = 'ls-sub-a';
set local role authenticated;
-- --- 26: past_due -> still pro ------------------------------------------------
select is(
  (select plan from public.get_household_entitlements('00000000-0000-0000-0000-00000000ba01')),
  'pro', 'past_due status remains Pro while the provider keeps that status');

-- --- 27: cancelled, before ends_at -> pro, effective_until = ends_at --------
reset role;
update public.subscriptions
  set status = 'cancelled', ends_at = now() + interval '1 day', provider_updated_at = now()
  where ls_subscription_id = 'ls-sub-a';
set local role authenticated;
select is(
  (select plan from public.get_household_entitlements('00000000-0000-0000-0000-00000000ba01')),
  'pro', 'cancelled before ends_at is Pro');
-- now() is frozen for the whole transaction, so this is the exact same
-- instant used both by the UPDATE above and by the function's own now().
select is(
  (select effective_until from public.get_household_entitlements('00000000-0000-0000-0000-00000000ba01')),
  now() + interval '1 day', 'effective_until equals ends_at during the cancellation grace period');

-- --- 28: cancelled, exactly at ends_at -> free (now() is frozen for the
-- whole transaction, so ends_at = now() here is exactly the instant the
-- function itself will compare against) -------------------------------------
reset role;
update public.subscriptions
  set status = 'cancelled', ends_at = now(), provider_updated_at = now()
  where ls_subscription_id = 'ls-sub-a';
set local role authenticated;
select is(
  (select plan from public.get_household_entitlements('00000000-0000-0000-0000-00000000ba01')),
  'free', 'cancelled exactly at ends_at is Free (now() >= ends_at)');

-- --- 29: cancelled, after ends_at -> free -----------------------------------
reset role;
update public.subscriptions
  set status = 'cancelled', ends_at = now() - interval '1 day', provider_updated_at = now()
  where ls_subscription_id = 'ls-sub-a';
set local role authenticated;
select is(
  (select plan from public.get_household_entitlements('00000000-0000-0000-0000-00000000ba01')),
  'free', 'cancelled past ends_at is Free');

-- --- 30: paused + pause_mode = 'free' -> pro --------------------------------
reset role;
update public.subscriptions
  set status = 'paused', pause_mode = 'free', ends_at = null, provider_updated_at = now()
  where ls_subscription_id = 'ls-sub-a';
set local role authenticated;
select is(
  (select plan from public.get_household_entitlements('00000000-0000-0000-0000-00000000ba01')),
  'pro', 'paused with pause_mode=free is Pro');

-- --- 31: paused + pause_mode = 'void' -> free -------------------------------
reset role;
update public.subscriptions
  set pause_mode = 'void', provider_updated_at = now()
  where ls_subscription_id = 'ls-sub-a';
set local role authenticated;
select is(
  (select plan from public.get_household_entitlements('00000000-0000-0000-0000-00000000ba01')),
  'free', 'paused with pause_mode=void is Free (fail-closed)');

-- --- 32: paused + pause_mode = null (unknown) -> free -----------------------
reset role;
update public.subscriptions
  set pause_mode = null, provider_updated_at = now()
  where ls_subscription_id = 'ls-sub-a';
set local role authenticated;
select is(
  (select plan from public.get_household_entitlements('00000000-0000-0000-0000-00000000ba01')),
  'free', 'paused with an unknown/null pause_mode is Free (fail-closed)');

-- --- 33: unpaid -> free ------------------------------------------------------
reset role;
update public.subscriptions
  set status = 'unpaid', provider_updated_at = now()
  where ls_subscription_id = 'ls-sub-a';
set local role authenticated;
select is(
  (select plan from public.get_household_entitlements('00000000-0000-0000-0000-00000000ba01')),
  'free', 'unpaid status is Free');

-- --- 34: expired -> free -----------------------------------------------------
reset role;
update public.subscriptions
  set status = 'expired', provider_updated_at = now()
  where ls_subscription_id = 'ls-sub-a';
set local role authenticated;
select is(
  (select plan from public.get_household_entitlements('00000000-0000-0000-0000-00000000ba01')),
  'free', 'expired status is Free');

-- --- 35: access_revoked_at overrides an otherwise-Pro status (chargeback/refund) ---
reset role;
update public.subscriptions
  set status = 'active', ends_at = null,
      access_revoked_at = now(), access_revoked_reason = 'chargeback',
      provider_updated_at = now()
  where ls_subscription_id = 'ls-sub-a';
set local role authenticated;
select is(
  (select plan from public.get_household_entitlements('00000000-0000-0000-0000-00000000ba01')),
  'free', 'access_revoked_at forces Free even though status is active (chargeback overrides everything)');

-- ============================================================================
-- 36-39: client cannot write, and cannot fabricate Pro
-- ============================================================================
select throws_ok($$
  insert into public.subscriptions (household_id, ls_customer_id, ls_subscription_id, variant_id, status, provider_updated_at)
  values ('00000000-0000-0000-0000-00000000ba01', 'cust-a', 'fake-sub', 'variant-monthly', 'active', now())
$$, '42501', null, 'authenticated cannot INSERT into subscriptions');
select throws_ok($$
  update public.subscriptions set status = 'active' where ls_subscription_id = 'ls-sub-a'
$$, '42501', null, 'authenticated cannot UPDATE subscriptions');
select throws_ok($$
  insert into public.billing_customers (household_id, ls_customer_id) values ('00000000-0000-0000-0000-00000000ba01', 'fake-cust')
$$, '42501', null, 'authenticated cannot INSERT into billing_customers');
select throws_ok($$
  insert into public.subscription_webhook_events (ls_signature, event_name, resource_type, resource_id)
  values (repeat('a', 64), 'subscription_updated', 'subscriptions', 'ls-sub-a')
$$, '42501', null, 'authenticated cannot INSERT into subscription_webhook_events');

-- ============================================================================
-- 40: structural tenant isolation — a subscription cannot claim a
-- household/customer pair Lemon Squeezy never actually associated.
-- ============================================================================
reset role;
select throws_ok($$
  insert into public.subscriptions (household_id, ls_customer_id, ls_subscription_id, variant_id, status, provider_updated_at)
  values ('00000000-0000-0000-0000-00000000bc01', 'cust-d', 'ls-sub-mismatch', 'variant-monthly', 'active', now())
$$, '23503', null, 'a subscription cannot mix household C with customer D''s ls_customer_id');

-- household_id is immutable once set.
insert into public.subscriptions (household_id, ls_customer_id, ls_subscription_id, variant_id, status, provider_updated_at)
values ('00000000-0000-0000-0000-00000000bc01', 'cust-c', 'ls-sub-c', 'variant-monthly', 'active', now());
select throws_ok($$
  update public.subscriptions set household_id = '00000000-0000-0000-0000-00000000bd01'
    where ls_subscription_id = 'ls-sub-c'
$$, 'P0001', null, 'subscriptions.household_id cannot be changed once set');

-- ============================================================================
-- 41: deleting a household cascades — no orphaned billing rows.
-- ============================================================================
delete from public.households where id = '00000000-0000-0000-0000-00000000bd01';
select is(
  (select count(*)::int from public.billing_customers where household_id = '00000000-0000-0000-0000-00000000bd01')
  + (select count(*)::int from public.subscriptions where household_id = '00000000-0000-0000-0000-00000000bd01'),
  0, 'deleting a household cascades to remove its billing_customers/subscriptions rows, leaving nothing orphaned');

select * from finish();
rollback;
