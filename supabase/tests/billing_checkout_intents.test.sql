-- Etapa 6B.2 — pgTAP coverage for the checkout-intent state machine itself:
-- reserve_checkout_intent(), finalize_checkout_intent(), fail_checkout_
-- intent(), get_ready_checkout_intent(). billing_webhook.test.sql covers the
-- WEBHOOK's consumption of an already-'ready' intent; this file covers how
-- an intent gets created/reused/reclaimed/finalized/failed in the first
-- place. No Edge Function, no Lemon Squeezy access — every call here is a
-- direct service_role RPC call with synthetic fixtures.
-- Run with: supabase test db   (needs Docker). Everything is rolled back.
begin;
select plan(60);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000ba01', 'ci-a@example.test'),
  ('00000000-0000-0000-0000-00000000ba02', 'ci-b@example.test'),
  ('00000000-0000-0000-0000-00000000ba03', 'ci-c@example.test'),
  ('00000000-0000-0000-0000-00000000ba04', 'ci-d@example.test'),
  ('00000000-0000-0000-0000-00000000ba05', 'ci-e@example.test'),
  ('00000000-0000-0000-0000-00000000ba06', 'ci-f@example.test'),
  ('00000000-0000-0000-0000-00000000ba07', 'ci-g@example.test'),
  ('00000000-0000-0000-0000-00000000ba08', 'ci-h@example.test'),
  ('00000000-0000-0000-0000-00000000ba09', 'ci-i@example.test');

insert into public.households (id, created_by, base_currency) values
  ('00000000-0000-0000-0000-00000000cb01', '00000000-0000-0000-0000-00000000ba01', 'RON'), -- happy path
  ('00000000-0000-0000-0000-00000000cb02', '00000000-0000-0000-0000-00000000ba02', 'RON'), -- subscription-block matrix
  ('00000000-0000-0000-0000-00000000cb03', '00000000-0000-0000-0000-00000000ba03', 'RON'), -- lease reclaim / wait_in_progress
  ('00000000-0000-0000-0000-00000000cb04', '00000000-0000-0000-0000-00000000ba04', 'RON'), -- expired-ready reclaim
  ('00000000-0000-0000-0000-00000000cb05', '00000000-0000-0000-0000-00000000ba05', 'RON'), -- fail_checkout_intent
  ('00000000-0000-0000-0000-00000000cb06', '00000000-0000-0000-0000-00000000ba06', 'RON'), -- get_ready_checkout_intent
  ('00000000-0000-0000-0000-00000000cb07', '00000000-0000-0000-0000-00000000ba07', 'RON'), -- cascade delete
  ('00000000-0000-0000-0000-00000000cb08', '00000000-0000-0000-0000-00000000ba08', 'RON'), -- partial unique index proof
  ('00000000-0000-0000-0000-00000000cb09', '00000000-0000-0000-0000-00000000ba09', 'RON'); -- finalize error scenarios

alter table public.household_members disable trigger household_members_bootstrap_check;
insert into public.household_members (household_id, user_id, role) values
  ('00000000-0000-0000-0000-00000000cb01', '00000000-0000-0000-0000-00000000ba01', 'owner'),
  ('00000000-0000-0000-0000-00000000cb02', '00000000-0000-0000-0000-00000000ba02', 'owner'),
  ('00000000-0000-0000-0000-00000000cb03', '00000000-0000-0000-0000-00000000ba03', 'owner'),
  ('00000000-0000-0000-0000-00000000cb04', '00000000-0000-0000-0000-00000000ba04', 'owner'),
  ('00000000-0000-0000-0000-00000000cb05', '00000000-0000-0000-0000-00000000ba05', 'owner'),
  ('00000000-0000-0000-0000-00000000cb06', '00000000-0000-0000-0000-00000000ba06', 'owner'),
  ('00000000-0000-0000-0000-00000000cb07', '00000000-0000-0000-0000-00000000ba07', 'owner'),
  ('00000000-0000-0000-0000-00000000cb08', '00000000-0000-0000-0000-00000000ba08', 'owner'),
  ('00000000-0000-0000-0000-00000000cb09', '00000000-0000-0000-0000-00000000ba09', 'owner');
alter table public.household_members enable trigger household_members_bootstrap_check;

-- ============================================================================
-- 1-8: functions exist with the exact expected signatures; revoked from
-- public/anon/authenticated, granted only to service_role.
-- ============================================================================
select ok(
  has_function_privilege('service_role', 'public.reserve_checkout_intent(uuid, uuid, text, text, integer)', 'EXECUTE'),
  'service_role can execute reserve_checkout_intent');
select ok(
  has_function_privilege('service_role', 'public.finalize_checkout_intent(uuid, text, text, timestamptz)', 'EXECUTE'),
  'service_role can execute finalize_checkout_intent');
select ok(
  has_function_privilege('service_role', 'public.fail_checkout_intent(uuid, text)', 'EXECUTE'),
  'service_role can execute fail_checkout_intent');
select ok(
  has_function_privilege('service_role', 'public.get_ready_checkout_intent(uuid)', 'EXECUTE'),
  'service_role can execute get_ready_checkout_intent');

set local role anon;
select throws_ok($$ select public.reserve_checkout_intent('00000000-0000-0000-0000-00000000cb01', '00000000-0000-0000-0000-00000000ba01', 'monthly', 'variant-1') $$,
  '42501', null, 'anon cannot call reserve_checkout_intent');
select throws_ok($$ select public.finalize_checkout_intent(gen_random_uuid(), 'x', 'https://x.test', now()) $$,
  '42501', null, 'anon cannot call finalize_checkout_intent');
select throws_ok($$ select public.fail_checkout_intent(gen_random_uuid(), 'x') $$,
  '42501', null, 'anon cannot call fail_checkout_intent');
select throws_ok($$ select public.get_ready_checkout_intent('00000000-0000-0000-0000-00000000cb01') $$,
  '42501', null, 'anon cannot call get_ready_checkout_intent');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000ba01","role":"authenticated"}', true);
select throws_ok($$ select public.reserve_checkout_intent('00000000-0000-0000-0000-00000000cb01', '00000000-0000-0000-0000-00000000ba01', 'monthly', 'variant-1') $$,
  '42501', null, 'authenticated cannot call reserve_checkout_intent');
select throws_ok($$
  select 1 from public.billing_checkout_intents
$$, '42501', null, 'authenticated has no SELECT privilege on billing_checkout_intents (RLS/grants deny-all)');

reset role;
set local role service_role;

-- ============================================================================
-- 9-16: happy path — reserve (claimed_creating) -> finalize (ready) ->
-- reuse_ready (same id/url) -> period conflict (different variant) raises.
-- ============================================================================
select results_eq($$
  select outcome, checkout_url is null, checkout_expires_at is null, lease_expires_at is null
  from public.reserve_checkout_intent('00000000-0000-0000-0000-00000000cb01', '00000000-0000-0000-0000-00000000ba01', 'monthly', 'variant-monthly')
$$, $$ values ('claimed_creating'::text, true, true, true) $$,
  'a fresh household reserves claimed_creating — the RPC''s own return row carries no url/expiry/lease (only wait_in_progress ever returns lease_expires_at); the real lease lives on the row itself');

select is(
  (select status from public.billing_checkout_intents where household_id = '00000000-0000-0000-0000-00000000cb01'),
  'creating', 'exactly one creating row now exists for the household');
select isnt(
  (select lease_expires_at from public.billing_checkout_intents where household_id = '00000000-0000-0000-0000-00000000cb01'),
  null, 'the row itself does carry a real lease_expires_at, even though the RPC''s own return tuple did not surface it');

select is(
  (select count(*)::int from public.billing_checkout_intents where household_id = '00000000-0000-0000-0000-00000000cb01'),
  1, 'exactly one row total for the household');

select public.finalize_checkout_intent(
  (select id from public.billing_checkout_intents where household_id = '00000000-0000-0000-0000-00000000cb01'),
  'ls-checkout-cb01', 'https://millicheckout.example.test/cb01', now() + interval '30 minutes');
select is(
  (select status from public.billing_checkout_intents where household_id = '00000000-0000-0000-0000-00000000cb01'),
  'ready', 'finalize transitions creating -> ready');
select is(
  (select checkout_url from public.billing_checkout_intents where household_id = '00000000-0000-0000-0000-00000000cb01'),
  'https://millicheckout.example.test/cb01', 'checkout_url is stored on the row after finalize');

select results_eq($$
  select outcome, intent_id, checkout_url
  from public.reserve_checkout_intent('00000000-0000-0000-0000-00000000cb01', '00000000-0000-0000-0000-00000000ba01', 'monthly', 'variant-monthly')
$$, $$
  select 'reuse_ready'::text, id, checkout_url from public.billing_checkout_intents where household_id = '00000000-0000-0000-0000-00000000cb01'
$$, 'reserving again for the same period/variant reuses the existing ready intent as-is');

select throws_ok($$
  select public.reserve_checkout_intent('00000000-0000-0000-0000-00000000cb01', '00000000-0000-0000-0000-00000000ba01', 'annual', 'variant-annual')
$$, 'MN004', null, 'reserving a DIFFERENT period/variant while a ready intent is still unexpired raises checkout_period_conflict');

select is(
  (select count(*)::int from public.billing_checkout_intents where household_id = '00000000-0000-0000-0000-00000000cb01'),
  1, 'the period-conflict attempt created no new row — still exactly one');

-- ============================================================================
-- 17-30: subscription-block matrix. Blocking statuses (active/on_trial/
-- past_due/paused-free/cancelled-still-valid) raise MN003 and leave no
-- intent row behind, proving the check runs before any row is touched.
-- ============================================================================
insert into public.billing_customers (household_id, ls_customer_id)
  values ('00000000-0000-0000-0000-00000000cb02', 'cust-cb02');

-- service_role only has select/insert/update on subscriptions (never
-- delete — matches process_lemon_squeezy_webhook's own grants), so each
-- status permutation is applied via upsert onto the same fixed subscription
-- row rather than delete+insert.
create or replace function pg_temp.set_sub(p_status text, p_pause text, p_ends_at timestamptz)
  returns void language sql as $$
  insert into public.subscriptions (household_id, ls_customer_id, ls_subscription_id, variant_id, status, pause_mode, ends_at, provider_updated_at)
    values ('00000000-0000-0000-0000-00000000cb02', 'cust-cb02', 'ls-sub-cb02', 'variant-1', p_status, p_pause, p_ends_at, now())
  on conflict (ls_subscription_id) do update set
    status = excluded.status, pause_mode = excluded.pause_mode, ends_at = excluded.ends_at, provider_updated_at = excluded.provider_updated_at;
$$;

select pg_temp.set_sub('active', null, null);
select throws_ok($$ select public.reserve_checkout_intent('00000000-0000-0000-0000-00000000cb02', '00000000-0000-0000-0000-00000000ba02', 'monthly', 'variant-1') $$,
  'MN003', null, 'status=active blocks a new checkout');

select pg_temp.set_sub('on_trial', null, null);
select throws_ok($$ select public.reserve_checkout_intent('00000000-0000-0000-0000-00000000cb02', '00000000-0000-0000-0000-00000000ba02', 'monthly', 'variant-1') $$,
  'MN003', null, 'status=on_trial blocks a new checkout');

select pg_temp.set_sub('past_due', null, null);
select throws_ok($$ select public.reserve_checkout_intent('00000000-0000-0000-0000-00000000cb02', '00000000-0000-0000-0000-00000000ba02', 'monthly', 'variant-1') $$,
  'MN003', null, 'status=past_due blocks a new checkout');

select pg_temp.set_sub('paused', 'free', null);
select throws_ok($$ select public.reserve_checkout_intent('00000000-0000-0000-0000-00000000cb02', '00000000-0000-0000-0000-00000000ba02', 'monthly', 'variant-1') $$,
  'MN003', null, 'status=paused, pause_mode=free blocks a new checkout');

select pg_temp.set_sub('cancelled', null, now() + interval '5 days');
select throws_ok($$ select public.reserve_checkout_intent('00000000-0000-0000-0000-00000000cb02', '00000000-0000-0000-0000-00000000ba02', 'monthly', 'variant-1') $$,
  'MN003', null, 'status=cancelled with ends_at in the future (still valid) blocks a new checkout');

select is(
  (select count(*)::int from public.billing_checkout_intents where household_id = '00000000-0000-0000-0000-00000000cb02'),
  0, 'none of the five blocking statuses left a checkout intent row behind');

-- Non-blocking statuses: terminal cancelled (ends_at in the past) and paused
-- with a NON-free pause_mode ('void') are not in the RPC's non-terminal set
-- and must succeed — each is retired via fail_checkout_intent immediately
-- after, so the household's one-live-intent slot is clean for the next check.
select pg_temp.set_sub('cancelled', null, now() - interval '5 days');
select is(
  (select outcome from public.reserve_checkout_intent('00000000-0000-0000-0000-00000000cb02', '00000000-0000-0000-0000-00000000ba02', 'monthly', 'variant-1')),
  'claimed_creating', 'status=cancelled with ends_at in the past (terminal) does NOT block a new checkout');
select public.fail_checkout_intent((select id from public.billing_checkout_intents where household_id = '00000000-0000-0000-0000-00000000cb02' and status = 'creating'), 'test_cleanup');

select pg_temp.set_sub('paused', 'void', null);
select is(
  (select outcome from public.reserve_checkout_intent('00000000-0000-0000-0000-00000000cb02', '00000000-0000-0000-0000-00000000ba02', 'monthly', 'variant-1')),
  'claimed_creating', 'status=paused, pause_mode=void does NOT block a new checkout');
select public.fail_checkout_intent((select id from public.billing_checkout_intents where household_id = '00000000-0000-0000-0000-00000000cb02' and status = 'creating'), 'test_cleanup');

-- ============================================================================
-- 31-38: input validation — null household/requested_by, invalid
-- billing_period, missing variant all raise before touching any row.
-- ============================================================================
select throws_ok($$ select public.reserve_checkout_intent(null, '00000000-0000-0000-0000-00000000ba01', 'monthly', 'variant-1') $$,
  null, null, 'reserve_checkout_intent: null household_id raises');
select throws_ok($$ select public.reserve_checkout_intent('00000000-0000-0000-0000-00000000cb01', null, 'monthly', 'variant-1') $$,
  null, null, 'reserve_checkout_intent: null requested_by raises');
select throws_ok($$ select public.reserve_checkout_intent('00000000-0000-0000-0000-00000000cb01', '00000000-0000-0000-0000-00000000ba01', 'weekly', 'variant-1') $$,
  null, null, 'reserve_checkout_intent: invalid billing_period raises');
select throws_ok($$ select public.reserve_checkout_intent('00000000-0000-0000-0000-00000000cb01', '00000000-0000-0000-0000-00000000ba01', 'monthly', '') $$,
  null, null, 'reserve_checkout_intent: empty ls_variant_id raises');
select throws_ok($$ select public.finalize_checkout_intent(null, 'x', 'https://x.test', now()) $$,
  null, null, 'finalize_checkout_intent: null intent_id raises');
select throws_ok($$ select public.fail_checkout_intent(null, 'x') $$,
  null, null, 'fail_checkout_intent: null intent_id raises');
select throws_ok($$ select public.fail_checkout_intent(gen_random_uuid(), 'Not Valid!') $$,
  null, null, 'fail_checkout_intent: malformed error_code raises');
select throws_ok($$ select public.get_ready_checkout_intent(null) $$,
  null, null, 'get_ready_checkout_intent: null household_id raises');

-- ============================================================================
-- 39-45: lease reclaim — a live (unexpired) lease tells a second caller to
-- wait; a dead lease is reclaimed IN PLACE (same row id), never a second row.
-- ============================================================================
select is(
  (select outcome from public.reserve_checkout_intent('00000000-0000-0000-0000-00000000cb03', '00000000-0000-0000-0000-00000000ba03', 'monthly', 'variant-1')),
  'claimed_creating', 'first caller claims the creating lease');

select results_eq($$
  select outcome, lease_expires_at is not null
  from public.reserve_checkout_intent('00000000-0000-0000-0000-00000000cb03', '00000000-0000-0000-0000-00000000ba03', 'monthly', 'variant-1')
$$, $$ values ('wait_in_progress'::text, true) $$,
  'a second caller sees wait_in_progress while the lease is still live, with a lease_expires_at to retry against');

select is(
  (select count(*)::int from public.billing_checkout_intents where household_id = '00000000-0000-0000-0000-00000000cb03'),
  1, 'wait_in_progress created no second row');

update public.billing_checkout_intents set lease_expires_at = now() - interval '1 second'
  where household_id = '00000000-0000-0000-0000-00000000cb03';
select is(
  (select id from public.billing_checkout_intents where household_id = '00000000-0000-0000-0000-00000000cb03'),
  (select intent_id from public.reserve_checkout_intent('00000000-0000-0000-0000-00000000cb03', '00000000-0000-0000-0000-00000000ba03', 'annual', 'variant-annual')),
  'once the lease has expired, a new caller reclaims the SAME row id, not a new one');
select is(
  (select billing_period from public.billing_checkout_intents where household_id = '00000000-0000-0000-0000-00000000cb03'),
  'annual', 'the reclaimed row now reflects the new caller''s own billing_period/variant');
select is(
  (select count(*)::int from public.billing_checkout_intents where household_id = '00000000-0000-0000-0000-00000000cb03'),
  1, 'still exactly one row after reclaiming a dead lease — no orphan left behind');

-- ============================================================================
-- 46-50: an expired 'ready' intent (never cleaned up) is expired in place on
-- the next reservation attempt, and a FRESH creating row is then claimed.
-- ============================================================================
insert into public.billing_checkout_intents
  (id, household_id, requested_by, billing_period, ls_variant_id, status, ls_checkout_id, checkout_url, checkout_expires_at)
  values ('00000000-0000-0000-0000-00000000cb0e', '00000000-0000-0000-0000-00000000cb04', '00000000-0000-0000-0000-00000000ba04',
    'monthly', 'variant-1', 'ready', 'ls-checkout-cb0e', 'https://millicheckout.example.test/cb0e', now() - interval '1 minute');

select results_eq($$
  select outcome, intent_id <> '00000000-0000-0000-0000-00000000cb0e'::uuid
  from public.reserve_checkout_intent('00000000-0000-0000-0000-00000000cb04', '00000000-0000-0000-0000-00000000ba04', 'monthly', 'variant-1')
$$, $$ values ('claimed_creating'::text, true) $$,
  'reserving against an expired ready intent claims a brand new (different id) creating row');

select is(
  (select status from public.billing_checkout_intents where id = '00000000-0000-0000-0000-00000000cb0e'),
  'expired', 'the stale ready row was itself transitioned to expired');
select is(
  (select checkout_url from public.billing_checkout_intents where id = '00000000-0000-0000-0000-00000000cb0e'),
  null, 'checkout_url was nulled the instant the row left ready (capability-secret rule)');
select is(
  (select count(*)::int from public.billing_checkout_intents where household_id = '00000000-0000-0000-0000-00000000cb04' and status in ('creating', 'ready')),
  1, 'exactly one live row for the household after the reclaim');

-- ============================================================================
-- 51-56: fail_checkout_intent — happy path frees the slot; a late failure on
-- an already-resolved intent is a no-op, never an error.
-- ============================================================================
select is(
  (select outcome from public.reserve_checkout_intent('00000000-0000-0000-0000-00000000cb05', '00000000-0000-0000-0000-00000000ba05', 'monthly', 'variant-1')),
  'claimed_creating', 'cb05 claims a creating lease');
select public.fail_checkout_intent(
  (select id from public.billing_checkout_intents where household_id = '00000000-0000-0000-0000-00000000cb05'), 'provider_rejected');
select is(
  (select status from public.billing_checkout_intents where household_id = '00000000-0000-0000-0000-00000000cb05'),
  'failed', 'fail_checkout_intent transitions creating -> failed');
select is(
  (select error_code from public.billing_checkout_intents where household_id = '00000000-0000-0000-0000-00000000cb05'),
  'provider_rejected', 'the sanitized error_code is stored');
select is(
  (select outcome from public.reserve_checkout_intent('00000000-0000-0000-0000-00000000cb05', '00000000-0000-0000-0000-00000000ba05', 'monthly', 'variant-1')),
  'claimed_creating', 'a failed intent frees the household''s one-live-intent slot immediately — a fresh reserve succeeds');

select public.fail_checkout_intent(
  (select id from public.billing_checkout_intents where household_id = '00000000-0000-0000-0000-00000000cb05' and status = 'creating'), 'first_fail');
select lives_ok($$
  select public.fail_checkout_intent(
    (select id from public.billing_checkout_intents where household_id = '00000000-0000-0000-0000-00000000cb05' and error_code = 'first_fail'), 'second_fail')
$$, 'a fail signal on an already-failed (already-resolved) intent is a no-op, not an error');
select is(
  (select error_code from public.billing_checkout_intents where household_id = '00000000-0000-0000-0000-00000000cb05' and error_code = 'first_fail'),
  'first_fail', 'the no-op late failure never overwrote the original error_code');

select throws_ok($$ select public.fail_checkout_intent(gen_random_uuid(), 'x') $$,
  null, null, 'fail_checkout_intent on a non-existent intent id raises');

-- ============================================================================
-- 57-59: finalize_checkout_intent error scenarios — not found, wrong state.
-- ============================================================================
select throws_ok($$ select public.finalize_checkout_intent(gen_random_uuid(), 'x', 'https://x.test', now()) $$,
  null, null, 'finalize_checkout_intent on a non-existent intent id raises');

select public.reserve_checkout_intent('00000000-0000-0000-0000-00000000cb09', '00000000-0000-0000-0000-00000000ba09', 'monthly', 'variant-1');
select public.finalize_checkout_intent(
  (select id from public.billing_checkout_intents where household_id = '00000000-0000-0000-0000-00000000cb09'),
  'ls-checkout-cb09', 'https://millicheckout.example.test/cb09', now() + interval '30 minutes');
select throws_ok($$
  select public.finalize_checkout_intent(
    (select id from public.billing_checkout_intents where household_id = '00000000-0000-0000-0000-00000000cb09'),
    'ls-checkout-cb09-again', 'https://millicheckout.example.test/cb09-again', now() + interval '30 minutes')
$$, null, null, 'finalize_checkout_intent on an already-ready (not creating) intent raises — never finalized twice');
select is(
  (select checkout_url from public.billing_checkout_intents where household_id = '00000000-0000-0000-0000-00000000cb09'),
  'https://millicheckout.example.test/cb09', 'the original checkout_url survived the rejected second finalize attempt');

-- ============================================================================
-- 60-62: get_ready_checkout_intent — returns the live row's fields, and
-- nothing at all when there is no unexpired ready intent.
-- ============================================================================
select results_eq($$ select intent_id, checkout_url, billing_period, ls_variant_id from public.get_ready_checkout_intent('00000000-0000-0000-0000-00000000cb09') $$,
  $$ select id, checkout_url, billing_period, ls_variant_id from public.billing_checkout_intents where household_id = '00000000-0000-0000-0000-00000000cb09' $$,
  'get_ready_checkout_intent returns exactly the ready row''s own fields');

select is(
  (select count(*)::int from public.get_ready_checkout_intent('00000000-0000-0000-0000-00000000cb06')),
  0, 'a household with no intent at all returns no rows');

insert into public.billing_checkout_intents
  (household_id, requested_by, billing_period, ls_variant_id, status, ls_checkout_id, checkout_url, checkout_expires_at)
  values ('00000000-0000-0000-0000-00000000cb06', '00000000-0000-0000-0000-00000000ba06', 'monthly', 'variant-1', 'ready', 'ls-checkout-cb06-exp', 'https://millicheckout.example.test/cb06-exp', now() - interval '1 minute');
select is(
  (select count(*)::int from public.get_ready_checkout_intent('00000000-0000-0000-0000-00000000cb06')),
  0, 'a ready-but-expired intent is never returned as usable');

-- ============================================================================
-- Cascade delete: removing a household removes its checkout intent rows.
-- ============================================================================
select public.reserve_checkout_intent('00000000-0000-0000-0000-00000000cb07', '00000000-0000-0000-0000-00000000ba07', 'monthly', 'variant-1');
-- service_role has no DELETE grant on households (matches production — a
-- household is never deleted through service_role); switch back to the
-- superuser test connection just for this one statement, exactly like the
-- initial households/household_members fixture setup above.
reset role;
delete from public.households where id = '00000000-0000-0000-0000-00000000cb07';
set local role service_role;
select is(
  (select count(*)::int from public.billing_checkout_intents where household_id = '00000000-0000-0000-0000-00000000cb07'),
  0, 'deleting the household cascades to remove its checkout intent row');

-- ============================================================================
-- DB-level invariant (belt and suspenders): a direct second INSERT of a
-- live-status row for a household that already has one violates the partial
-- unique index, independent of the RPC's own advisory-lock discipline.
-- ============================================================================
insert into public.billing_checkout_intents
  (household_id, requested_by, billing_period, ls_variant_id, status, ls_checkout_id, checkout_url, checkout_expires_at)
  values ('00000000-0000-0000-0000-00000000cb08', '00000000-0000-0000-0000-00000000ba08', 'monthly', 'variant-1', 'ready', 'ls-checkout-cb08-a', 'https://millicheckout.example.test/cb08-a', now() + interval '25 minutes');
select throws_ok($$
  insert into public.billing_checkout_intents
    (household_id, requested_by, billing_period, ls_variant_id, status, ls_checkout_id, checkout_url, checkout_expires_at)
    values ('00000000-0000-0000-0000-00000000cb08', '00000000-0000-0000-0000-00000000ba08', 'annual', 'variant-annual', 'creating', null, null, null)
$$, '23505', null, 'billing_checkout_intents_one_live_per_household rejects a second live row at the DB level');

select * from finish();
rollback;
