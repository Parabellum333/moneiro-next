-- Etapa 7C.2b.1 — hardens two gaps found in 7C.2b's own real deletion saga,
-- before any UI is built on top of it.
--
-- ===========================================================================
-- GAP 1: the tombstone lookup ran AFTER the idempotency-ledger claim.
-- Confirmed directly in 20260802093606's own process_lemon_squeezy_webhook()
-- body: the `insert into subscription_webhook_events (...)` claim was
-- unconditional, step 1; the tombstone short-circuit was step "1.5", after
-- it. This meant a webhook for an already-deleted subject still left a real
-- row in subscription_webhook_events — the raw `resource_id` and
-- `ls_signature` the provider sent — even though the whole point of a
-- tombstone is that nothing about that now-deleted subject should be
-- persisted going forward. Fixed below: the tombstone lookup is now the
-- FIRST thing this function does after its own null-argument guard —
-- strictly before the ledger insert. Signature verification is unaffected
-- (it already happens in Deno, in webhookHandler.ts, before this RPC is
-- ever called at all) — a bad signature still 401s before this function
-- runs, let alone before the tombstone check inside it.
--
-- One accepted consequence, explicitly sanctioned by this etapa's own
-- instructions: a tombstoned subject's webhook deliveries are no longer
-- deduplicated via the ledger (nothing is ever written for them), so N
-- retried deliveries of the same tombstoned event each independently
-- return 200 ignored_deleted_subject. This is correct, not a regression —
-- the operation is read-only and idempotent by definition (checking a
-- tombstone and returning early has no side effect to deduplicate).
--
-- ===========================================================================
-- GAP 2: delete-account's Phase-2 retry was detected ONLY by the absence of
-- a household_members row for the caller. That is not a durable, explicit,
-- unambiguous signal — it is also exactly what a genuinely broken/
-- inconsistent account (never mind how) would look like, and the original
-- code could not tell the two apart. Fixed below: `finalize_account_
-- deletion()` now also inserts a durable `account_deletion_operations`
-- marker row, in the SAME transaction as the household delete — the marker
-- can only exist if Phase 1 actually committed. delete-account (see its own
-- diff) now checks for this marker explicitly: present -> this is a
-- legitimate retry, skip Phase 1, attempt only Phase 2; absent AND no
-- household membership either -> fail closed with a distinct reason code
-- (`inconsistent_deletion_state`), never guessed as "must be a retry".
-- Deleting the auth user (Phase 2, success) cascades this marker away
-- automatically (`user_id references auth.users(id) on delete cascade`) —
-- no explicit cleanup step needed, and it can never outlive the account it
-- describes.
--
-- ===========================================================================
-- ROLLBACK (manual):
--   -- restore process_lemon_squeezy_webhook() and finalize_account_deletion()
--   -- bodies from 20260802093606_add_account_deletion_backend.sql;
--   drop table if exists public.account_deletion_operations;
-- ===========================================================================

-- ===========================================================================
-- 1. account_deletion_operations — the durable "Phase 1 committed" marker.
--    Deliberately minimal: no email, no household_id (not needed once
--    Phase 1 has already deleted the household — there is nothing left to
--    scope by), no Lemon Squeezy id, no financial data, no payload, no
--    password/token/session id. Exists ONLY to answer one question,
--    unambiguously: "did Phase 1 already commit for this exact user?".
-- ===========================================================================
create table public.account_deletion_operations (
  user_id uuid primary key references auth.users (id) on delete cascade,
  operation_id uuid not null default gen_random_uuid(),
  -- A real column, not a comment-only convention: constrained to the one
  -- value this etapa needs. A future etapa that needs more granularity
  -- (e.g. a 'phase2_failed' state) can widen this CHECK then — not
  -- speculatively built out now.
  state text not null default 'prepared' check (state = 'prepared'),
  prepared_at timestamptz not null default now(),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  -- A short, fixed code only — never a raw exception message (matches this
  -- codebase's own "never PII/raw errors at rest" convention).
  last_error_code text check (last_error_code is null or char_length(last_error_code) <= 64),
  constraint account_deletion_operations_operation_id_unique unique (operation_id)
);
comment on table public.account_deletion_operations is
  'Etapa 7C.2b.1 — the durable marker proving finalize_account_deletion() (Phase 1) already committed for user_id. Inserted in the SAME transaction as the household delete, so its mere existence is proof Phase 1 succeeded — never a guess from the absence of other data. Cascade-deleted automatically when the user is actually deleted (Phase 2 success); never outlives the account it describes.';

alter table public.account_deletion_operations enable row level security;
revoke all on table public.account_deletion_operations from anon, authenticated;
-- Deny-all policy exists only to satisfy the RLS linter — REVOKE ALL above
-- already denies every privilege before RLS is even evaluated. Nothing
-- browser-reachable ever touches this table.
create policy account_deletion_operations_no_client on public.account_deletion_operations
  for select to authenticated using (false);
grant select, insert, update on table public.account_deletion_operations to service_role;

-- record_deletion_attempt_failure() — the one write path for
-- attempt_count/last_error_code, so the increment is atomic (supabase-js's
-- plain .update() cannot express "attempt_count = attempt_count + 1" as a
-- literal value). Best-effort observability only, called by delete-account
-- after a Phase 2 failure — never allowed to change the outer request's
-- own 500 response (see deleteAccountHandler.ts's own deps doc comment).
-- A no-op (zero rows affected) if the marker is already gone (e.g. a
-- concurrent successful deleteUser() already cascaded it away) — never an
-- error in that case, since the failure being recorded is already moot.
create or replace function public.record_deletion_attempt_failure(p_user_id uuid, p_error_code text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.account_deletion_operations
  set attempt_count = attempt_count + 1,
      last_error_code = left(p_error_code, 64)
  where user_id = p_user_id;
end;
$$;
comment on function public.record_deletion_attempt_failure(uuid, text) is
  'Etapa 7C.2b.1 — best-effort telemetry only: atomically increments attempt_count and records a short, fixed last_error_code (never a raw message) for a Phase 2 failure. A no-op if the marker no longer exists.';
revoke all on function public.record_deletion_attempt_failure(uuid, text) from public, anon, authenticated;
grant execute on function public.record_deletion_attempt_failure(uuid, text) to service_role;

-- ===========================================================================
-- 2. finalize_account_deletion() — CREATE OR REPLACE, same signature and
--    same three rechecks as 20260802093606. The only change: inserts the
--    account_deletion_operations marker, in the same transaction, right
--    before the household delete — so the marker exists if and only if
--    Phase 1 actually committed.
-- ===========================================================================
create or replace function public.finalize_account_deletion(
  p_household_id uuid,
  p_user_id uuid,
  p_tombstones jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_member_count integer;
  v_plan record;
  v_tombstone jsonb;
begin
  if p_household_id is null or p_user_id is null then
    raise exception 'finalize_account_deletion: p_household_id and p_user_id are required';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_household_id::text), hashtext('account_deletion'));

  -- Recheck 1: caller is still the owner of THIS household.
  select role into v_role
  from public.household_members
  where household_id = p_household_id and user_id = p_user_id;
  if v_role is null or v_role <> 'owner' then
    raise exception using errcode = 'MN010', message = 'not_owner';
  end if;

  -- Recheck 2: still exactly one member.
  select count(*) into v_member_count
  from public.household_members
  where household_id = p_household_id;
  if v_member_count <> 1 then
    raise exception using errcode = 'MN011', message = 'multiple_members';
  end if;

  -- Recheck 3: still Free, with no current or grace-period Pro access.
  select * into v_plan from public.household_plan_snapshot(p_household_id);
  if v_plan.plan is null or v_plan.plan not in ('free', 'pro') then
    raise exception using errcode = 'MN013', message = 'inconsistent_billing';
  end if;
  if v_plan.plan <> 'free' then
    if v_plan.status = 'cancelled' and v_plan.effective_until is not null then
      raise exception using errcode = 'MN012', message = 'grace_period';
    end if;
    raise exception using errcode = 'MN012', message = 'active_subscription';
  end if;

  -- Tombstones, in the SAME transaction as the marker and the household
  -- delete below — either all three happen or (any later error) none do.
  if p_tombstones is not null then
    for v_tombstone in select * from jsonb_array_elements(p_tombstones)
    loop
      insert into public.account_deletion_tombstones (resource_type, resource_id_hmac, test_mode, expires_at)
      values (
        v_tombstone ->> 'resource_type',
        v_tombstone ->> 'resource_id_hmac',
        coalesce((v_tombstone ->> 'test_mode')::boolean, false),
        now() + interval '90 days'
      )
      on conflict (resource_type, resource_id_hmac, hash_version) do nothing;
    end loop;
  end if;

  -- Etapa 7C.2b.1 — the durable "Phase 1 committed" marker. ON CONFLICT DO
  -- NOTHING is defensive only: under this function's own orchestration
  -- (delete-account never calls this a second time once a marker exists —
  -- see deleteAccountHandler.ts's own diff) a conflict here should be
  -- structurally unreachable, since the owner-recheck above would already
  -- have failed once the household is gone. If it were ever hit anyway,
  -- silently keeping the original marker is the safe choice — never resets
  -- attempt_count/last_error_code an operator may be relying on.
  insert into public.account_deletion_operations (user_id)
  values (p_user_id)
  on conflict (user_id) do nothing;

  -- The actual destructive step. Cascades through every household-scoped
  -- table — unchanged from 20260802093606.
  delete from public.households where id = p_household_id;
end;
$$;
comment on function public.finalize_account_deletion(uuid, uuid, jsonb) is
  'Etapa 7C.2b/7C.2b.1 — PHASE 1 of account deletion. Atomically rechecks owner/member-count/Free-plan, records the given pre-computed tombstones, inserts the durable account_deletion_operations marker, and deletes the household. Never touches auth.users — the caller calls auth.admin.deleteUser() itself, strictly afterward.';
revoke all on function public.finalize_account_deletion(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.finalize_account_deletion(uuid, uuid, jsonb) to service_role;

-- ===========================================================================
-- 3. process_lemon_squeezy_webhook() — CREATE OR REPLACE, same signature
--    and external contract as 20260802093606. The only change: the
--    tombstone lookup now runs FIRST (right after the null-argument
--    guard), strictly BEFORE the idempotency-ledger claim — see this
--    file's own header comment for exactly why.
-- ===========================================================================
create or replace function public.process_lemon_squeezy_webhook(
  p_ls_signature text,
  p_event_name text,
  p_resource_type text,
  p_resource_id text,
  p_test_mode boolean,
  p_payload jsonb
)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_household_id uuid;
  v_ls_customer_id text;
  v_ls_subscription_id text;
  v_existing_customer text;
  v_existing_sub record;
  v_payload_household uuid;
  v_invoice_id text;
  v_refunded boolean;
  v_invoice_status text;
  v_provider_updated_at timestamptz;
  v_provider_created_at timestamptz;
  v_variant_id text;
  v_checkout_intent_id uuid;
  v_intent record;
  v_conflicting_sub record;
  v_non_terminal boolean;
  v_customer_id_hmac text;
  v_subscription_id_hmac text;
begin
  if p_ls_signature is null or p_event_name is null or p_resource_type is null or p_resource_id is null then
    raise exception 'process_lemon_squeezy_webhook: ls_signature/event_name/resource_type/resource_id are required';
  end if;

  -- Etapa 7C.2b.1 — tombstone short-circuit, now FIRST: strictly before the
  -- idempotency-ledger claim below, so a tombstoned subject's raw
  -- resource_id/ls_signature are never written anywhere, ever. Signature
  -- verification is unaffected — it already happened in Deno, before this
  -- function was ever called (webhookHandler.ts's own verifySignature, over
  -- the raw body, before any parsing) — a badly-signed request never
  -- reaches this RPC at all, let alone this check.
  v_customer_id_hmac := p_payload ->> 'customer_id_hmac';
  v_subscription_id_hmac := p_payload ->> 'subscription_id_hmac';
  if (v_customer_id_hmac is not null and exists (
        select 1 from public.account_deletion_tombstones
        where resource_type = 'ls_customer'
          and resource_id_hmac = v_customer_id_hmac
          and test_mode = coalesce(p_test_mode, false)
          and expires_at > now()
      ))
     or (v_subscription_id_hmac is not null and exists (
        select 1 from public.account_deletion_tombstones
        where resource_type = 'ls_subscription'
          and resource_id_hmac = v_subscription_id_hmac
          and test_mode = coalesce(p_test_mode, false)
          and expires_at > now()
      ))
  then
    -- Zero ledger claim, zero raw resource_id/ls_signature ever persisted
    -- for this event. A retried delivery of the identical tombstoned event
    -- simply repeats this same check and returns 200 again — read-only,
    -- idempotent by definition, deliberately never deduplicated via the
    -- ledger (there is nothing to deduplicate: no mutation ever happens).
    return 'ignored_deleted_subject';
  end if;

  -- 1. Idempotency claim — the whole point of ls_signature being UNIQUE. A
  --    genuine retry of the identical delivery hits unique_violation here
  --    and returns immediately, before touching anything else. Only
  --    reached for a NON-tombstoned subject.
  begin
    insert into public.subscription_webhook_events
      (ls_signature, event_name, resource_type, resource_id, test_mode)
    values (p_ls_signature, p_event_name, p_resource_type, p_resource_id, coalesce(p_test_mode, false));
  exception when unique_violation then
    return 'duplicate';
  end;

  -- 2. Route. Every branch below either applies its effect or raises — never
  --    silently returns 'applied' without having actually validated its own
  --    preconditions, and never leaves the ledger claim above as the only
  --    trace of a rejected event (a raise here rolls back the claim too).
  if p_event_name in (
    'subscription_created', 'subscription_updated', 'subscription_cancelled',
    'subscription_resumed', 'subscription_expired', 'subscription_paused', 'subscription_unpaused'
  ) then
    v_ls_customer_id := p_payload ->> 'ls_customer_id';
    v_ls_subscription_id := p_payload ->> 'ls_subscription_id';
    v_variant_id := p_payload ->> 'variant_id';
    v_provider_updated_at := (p_payload ->> 'provider_updated_at')::timestamptz;
    if v_ls_customer_id is null or v_ls_subscription_id is null or v_provider_updated_at is null then
      raise exception 'process_lemon_squeezy_webhook: subscription-object payload missing required fields';
    end if;

    if p_event_name = 'subscription_created' then
      v_payload_household := (p_payload ->> 'household_id')::uuid;
      v_checkout_intent_id := (p_payload ->> 'checkout_intent_id')::uuid;
      v_provider_created_at := (p_payload ->> 'provider_created_at')::timestamptz;
      if v_payload_household is null then
        raise exception 'process_lemon_squeezy_webhook: subscription_created requires custom_data.household_id';
      end if;
      if v_checkout_intent_id is null then
        raise exception using
          errcode = 'MN005',
          message = 'subscription_created_missing_checkout_intent';
      end if;
      if v_provider_created_at is null then
        raise exception 'process_lemon_squeezy_webhook: subscription_created requires provider_created_at';
      end if;

      perform pg_advisory_xact_lock(hashtext(v_payload_household::text), hashtext('lemon_squeezy_webhook'));

      if not exists (select 1 from public.households h where h.id = v_payload_household) then
        raise exception 'process_lemon_squeezy_webhook: household % does not exist', v_payload_household;
      end if;

      select * into v_intent from public.billing_checkout_intents where id = v_checkout_intent_id for update;
      if not found then
        raise exception using errcode = 'MN005', message = 'checkout_intent_not_found';
      end if;
      if v_intent.status <> 'ready' then
        raise exception using errcode = 'MN005', message = 'checkout_intent_not_ready';
      end if;
      if v_intent.household_id is distinct from v_payload_household then
        raise exception using errcode = 'MN005', message = 'checkout_intent_household_mismatch';
      end if;
      if v_intent.ls_variant_id is distinct from v_variant_id then
        raise exception using errcode = 'MN005', message = 'checkout_intent_variant_mismatch';
      end if;
      if v_intent.checkout_expires_at is null or v_provider_created_at > v_intent.checkout_expires_at then
        raise exception using errcode = 'MN005', message = 'checkout_intent_expired';
      end if;

      select s.status, s.pause_mode, s.ends_at into v_conflicting_sub
      from public.subscriptions s
      where s.household_id = v_payload_household
      order by s.provider_updated_at desc
      limit 1;
      if found then
        v_non_terminal :=
          v_conflicting_sub.status in ('active', 'on_trial', 'past_due')
          or (v_conflicting_sub.status = 'paused' and v_conflicting_sub.pause_mode = 'free')
          or (v_conflicting_sub.status = 'cancelled' and v_conflicting_sub.ends_at is not null and now() < v_conflicting_sub.ends_at);
        if v_non_terminal then
          raise exception using errcode = 'MN003', message = 'checkout_blocked_existing_subscription';
        end if;
      end if;

      select ls_customer_id into v_existing_customer
      from public.billing_customers where household_id = v_payload_household
      for update;
      if found and v_existing_customer is distinct from v_ls_customer_id then
        raise exception 'process_lemon_squeezy_webhook: household % is already linked to a different Lemon Squeezy customer', v_payload_household;
      elsif not found then
        insert into public.billing_customers (household_id, ls_customer_id)
        values (v_payload_household, v_ls_customer_id);
      end if;

      insert into public.subscriptions (
        household_id, ls_customer_id, ls_subscription_id, variant_id, status, pause_mode,
        test_mode, renews_at, ends_at, trial_ends_at, provider_updated_at
      ) values (
        v_payload_household, v_ls_customer_id, v_ls_subscription_id,
        v_variant_id, p_payload ->> 'status', p_payload ->> 'pause_mode',
        coalesce(p_test_mode, false),
        (p_payload ->> 'renews_at')::timestamptz, (p_payload ->> 'ends_at')::timestamptz,
        (p_payload ->> 'trial_ends_at')::timestamptz, v_provider_updated_at
      );

      update public.billing_checkout_intents set
        status = 'consumed',
        consumed_at = now(),
        checkout_url = null
      where id = v_checkout_intent_id;

      return 'applied';
    end if;

    select * into v_existing_sub
    from public.subscriptions where ls_subscription_id = v_ls_subscription_id
    for update;
    if not found then
      raise exception 'process_lemon_squeezy_webhook: unknown ls_subscription_id % for event %', v_ls_subscription_id, p_event_name;
    end if;

    v_payload_household := nullif(p_payload ->> 'household_id', '')::uuid;
    if v_payload_household is not null and v_payload_household is distinct from v_existing_sub.household_id then
      raise exception 'process_lemon_squeezy_webhook: custom_data.household_id does not match the subscription''s own household';
    end if;

    perform pg_advisory_xact_lock(hashtext(v_existing_sub.household_id::text), hashtext('lemon_squeezy_webhook'));

    if v_provider_updated_at <= v_existing_sub.provider_updated_at then
      return 'ignored_out_of_order';
    end if;

    update public.subscriptions set
      status = p_payload ->> 'status',
      pause_mode = p_payload ->> 'pause_mode',
      renews_at = (p_payload ->> 'renews_at')::timestamptz,
      ends_at = (p_payload ->> 'ends_at')::timestamptz,
      trial_ends_at = (p_payload ->> 'trial_ends_at')::timestamptz,
      provider_updated_at = v_provider_updated_at,
      updated_at = now()
    where id = v_existing_sub.id;
    return 'applied';

  elsif p_event_name in ('subscription_payment_success', 'subscription_payment_recovered') then
    v_ls_subscription_id := p_payload ->> 'ls_subscription_id';
    v_invoice_id := p_payload ->> 'invoice_id';
    v_provider_updated_at := (p_payload ->> 'provider_updated_at')::timestamptz;
    if v_ls_subscription_id is null or v_invoice_id is null or v_provider_updated_at is null then
      raise exception 'process_lemon_squeezy_webhook: invoice payload missing required fields';
    end if;

    select * into v_existing_sub
    from public.subscriptions where ls_subscription_id = v_ls_subscription_id
    for update;
    if not found then
      raise exception 'process_lemon_squeezy_webhook: unknown ls_subscription_id % for event %', v_ls_subscription_id, p_event_name;
    end if;

    v_payload_household := nullif(p_payload ->> 'household_id', '')::uuid;
    if v_payload_household is not null and v_payload_household is distinct from v_existing_sub.household_id then
      raise exception 'process_lemon_squeezy_webhook: custom_data.household_id does not match the subscription''s own household';
    end if;

    perform pg_advisory_xact_lock(hashtext(v_existing_sub.household_id::text), hashtext('lemon_squeezy_webhook'));

    if v_existing_sub.last_effective_payment_at is not null
       and v_provider_updated_at <= v_existing_sub.last_effective_payment_at then
      return 'ignored_out_of_order';
    end if;

    update public.subscriptions set
      access_revoked_at = null,
      access_revoked_reason = null,
      last_effective_payment_invoice_id = v_invoice_id,
      last_effective_payment_at = v_provider_updated_at,
      updated_at = now()
    where id = v_existing_sub.id;
    return 'applied';

  elsif p_event_name = 'subscription_payment_refunded' then
    v_ls_subscription_id := p_payload ->> 'ls_subscription_id';
    v_invoice_id := p_payload ->> 'invoice_id';
    v_provider_updated_at := (p_payload ->> 'provider_updated_at')::timestamptz;
    v_refunded := coalesce((p_payload ->> 'refunded')::boolean, false);
    v_invoice_status := p_payload ->> 'invoice_status';
    if v_ls_subscription_id is null or v_invoice_id is null or v_provider_updated_at is null then
      raise exception 'process_lemon_squeezy_webhook: invoice payload missing required fields';
    end if;

    select * into v_existing_sub
    from public.subscriptions where ls_subscription_id = v_ls_subscription_id
    for update;
    if not found then
      raise exception 'process_lemon_squeezy_webhook: unknown ls_subscription_id % for event %', v_ls_subscription_id, p_event_name;
    end if;

    v_payload_household := nullif(p_payload ->> 'household_id', '')::uuid;
    if v_payload_household is not null and v_payload_household is distinct from v_existing_sub.household_id then
      raise exception 'process_lemon_squeezy_webhook: custom_data.household_id does not match the subscription''s own household';
    end if;

    if not (v_refunded or v_invoice_status = 'refunded') then
      return 'ignored_partial_refund';
    end if;

    perform pg_advisory_xact_lock(hashtext(v_existing_sub.household_id::text), hashtext('lemon_squeezy_webhook'));

    if v_existing_sub.last_effective_payment_at is not null
       and v_provider_updated_at < v_existing_sub.last_effective_payment_at then
      return 'ignored_out_of_order';
    end if;

    update public.subscriptions set
      access_revoked_at = now(),
      access_revoked_reason = 'refund',
      updated_at = now()
    where id = v_existing_sub.id;
    return 'applied';

  elsif p_event_name = 'subscription_payment_failed' then
    return 'ignored_informational';

  else
    return 'ignored_unsupported';
  end if;
end;
$$;
comment on function public.process_lemon_squeezy_webhook(text, text, text, text, boolean, jsonb) is
  'Etapa 6B.1/6B.2/7C.2b/7C.2b.1. Idempotent (ls_signature UNIQUE), advisory-lock-serialized per household, and tombstone-aware: the tombstone lookup now runs FIRST, strictly before the idempotency-ledger claim, so a tombstoned subject''s raw resource_id/ls_signature are never persisted anywhere. Signature verification (Deno, before this function is ever called) is completely unaffected.';
