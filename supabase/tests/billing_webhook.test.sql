-- Etapa 6B.1/6B.2 — pgTAP coverage for process_lemon_squeezy_webhook(), the
-- sole atomic entrypoint the lemon-squeezy-webhook Edge Function calls with
-- an already-verified, already-validated, already-sanitized payload. No
-- Edge Function, no Lemon Squeezy access — every payload here is a hand-built
-- synthetic fixture, and every checkout intent it references is inserted
-- directly (never through reserve_checkout_intent(), which has its own
-- dedicated coverage in billing_checkout_intents.test.sql). household_plan_
-- snapshot()/get_household_entitlements() are untouched by either migration
-- and already covered by billing_entitlements.test.sql/billing_enforcement.
-- test.sql.
-- Run with: supabase test db   (needs Docker). Everything is rolled back.
begin;
select plan(58);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1', 'webhook-a@example.test'),
  ('00000000-0000-0000-0000-0000000000e2', 'webhook-b@example.test'),
  ('00000000-0000-0000-0000-0000000000e3', 'webhook-c@example.test');

insert into public.households (id, created_by, base_currency) values
  ('00000000-0000-0000-0000-00000000ea01', '00000000-0000-0000-0000-0000000000e1', 'RON'), -- A: main scenarios
  ('00000000-0000-0000-0000-00000000ea02', '00000000-0000-0000-0000-0000000000e2', 'RON'), -- B: anti-remap target
  ('00000000-0000-0000-0000-00000000ea03', '00000000-0000-0000-0000-0000000000e3', 'RON'); -- C: late-delivery scenario (isolated — never gets a non-terminal subscription from any other test)

alter table public.household_members disable trigger household_members_bootstrap_check;
insert into public.household_members (household_id, user_id, role) values
  ('00000000-0000-0000-0000-00000000ea01', '00000000-0000-0000-0000-0000000000e1', 'owner'),
  ('00000000-0000-0000-0000-00000000ea02', '00000000-0000-0000-0000-0000000000e2', 'owner'),
  ('00000000-0000-0000-0000-00000000ea03', '00000000-0000-0000-0000-0000000000e3', 'owner');
alter table public.household_members enable trigger household_members_bootstrap_check;

-- A single ready checkout intent per scenario, inserted directly (this file
-- tests the WEBHOOK's consumption of an intent, never reserve_checkout_
-- intent() itself). All share the same variant so subscription payloads
-- below can reuse 'variant-1' throughout.
create or replace function pg_temp.seed_ready_intent(
  p_id uuid, p_household uuid, p_user uuid, p_variant text default 'variant-1',
  p_expires_at timestamptz default null
) returns void language sql as $$
  insert into public.billing_checkout_intents
    (id, household_id, requested_by, billing_period, ls_variant_id, status, ls_checkout_id, checkout_url, checkout_expires_at)
  values
    (p_id, p_household, p_user, 'monthly', p_variant, 'ready', 'ls-checkout-' || p_id::text,
     'https://millicheckout.example.test/' || p_id::text,
     coalesce(p_expires_at, now() + interval '25 minutes'));
$$;

-- Several scenarios below deliberately seed a 'ready' intent for a webhook
-- call that is expected to fail BEFORE the intent is ever touched (expired /
-- household-mismatch / variant-mismatch / anti-remap) — the intent is left
-- behind still 'ready'. Since billing_checkout_intents_one_live_per_household
-- allows at most one 'creating'/'ready' row per household, any such fixture
-- must be retired once its own assertions are done and before the same
-- household is reused for a later seed_ready_intent() call. This never
-- changes what was tested — throws_ok/is() already ran against the intent
-- in its real 'ready' state — it's fixture hygiene only.
create or replace function pg_temp.retire_intent(p_id uuid) returns void language sql as $$
  update public.billing_checkout_intents set status = 'expired', checkout_url = null where id = p_id;
$$;

-- ============================================================================
-- 1-2: function exists with the exact expected signature; revoked from
-- public/anon/authenticated, granted only to service_role.
-- ============================================================================
select ok(
  exists(
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'process_lemon_squeezy_webhook'
  ),
  'process_lemon_squeezy_webhook exists');
select ok(
  has_function_privilege('service_role', 'public.process_lemon_squeezy_webhook(text, text, text, text, boolean, jsonb)', 'EXECUTE'),
  'service_role can execute process_lemon_squeezy_webhook');

set local role anon;
select throws_ok($$
  select public.process_lemon_squeezy_webhook('sig-anon', 'subscription_created', 'subscriptions', '1', true, '{}'::jsonb)
$$, '42501', null, 'anon cannot call process_lemon_squeezy_webhook');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}', true);
select throws_ok($$
  select public.process_lemon_squeezy_webhook('sig-auth', 'subscription_created', 'subscriptions', '1', true, '{}'::jsonb)
$$, '42501', null, 'authenticated cannot call process_lemon_squeezy_webhook');

reset role;
set local role service_role;

-- ============================================================================
-- 3-7: subscription_created with a valid, ready, matching intent — creates
-- billing_customer + subscription atomically, consumes the intent, and the
-- resulting plan is Pro.
-- ============================================================================
select pg_temp.seed_ready_intent('00000000-0000-0000-0000-00000000c001', '00000000-0000-0000-0000-00000000ea01', '00000000-0000-0000-0000-0000000000e1');
select is(
  public.process_lemon_squeezy_webhook(
    repeat('a', 64), 'subscription_created', 'subscriptions', 'ls-sub-1', true,
    jsonb_build_object(
      'household_id', '00000000-0000-0000-0000-00000000ea01',
      'checkout_intent_id', '00000000-0000-0000-0000-00000000c001',
      'ls_customer_id', 'cust-1', 'ls_subscription_id', 'ls-sub-1', 'variant_id', 'variant-1',
      'status', 'active', 'pause_mode', null,
      'renews_at', now() + interval '30 days', 'ends_at', null, 'trial_ends_at', null,
      'provider_updated_at', now(), 'provider_created_at', now()
    )
  ),
  'applied', 'subscription_created with a valid intent applies and returns applied');
select is(
  (select ls_customer_id from public.billing_customers where household_id = '00000000-0000-0000-0000-00000000ea01'),
  'cust-1', 'billing_customers row was created');
select is(
  (select status from public.subscriptions where ls_subscription_id = 'ls-sub-1'),
  'active', 'subscriptions row was created with the right status');
select is(
  (select status from public.billing_checkout_intents where id = '00000000-0000-0000-0000-00000000c001'),
  'consumed', 'the intent was consumed in the same transaction');
select is(
  (select checkout_url from public.billing_checkout_intents where id = '00000000-0000-0000-0000-00000000c001'),
  null, 'the consumed intent''s checkout_url (a capability secret) was nulled');

reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}', true);
select is(
  (select plan from public.get_household_entitlements('00000000-0000-0000-0000-00000000ea01')),
  'pro', 'household A is Pro after subscription_created — household_plan_snapshot() is untouched, entitlement derives live');
reset role;
set local role service_role;

-- ============================================================================
-- 8-9: subscription_created without custom_data.household_id fails, and
-- leaves NO partial data — not even a ledger row (whole transaction rolls back).
-- ============================================================================
select throws_ok($$
  select public.process_lemon_squeezy_webhook(
    repeat('b', 64), 'subscription_created', 'subscriptions', 'ls-sub-missing-hh', true,
    jsonb_build_object('ls_customer_id', 'cust-x', 'ls_subscription_id', 'ls-sub-missing-hh',
      'variant_id', 'v', 'status', 'active', 'provider_updated_at', now())
  )
$$, null, null, 'subscription_created without household_id raises');
select is(
  (select count(*)::int from public.subscription_webhook_events where ls_signature = repeat('b', 64)), 0,
  'a rejected subscription_created leaves no ledger row (full rollback, no partial data)');

-- ============================================================================
-- 10: subscription_created without checkout_intent_id fails (6B.2 — a
-- subscription_created can never grant Pro without a valid intent).
-- ============================================================================
select throws_ok($$
  select public.process_lemon_squeezy_webhook(
    repeat('b2', 64), 'subscription_created', 'subscriptions', 'ls-sub-no-intent', true,
    jsonb_build_object('household_id', '00000000-0000-0000-0000-00000000ea01',
      'ls_customer_id', 'cust-x', 'ls_subscription_id', 'ls-sub-no-intent',
      'variant_id', 'v', 'status', 'active', 'provider_updated_at', now(), 'provider_created_at', now())
  )
$$, 'MN005', null, 'subscription_created without checkout_intent_id raises MN005');

-- ============================================================================
-- 11-12: subscription_created for a non-existent household fails, no partial data.
-- ============================================================================
select throws_ok($$
  select public.process_lemon_squeezy_webhook(
    repeat('c', 64), 'subscription_created', 'subscriptions', 'ls-sub-no-hh', true,
    jsonb_build_object('household_id', '00000000-0000-0000-0000-00000000ffff',
      'checkout_intent_id', gen_random_uuid(),
      'ls_customer_id', 'cust-y', 'ls_subscription_id', 'ls-sub-no-hh',
      'variant_id', 'v', 'status', 'active', 'provider_updated_at', now(), 'provider_created_at', now())
  )
$$, null, null, 'subscription_created for a non-existent household raises');
select is(
  (select count(*)::int from public.billing_customers where ls_customer_id = 'cust-y'), 0,
  'no billing_customers row was created for the non-existent household');

-- ============================================================================
-- 13: subscription_created referencing an intent that does not exist fails.
-- ============================================================================
select throws_ok($$
  select public.process_lemon_squeezy_webhook(
    repeat('c2', 64), 'subscription_created', 'subscriptions', 'ls-sub-ghost-intent', true,
    jsonb_build_object('household_id', '00000000-0000-0000-0000-00000000ea01',
      'checkout_intent_id', gen_random_uuid(),
      'ls_customer_id', 'cust-z', 'ls_subscription_id', 'ls-sub-ghost-intent',
      'variant_id', 'variant-1', 'status', 'active', 'provider_updated_at', now(), 'provider_created_at', now())
  )
$$, 'MN005', null, 'subscription_created referencing a non-existent checkout intent raises MN005');

-- ============================================================================
-- 14: subscription_created referencing an EXPIRED (still 'ready' in status,
-- but past its own checkout_expires_at) intent fails.
-- ============================================================================
select pg_temp.seed_ready_intent('00000000-0000-0000-0000-00000000c002', '00000000-0000-0000-0000-00000000ea01', '00000000-0000-0000-0000-0000000000e1', 'variant-1', now() - interval '5 minutes');
select throws_ok($$
  select public.process_lemon_squeezy_webhook(
    repeat('c3', 64), 'subscription_created', 'subscriptions', 'ls-sub-expired-intent', true,
    jsonb_build_object('household_id', '00000000-0000-0000-0000-00000000ea01',
      'checkout_intent_id', '00000000-0000-0000-0000-00000000c002',
      'ls_customer_id', 'cust-exp', 'ls_subscription_id', 'ls-sub-expired-intent',
      'variant_id', 'variant-1', 'status', 'active', 'provider_updated_at', now(), 'provider_created_at', now())
  )
$$, 'MN005', null, 'a subscription_created whose provider_created_at is after the intent''s own checkout_expires_at raises MN005');
select pg_temp.retire_intent('00000000-0000-0000-0000-00000000c002');

-- ============================================================================
-- 15: delivery AFTER the checkout link's expiry, but the provider actually
-- created the subscription BEFORE expiry — must still be accepted. Uses
-- provider time, never the webhook's own receipt time (now()).
-- ============================================================================
-- Household C is used here specifically because it never receives a
-- successful (non-terminal) subscription from any other test in this file —
-- the webhook's own defense-in-depth check would otherwise reject a SECOND
-- subscription_created for a household that already has one active.
select pg_temp.seed_ready_intent('00000000-0000-0000-0000-00000000c003', '00000000-0000-0000-0000-00000000ea03', '00000000-0000-0000-0000-0000000000e3', 'variant-1', now() - interval '1 minute');
select is(
  public.process_lemon_squeezy_webhook(
    repeat('c4', 64), 'subscription_created', 'subscriptions', 'ls-sub-late-delivery', true,
    jsonb_build_object('household_id', '00000000-0000-0000-0000-00000000ea03',
      'checkout_intent_id', '00000000-0000-0000-0000-00000000c003',
      'ls_customer_id', 'cust-late', 'ls_subscription_id', 'ls-sub-late-delivery',
      'variant_id', 'variant-1', 'status', 'active', 'provider_updated_at', now(),
      -- provider_created_at predates the intent's checkout_expires_at (now() - 1 minute
      -- above) even though this call itself happens well after that instant.
      'provider_created_at', now() - interval '10 minutes')
  ),
  'applied', 'a late-arriving webhook whose provider_created_at predates the intent expiry is still accepted');

-- ============================================================================
-- 16: subscription_created whose checkout_intent_id belongs to a DIFFERENT
-- household is rejected (mismatch).
-- ============================================================================
select pg_temp.seed_ready_intent('00000000-0000-0000-0000-00000000c004', '00000000-0000-0000-0000-00000000ea02', '00000000-0000-0000-0000-0000000000e2');
select throws_ok($$
  select public.process_lemon_squeezy_webhook(
    repeat('c5', 64), 'subscription_created', 'subscriptions', 'ls-sub-hh-mismatch', true,
    jsonb_build_object('household_id', '00000000-0000-0000-0000-00000000ea01',
      'checkout_intent_id', '00000000-0000-0000-0000-00000000c004',
      'ls_customer_id', 'cust-mismatch', 'ls_subscription_id', 'ls-sub-hh-mismatch',
      'variant_id', 'variant-1', 'status', 'active', 'provider_updated_at', now(), 'provider_created_at', now())
  )
$$, 'MN005', null, 'a checkout_intent_id whose own household disagrees with the payload''s household_id is rejected');
select pg_temp.retire_intent('00000000-0000-0000-0000-00000000c004');

-- ============================================================================
-- 17: subscription_created whose variant disagrees with the intent's own
-- variant is rejected (mismatch).
-- ============================================================================
select pg_temp.seed_ready_intent('00000000-0000-0000-0000-00000000c005', '00000000-0000-0000-0000-00000000ea01', '00000000-0000-0000-0000-0000000000e1', 'variant-monthly-only');
select throws_ok($$
  select public.process_lemon_squeezy_webhook(
    repeat('c6', 64), 'subscription_created', 'subscriptions', 'ls-sub-variant-mismatch', true,
    jsonb_build_object('household_id', '00000000-0000-0000-0000-00000000ea01',
      'checkout_intent_id', '00000000-0000-0000-0000-00000000c005',
      'ls_customer_id', 'cust-vmismatch', 'ls_subscription_id', 'ls-sub-variant-mismatch',
      'variant_id', 'variant-annual-only', 'status', 'active', 'provider_updated_at', now(), 'provider_created_at', now())
  )
$$, 'MN005', null, 'a subscription variant_id that disagrees with the intent''s own ls_variant_id is rejected');
select pg_temp.retire_intent('00000000-0000-0000-0000-00000000c005');

-- ============================================================================
-- 18-19: anti-remap — a Lemon Squeezy customer id already linked to
-- household A cannot be claimed by household B (a valid intent for B is
-- seeded so the failure being tested is genuinely the anti-remap
-- constraint, not a missing/invalid intent).
-- ============================================================================
select pg_temp.seed_ready_intent('00000000-0000-0000-0000-00000000c006', '00000000-0000-0000-0000-00000000ea02', '00000000-0000-0000-0000-0000000000e2');
select throws_ok($$
  select public.process_lemon_squeezy_webhook(
    repeat('d', 64), 'subscription_created', 'subscriptions', 'ls-sub-remap', true,
    jsonb_build_object('household_id', '00000000-0000-0000-0000-00000000ea02',
      'checkout_intent_id', '00000000-0000-0000-0000-00000000c006',
      'ls_customer_id', 'cust-1', 'ls_subscription_id', 'ls-sub-remap',
      'variant_id', 'variant-1', 'status', 'active', 'provider_updated_at', now(), 'provider_created_at', now())
  )
$$, '23505', null, 'a customer id already linked to household A cannot be claimed by household B');
select is(
  (select status from public.billing_checkout_intents where id = '00000000-0000-0000-0000-00000000c006'),
  'ready', 'the anti-remap failure rolled back the whole call — the intent was never consumed');
select pg_temp.retire_intent('00000000-0000-0000-0000-00000000c006');

-- ============================================================================
-- 20-21: anti-remap — the same ls_subscription_id cannot be created twice
-- (even under a different, otherwise-legitimate household).
-- ============================================================================
insert into public.billing_customers (household_id, ls_customer_id)
  values ('00000000-0000-0000-0000-00000000ea02', 'cust-2');
select pg_temp.seed_ready_intent('00000000-0000-0000-0000-00000000c007', '00000000-0000-0000-0000-00000000ea02', '00000000-0000-0000-0000-0000000000e2');
select throws_ok($$
  select public.process_lemon_squeezy_webhook(
    repeat('e', 64), 'subscription_created', 'subscriptions', 'ls-sub-1', true,
    jsonb_build_object('household_id', '00000000-0000-0000-0000-00000000ea02',
      'checkout_intent_id', '00000000-0000-0000-0000-00000000c007',
      'ls_customer_id', 'cust-2', 'ls_subscription_id', 'ls-sub-1',
      'variant_id', 'variant-1', 'status', 'active', 'provider_updated_at', now(), 'provider_created_at', now())
  )
$$, '23505', null, 'ls_subscription_id ls-sub-1 cannot be created a second time under household B');
select is(
  (select status from public.billing_checkout_intents where id = '00000000-0000-0000-0000-00000000c007'),
  'ready', 'the anti-remap failure rolled back the whole call — this intent was never consumed either');
select pg_temp.retire_intent('00000000-0000-0000-0000-00000000c007');

-- ============================================================================
-- 22-23: duplicate delivery (same ls_signature) — 'duplicate', no
-- re-application, and the already-consumed intent is untouched.
-- ============================================================================
select is(
  public.process_lemon_squeezy_webhook(
    repeat('a', 64), 'subscription_created', 'subscriptions', 'ls-sub-1', true,
    jsonb_build_object('household_id', '00000000-0000-0000-0000-00000000ea01',
      'checkout_intent_id', '00000000-0000-0000-0000-00000000c001',
      'ls_customer_id', 'cust-1', 'ls_subscription_id', 'ls-sub-1', 'variant_id', 'variant-1',
      'status', 'active', 'provider_updated_at', now(), 'provider_created_at', now())
  ),
  'duplicate', 'a retried delivery with the same ls_signature returns duplicate');
select is(
  (select count(*)::int from public.subscription_webhook_events where ls_signature = repeat('a', 64)), 1,
  'exactly one ledger row exists for the original signature — no re-insert on retry');

-- ============================================================================
-- 24: a DIFFERENT delivery (new ls_signature) that references an
-- ALREADY-CONSUMED intent is rejected — an intent is consumed at most once.
-- ============================================================================
select throws_ok($$
  select public.process_lemon_squeezy_webhook(
    repeat('a2', 64), 'subscription_created', 'subscriptions', 'ls-sub-reuse-consumed', true,
    jsonb_build_object('household_id', '00000000-0000-0000-0000-00000000ea01',
      'checkout_intent_id', '00000000-0000-0000-0000-00000000c001',
      'ls_customer_id', 'cust-reuse', 'ls_subscription_id', 'ls-sub-reuse-consumed',
      'variant_id', 'variant-1', 'status', 'active', 'provider_updated_at', now(), 'provider_created_at', now())
  )
$$, 'MN005', null, 'a genuinely different delivery referencing an already-consumed intent is rejected — never consumed twice');

-- ============================================================================
-- 25-27: subscription_updated — a newer provider_updated_at applies; an
-- older one is ignored_out_of_order and never overwrites the newer state.
-- ============================================================================
select is(
  public.process_lemon_squeezy_webhook(
    repeat('f', 64), 'subscription_updated', 'subscriptions', 'ls-sub-1', true,
    jsonb_build_object('ls_customer_id', 'cust-1', 'ls_subscription_id', 'ls-sub-1',
      'variant_id', 'variant-1', 'status', 'past_due', 'provider_updated_at', now() + interval '1 hour')
  ),
  'applied', 'a newer subscription_updated applies');
select is((select status from public.subscriptions where ls_subscription_id = 'ls-sub-1'), 'past_due',
  'the newer status was written');
select is(
  public.process_lemon_squeezy_webhook(
    repeat('g', 64), 'subscription_updated', 'subscriptions', 'ls-sub-1', true,
    jsonb_build_object('ls_customer_id', 'cust-1', 'ls_subscription_id', 'ls-sub-1',
      'variant_id', 'variant-1', 'status', 'cancelled', 'provider_updated_at', now())
  ),
  'ignored_out_of_order', 'an older subscription_updated (stale provider_updated_at) is ignored');
select is((select status from public.subscriptions where ls_subscription_id = 'ls-sub-1'), 'past_due',
  'the stale update never overwrote the newer status');

-- ============================================================================
-- 28: subscription_updated for an unknown ls_subscription_id fails.
-- ============================================================================
select throws_ok($$
  select public.process_lemon_squeezy_webhook(
    repeat('h', 64), 'subscription_updated', 'subscriptions', 'ls-sub-ghost', true,
    jsonb_build_object('ls_customer_id', 'cust-1', 'ls_subscription_id', 'ls-sub-ghost',
      'variant_id', 'v', 'status', 'active', 'provider_updated_at', now())
  )
$$, null, null, 'subscription_updated for an unknown ls_subscription_id raises');

-- ============================================================================
-- 29-30: a mismatched custom_data.household_id on a follow-up event is
-- rejected — a webhook can never move a subscription between households.
-- ============================================================================
select throws_ok($$
  select public.process_lemon_squeezy_webhook(
    repeat('i', 64), 'subscription_updated', 'subscriptions', 'ls-sub-1', true,
    jsonb_build_object('household_id', '00000000-0000-0000-0000-00000000ea02',
      'ls_customer_id', 'cust-1', 'ls_subscription_id', 'ls-sub-1',
      'variant_id', 'variant-1', 'status', 'active', 'provider_updated_at', now() + interval '2 hours')
  )
$$, null, null, 'a follow-up event whose custom_data.household_id disagrees with the subscription''s own household is rejected');
select is((select household_id from public.subscriptions where ls_subscription_id = 'ls-sub-1')::text,
  '00000000-0000-0000-0000-00000000ea01', 'the subscription''s household was never moved');

-- ============================================================================
-- 31-32: subscription_cancelled / subscription_paused apply through the same
-- common handler.
-- ============================================================================
select is(
  public.process_lemon_squeezy_webhook(
    repeat('j', 64), 'subscription_cancelled', 'subscriptions', 'ls-sub-1', true,
    jsonb_build_object('ls_customer_id', 'cust-1', 'ls_subscription_id', 'ls-sub-1',
      'variant_id', 'variant-1', 'status', 'cancelled', 'ends_at', now() + interval '5 days',
      'provider_updated_at', now() + interval '3 hours')
  ),
  'applied', 'subscription_cancelled applies through the common subscription-object handler');
select is((select status from public.subscriptions where ls_subscription_id = 'ls-sub-1'), 'cancelled',
  'status reflects the cancellation');

-- ============================================================================
-- 33: a valid, signed, but unsupported event_name is recorded and ignored,
-- never touches subscriptions.
-- ============================================================================
select is(
  public.process_lemon_squeezy_webhook(
    repeat('k', 64), 'subscription_plan_changed', 'subscriptions', 'ls-sub-1', true, '{}'::jsonb
  ),
  'ignored_unsupported', 'an unsupported event_name is recorded and ignored');
select is(
  (select count(*)::int from public.subscription_webhook_events where ls_signature = repeat('k', 64)), 1,
  'the unsupported event is still recorded in the ledger (so a retry also short-circuits to duplicate)');

-- ============================================================================
-- Fresh subscription for the invoice-event scenarios. Household A's own
-- cancelled-but-still-valid ls-sub-1 (ends_at in the future) already counts
-- as a non-terminal subscription under the webhook's own defense-in-depth
-- check, so a second subscription_created for household A would now be
-- rejected (checkout_blocked_existing_subscription) — use household B
-- instead, which has never had a subscription actually created (both of its
-- anti-remap attempts above rolled back), reusing its own pre-existing
-- 'cust-2' billing_customers row and its own valid intent.
-- ============================================================================
select pg_temp.seed_ready_intent('00000000-0000-0000-0000-00000000c008', '00000000-0000-0000-0000-00000000ea02', '00000000-0000-0000-0000-0000000000e2');
select public.process_lemon_squeezy_webhook(
  repeat('l', 64), 'subscription_created', 'subscriptions', 'ls-sub-2', true,
  jsonb_build_object('household_id', '00000000-0000-0000-0000-00000000ea02',
    'checkout_intent_id', '00000000-0000-0000-0000-00000000c008',
    'ls_customer_id', 'cust-2', 'ls_subscription_id', 'ls-sub-2', 'variant_id', 'variant-1',
    'status', 'active', 'provider_updated_at', now(), 'provider_created_at', now())
);

-- ============================================================================
-- 34-36: subscription_payment_success sets the effective-payment pointer and
-- clears any standing revocation.
-- ============================================================================
update public.subscriptions
  set access_revoked_at = now(), access_revoked_reason = 'refund'
  where ls_subscription_id = 'ls-sub-2';
select is(
  public.process_lemon_squeezy_webhook(
    repeat('m', 64), 'subscription_payment_success', 'subscription-invoices', 'inv-1', true,
    jsonb_build_object('ls_subscription_id', 'ls-sub-2', 'invoice_id', 'inv-1',
      'provider_updated_at', now())
  ),
  'applied', 'subscription_payment_success applies');
select is((select access_revoked_at from public.subscriptions where ls_subscription_id = 'ls-sub-2'), null,
  'a newer accepted payment clears a standing revocation');
select is((select last_effective_payment_invoice_id from public.subscriptions where ls_subscription_id = 'ls-sub-2'),
  'inv-1', 'the effective-payment pointer was advanced to this invoice');

-- ============================================================================
-- 37: a duplicate/stale invoice event (same or older provider_updated_at)
-- for a payment is ignored_out_of_order.
-- ============================================================================
select is(
  public.process_lemon_squeezy_webhook(
    repeat('n', 64), 'subscription_payment_success', 'subscription-invoices', 'inv-1-retry', true,
    jsonb_build_object('ls_subscription_id', 'ls-sub-2', 'invoice_id', 'inv-1-retry',
      'provider_updated_at', now() - interval '1 minute')
  ),
  'ignored_out_of_order', 'a payment event older than the effective-payment pointer is ignored');

-- ============================================================================
-- 38-39: partial refund never revokes.
-- ============================================================================
select is(
  public.process_lemon_squeezy_webhook(
    repeat('o', 64), 'subscription_payment_refunded', 'subscription-invoices', 'inv-1', true,
    jsonb_build_object('ls_subscription_id', 'ls-sub-2', 'invoice_id', 'inv-1',
      'refunded', false, 'invoice_status', 'paid', 'provider_updated_at', now() + interval '1 hour')
  ),
  'ignored_partial_refund', 'a partial refund (refunded=false) never revokes');
select is((select access_revoked_at from public.subscriptions where ls_subscription_id = 'ls-sub-2'), null,
  'access was not revoked by the partial refund');

-- ============================================================================
-- 40-42: a full refund of the CURRENT invoice revokes access.
-- ============================================================================
select is(
  public.process_lemon_squeezy_webhook(
    repeat('p', 64), 'subscription_payment_refunded', 'subscription-invoices', 'inv-1', true,
    jsonb_build_object('ls_subscription_id', 'ls-sub-2', 'invoice_id', 'inv-1',
      'refunded', true, 'invoice_status', 'refunded', 'provider_updated_at', now() + interval '2 hours')
  ),
  'applied', 'a full refund of the current invoice applies');
select is((select access_revoked_reason from public.subscriptions where ls_subscription_id = 'ls-sub-2'), 'refund',
  'access_revoked_reason is set to refund, never arbitrary provider text');
select isnt((select access_revoked_at from public.subscriptions where ls_subscription_id = 'ls-sub-2'), null,
  'access_revoked_at is set');

-- ============================================================================
-- 43-44: a NEWER payment success removes the revocation and advances the
-- pointer past the refunded invoice.
-- ============================================================================
select is(
  public.process_lemon_squeezy_webhook(
    repeat('q', 64), 'subscription_payment_success', 'subscription-invoices', 'inv-2', true,
    jsonb_build_object('ls_subscription_id', 'ls-sub-2', 'invoice_id', 'inv-2',
      'provider_updated_at', now() + interval '3 hours')
  ),
  'applied', 'a later payment success removes the revocation');
select is((select access_revoked_at from public.subscriptions where ls_subscription_id = 'ls-sub-2'), null,
  'access is no longer revoked after the newer payment');

-- ============================================================================
-- 45-46: an out-of-order refund of the OLD, already-superseded invoice (inv-1)
-- arriving AFTER inv-2's success can never re-revoke.
-- ============================================================================
select is(
  public.process_lemon_squeezy_webhook(
    repeat('r', 64), 'subscription_payment_refunded', 'subscription-invoices', 'inv-1', true,
    jsonb_build_object('ls_subscription_id', 'ls-sub-2', 'invoice_id', 'inv-1',
      'refunded', true, 'invoice_status', 'refunded', 'provider_updated_at', now() + interval '2 hours 30 minutes')
  ),
  'ignored_out_of_order', 'a stale refund of an already-superseded invoice can never re-revoke a newer accepted payment');
select is((select access_revoked_at from public.subscriptions where ls_subscription_id = 'ls-sub-2'), null,
  'access remains granted — the stale refund had no effect');

-- ============================================================================
-- 47-48: subscription_payment_failed is informational only — no mutation.
-- ============================================================================
select is(
  public.process_lemon_squeezy_webhook(
    repeat('s', 64), 'subscription_payment_failed', 'subscription-invoices', 'inv-3', true,
    jsonb_build_object('ls_subscription_id', 'ls-sub-2', 'invoice_id', 'inv-3', 'provider_updated_at', now())
  ),
  'ignored_informational', 'subscription_payment_failed is recorded as informational only');
select is((select status from public.subscriptions where ls_subscription_id = 'ls-sub-2'), 'active',
  'subscription_payment_failed never mutates the subscription itself');

-- ============================================================================
-- 49: an invoice event for an unknown subscription fails, no partial data.
-- ============================================================================
select throws_ok($$
  select public.process_lemon_squeezy_webhook(
    repeat('t', 64), 'subscription_payment_success', 'subscription-invoices', 'inv-ghost', true,
    jsonb_build_object('ls_subscription_id', 'ls-sub-ghost', 'invoice_id', 'inv-ghost', 'provider_updated_at', now())
  )
$$, null, null, 'an invoice event for an unknown subscription raises — never silently creates a household mapping');

-- ============================================================================
-- 50: the ledger never stores raw body, secret, or PII — only the columns
-- the 6A.2 schema already defines (signature/event_name/resource_type/
-- resource_id/test_mode/processed_at).
-- ============================================================================
select is(
  (select array_agg(column_name order by column_name)::text from information_schema.columns
     where table_schema = 'public' and table_name = 'subscription_webhook_events'),
  '{event_name,id,ls_signature,processed_at,resource_id,resource_type,test_mode}',
  'subscription_webhook_events has exactly the 6A.2 columns — no raw body/secret/PII column exists to leak into');

-- ============================================================================
-- 51-53: a DB error inside the function rolls back everything, including the
-- ledger claim — simulated with a payload that trips a NOT NULL/type coercion
-- failure deep in the invoice branch after the claim succeeds.
-- ============================================================================
select throws_ok($$
  select public.process_lemon_squeezy_webhook(
    repeat('u', 64), 'subscription_payment_success', 'subscription-invoices', 'inv-bad', true,
    jsonb_build_object('ls_subscription_id', 'ls-sub-2', 'invoice_id', 'inv-bad', 'provider_updated_at', 'not-a-timestamp')
  )
$$, null, null, 'a malformed provider_updated_at raises rather than silently coercing');
select is(
  (select count(*)::int from public.subscription_webhook_events where ls_signature = repeat('u', 64)), 0,
  'the failed call left no ledger row — full rollback, no partial claim survives a DB error');
select is(
  (select last_effective_payment_invoice_id from public.subscriptions where ls_subscription_id = 'ls-sub-2'),
  'inv-2', 'the subscription''s own state is untouched by the failed call');

select * from finish();
rollback;
