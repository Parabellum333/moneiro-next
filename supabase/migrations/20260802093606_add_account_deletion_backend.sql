-- Etapa 7C.2b — the real, destructive account-deletion backend. Builds on
-- 7C.2a's read-only eligibility gate (get_household_entitlements(),
-- household_members) without changing either.
--
-- ===========================================================================
-- SAFE DELETE ORDER — empirically proven, not just reasoned from the FK
-- graph (see the real local test this migration's own commit documents in
-- docs/data-lifecycle.md § 7's Etapa 7C.2b entry). Four tables have a
-- direct, non-deferrable RESTRICT FK to auth.users:
--   bank_statement_imports.imported_by, receipts.created_by,
--   receipt_audit_events.actor, statement_import_profiles.created_by
-- (all four ALSO CASCADE toward households via household_id). A single
-- `auth.admin.deleteUser()` call, relying ONLY on households.created_by's
-- own CASCADE toward auth.users to reach and clear these rows
-- transitively, was tested against a real local household seeded with a
-- row in all four RESTRICT tables — it FAILED with a foreign-key
-- violation, because Postgres's RI action triggers for the several FKs
-- referencing auth.users(id) are not guaranteed to fire in an order that
-- lets the household-cascade path clear a RESTRICT-referencing row before
-- that row's own RESTRICT check runs. The SAME fixture, deleting
-- `households` FIRST (a single statement, cascading through EVERY
-- household-scoped table including all four RESTRICT-referencing ones,
-- since toward `households` they are all CASCADE, never RESTRICT) and
-- ONLY THEN calling `auth.admin.deleteUser()`, succeeded cleanly — by that
-- point zero rows anywhere reference this user via any RESTRICT FK, so
-- the auth.users deletion cannot fail on this account.
--
-- This is why `finalize_account_deletion()` below deletes ONLY the
-- household (never touches auth.users) — the Edge Function
-- (delete-account/index.ts) calls `auth.admin.deleteUser()` itself, in a
-- SEPARATE step, strictly AFTER this function has already committed.
--
-- ===========================================================================
-- ATOMICITY MODEL — an idempotent two-phase saga, not a single cross-system
-- transaction (impossible: one phase is a Postgres transaction, the other
-- an external GoTrue Admin HTTP call — no distributed transaction spans
-- both). Phase 1 (this function) is a single real Postgres transaction:
-- either the household and every row hanging off it disappears atomically,
-- or (on any failed precondition, or any error) NONE of it does — ordinary
-- Postgres transaction semantics, ADVISORY-LOCK-serialized against a
-- concurrent call for the same household. Phase 2 (auth.admin.deleteUser())
-- is naturally idempotent on GoTrue's own side (deleting an
-- already-deleted user returns 404, treated as success by the caller).
--
-- The durable "is phase 1 already done" marker is NOT a new tracking row —
-- it is the schema's own existing state: the ABSENCE of a
-- `household_members` row for this user (only reachable once the
-- household has actually been deleted). If phase 2 fails after phase 1
-- committed, a retry of the whole delete-account request detects "no
-- household for this user" and skips straight to phase 2 again — this
-- converges to a fully-deleted state under retry without ever
-- re-attempting phase 1 against an already-gone household, and without
-- needing a separate saga-state table.
--
-- ===========================================================================
-- ROLLBACK (manual):
--   drop function if exists public.finalize_account_deletion(uuid, uuid, jsonb);
--   drop function if exists public.verify_active_session(uuid, uuid);
--   drop function if exists public.purge_expired_deletion_tombstones();
--   select cron.unschedule('purge-expired-deletion-tombstones');
--   drop table if exists public.account_deletion_tombstones;
-- ===========================================================================

-- ===========================================================================
-- 1. account_deletion_tombstones — a PII-free technical record, kept at
--    most 90 days, so a Lemon Squeezy webhook that arrives after a
--    household is gone can be safely, idempotently ignored (200
--    ignored_deleted_subject) instead of erroring (which would otherwise
--    make Lemon Squeezy retry forever against a subject that no longer
--    exists locally).
--
--    Deliberately contains NO user id, household id, email, name, raw
--    Lemon Squeezy customer/subscription id, amount, or URL — only an
--    HMAC-SHA256 of the provider's own resource id, keyed by a secret
--    (MONEIRO_DELETION_TOMBSTONE_SECRET) that exists ONLY in Edge Function
--    environment variables, never in this database, never reused from
--    LEMON_SQUEEZY_WEBHOOK_SECRET. The HMAC is computed entirely in Deno
--    (crypto.subtle) — this table only ever stores the already-hashed
--    output.
-- ===========================================================================
create table public.account_deletion_tombstones (
  id uuid primary key default gen_random_uuid(),
  resource_type text not null check (resource_type in ('ls_customer', 'ls_subscription')),
  resource_id_hmac text not null check (resource_id_hmac ~ '^[0-9a-f]{64}$'),
  -- Lets a future secret rotation coexist with older tombstones instead of
  -- silently orphaning them (a rotated secret produces different HMACs for
  -- the same underlying id; this column records which secret generation
  -- produced this row, so a rotation can be handled deliberately rather
  -- than by accident).
  hash_version smallint not null default 1,
  test_mode boolean not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  constraint account_deletion_tombstones_expiry_max_90d check (expires_at <= created_at + interval '90 days'),
  constraint account_deletion_tombstones_unique unique (resource_type, resource_id_hmac, hash_version)
);
comment on table public.account_deletion_tombstones is
  'Etapa 7C.2b — PII-free, max-90-day technical record so a late Lemon Squeezy webhook for an already-deleted household is a safe no-op (200 ignored_deleted_subject), never a 500/retry. Never contains a user id, household id, email, or raw provider id — only an HMAC of the provider id, computed and keyed entirely in Edge Function code (MONEIRO_DELETION_TOMBSTONE_SECRET), never in the database.';

alter table public.account_deletion_tombstones enable row level security;
revoke all on table public.account_deletion_tombstones from anon, authenticated;
-- Deny-all policy exists only to satisfy the RLS linter (a table with RLS
-- enabled and no policy at all is otherwise flagged) — REVOKE ALL above
-- already denies every privilege before RLS is even evaluated. Nothing
-- browser-reachable ever touches this table; the webhook (service_role)
-- and the cleanup job (SECURITY DEFINER, below) are the only readers/writers.
create policy account_deletion_tombstones_no_client on public.account_deletion_tombstones
  for select to authenticated using (false);
grant select, insert on table public.account_deletion_tombstones to service_role;

-- Not a partial index (Postgres requires an IMMUTABLE predicate; now() is
-- STABLE, not IMMUTABLE) — a plain composite index still makes the
-- webhook's lookup-by-(resource_type, resource_id_hmac) fast, and the
-- table is small/short-lived (max 90 days of retained rows) regardless.
create index account_deletion_tombstones_lookup_idx
  on public.account_deletion_tombstones (resource_type, resource_id_hmac);
create index account_deletion_tombstones_expiry_idx on public.account_deletion_tombstones (expires_at);

-- ===========================================================================
-- 2. verify_active_session() — the session_id half of the re-authentication
--    contract (docs/data-lifecycle.md § 4). `auth.sessions` is GoTrue's own
--    schema, not exposed via PostgREST and not reachable by `service_role`
--    through the Data API — this SECURITY DEFINER function is the narrow,
--    single-purpose bridge: it runs with the privileges of its owner (the
--    migration role, which already has full access to `auth`), and is
--    granted EXECUTE to `service_role` only. It answers exactly one
--    question — does this session_id exist and belong to this user — never
--    exposing any other column of `auth.sessions`.
--
--    Proven empirically (not just by inspecting the FK graph) that this
--    check catches what a bare `getClaims()`/`getUser()` call on the JWT
--    does NOT: a JWT remains cryptographically valid, and getUser()/
--    getClaims() can still succeed, for a session that has already been
--    signed out (its `auth.sessions` row is deleted immediately on
--    sign-out) — this is exactly docs/data-lifecycle.md's own documented
--    risk ("a JWT can remain technically valid until its own exp"), and
--    this function is the concrete fix.
-- ===========================================================================
create or replace function public.verify_active_session(p_session_id uuid, p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_session_id is null or p_user_id is null then
    return false;
  end if;
  return exists (
    select 1 from auth.sessions s
    where s.id = p_session_id and s.user_id = p_user_id
  );
end;
$$;
comment on function public.verify_active_session(uuid, uuid) is
  'Etapa 7C.2b — the session_id half of the re-authentication contract. Returns true only if p_session_id currently exists in auth.sessions and belongs to p_user_id. Catches signed-out-but-not-yet-expired JWTs, which getUser()/getClaims() alone do not.';
revoke all on function public.verify_active_session(uuid, uuid) from public, anon, authenticated;
grant execute on function public.verify_active_session(uuid, uuid) to service_role;

-- ===========================================================================
-- 3. finalize_account_deletion() — PHASE 1 of the two-phase saga. Re-checks
--    every eligibility condition ATOMICALLY, in the same transaction as the
--    actual deletion (never trusts a caller's earlier read, per this
--    etapa's own "recheck immediately before mutation" requirement), then
--    records the caller-supplied, already-HMAC-computed tombstones and
--    deletes the household. Never touches auth.users — see this file's own
--    header comment for why that must be a separate, later step.
--
--    SECURITY DEFINER (unlike reserve_checkout_intent's SECURITY INVOKER):
--    this function calls household_plan_snapshot() directly (the
--    entitlements derivation get_household_entitlements() itself
--    delegates to), NOT get_household_entitlements() — that RPC's own
--    membership check reads auth.uid(), which is not meaningfully set for
--    a service_role-invoked call, and would always fail here. Calling
--    household_plan_snapshot() directly is safe and non-redundant: THIS
--    function has already independently verified p_user_id owns
--    p_household_id via its own explicit household_members check below,
--    so household_plan_snapshot()'s own lack of a membership check is not
--    a gap — the gate is enforced here, once, explicitly.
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

  -- Recheck 1: caller is still the owner of THIS household. A missing row
  -- (household already gone, or never existed for this user) and a
  -- non-owner row are both refused identically — this function is never
  -- the caller's own idempotency signal (the Edge Function checks that
  -- BEFORE ever calling this function again on retry; see this file's
  -- header comment).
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
  -- household_plan_snapshot() is the SAME derivation
  -- get_household_entitlements() itself delegates to (Etapa 6A.3a) — never
  -- re-implemented here.
  select * into v_plan from public.household_plan_snapshot(p_household_id);
  if v_plan.plan is null or v_plan.plan not in ('free', 'pro') then
    -- Defensive, matching Etapa 7C.2a's own eligibility handler: an
    -- unrecognized shape fails closed to NOT eligible, never silently
    -- treated as Free. household_plan_snapshot() is CHECK-constrained to
    -- only ever return 'free'/'pro' today, so this should be unreachable
    -- in practice — it exists so a future schema change can never silently
    -- turn into a wrongly-permitted deletion.
    raise exception using errcode = 'MN013', message = 'inconsistent_billing';
  end if;
  if v_plan.plan <> 'free' then
    if v_plan.status = 'cancelled' and v_plan.effective_until is not null then
      raise exception using errcode = 'MN012', message = 'grace_period';
    end if;
    raise exception using errcode = 'MN012', message = 'active_subscription';
  end if;

  -- Tombstones FIRST, in the SAME transaction as the household delete
  -- below — either both happen or (on any later error) neither does, so a
  -- tombstone can never exist for a household that, in the end, was not
  -- actually deleted (which would wrongly make a real webhook for a still-
  -- active household look like a deleted-subject no-op).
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

  -- The actual destructive step. Cascades through every household-scoped
  -- table (all 27 financial tables + the 3 household-linked billing
  -- tables — billing_customers, subscriptions, billing_checkout_intents —
  -- all ON DELETE CASCADE toward households, confirmed directly against
  -- every migration). subscription_webhook_events has no FK to households
  -- at all and is never touched — it is a permanent, household-independent
  -- ledger; the tombstone above is what keeps future events against it safe.
  delete from public.households where id = p_household_id;
end;
$$;
comment on function public.finalize_account_deletion(uuid, uuid, jsonb) is
  'Etapa 7C.2b — PHASE 1 of account deletion. Atomically rechecks owner/member-count/Free-plan, records the given pre-computed tombstones, and deletes the household (cascading every household-scoped table). Never touches auth.users — the caller (delete-account Edge Function) calls auth.admin.deleteUser() itself, strictly afterward, per the empirically-proven safe order documented at the top of this file.';
revoke all on function public.finalize_account_deletion(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.finalize_account_deletion(uuid, uuid, jsonb) to service_role;

-- ===========================================================================
-- 4. Automatic tombstone cleanup, at most 90 days after creation.
--    pg_cron confirmed available and functional against this project's
--    local Postgres 17 image (tested directly: CREATE EXTENSION, a real
--    cron.schedule()/cron.job/cron.unschedule() round trip, before writing
--    this migration) — enabled here for real, not aspirationally.
-- ===========================================================================
create extension if not exists pg_cron;

create or replace function public.purge_expired_deletion_tombstones()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.account_deletion_tombstones where expires_at <= now();
end;
$$;
comment on function public.purge_expired_deletion_tombstones() is
  'Etapa 7C.2b — physically deletes every tombstone past its own expires_at (max 90 days after creation). Scheduled daily via pg_cron below; also safe to call manually/from a test.';
revoke all on function public.purge_expired_deletion_tombstones() from public, anon, authenticated;

-- Daily at 03:00 UTC. cron.schedule() with a name that already exists
-- UPDATES that job in place (pg_cron's own documented behavior) rather
-- than creating a duplicate, so re-running this migration (e.g. via
-- `supabase db reset`) is idempotent.
select cron.schedule(
  'purge-expired-deletion-tombstones',
  '0 3 * * *',
  $$select public.purge_expired_deletion_tombstones()$$
);

-- ===========================================================================
-- 5. process_lemon_squeezy_webhook() — CREATE OR REPLACE, same signature and
--    external contract as 20260730141500 (name, params, return type, every
--    existing event's behavior unchanged). Adds exactly one new check,
--    immediately after the existing idempotency-ledger claim and BEFORE any
--    event-name routing: if this event's own payload carries a
--    customer_id_hmac/subscription_id_hmac (computed in Deno by
--    webhookHandler.ts — see that file's own diff — from
--    MONEIRO_DELETION_TOMBSTONE_SECRET, a secret this function never sees)
--    that matches a live tombstone, return 'ignored_deleted_subject'
--    immediately — before the event-name routing below would otherwise
--    `raise exception 'unknown ls_subscription_id ...'` for a subscription
--    that, after a real account deletion, genuinely no longer exists. That
--    exception is exactly what would otherwise turn every late webhook for
--    a deleted household into a permanent 500/retry loop from Lemon
--    Squeezy's side — this is the fix.
--
--    The idempotency-ledger insert stays FIRST and unconditional (a retried
--    delivery of the identical signed event is still recognized as a
--    duplicate before the tombstone check even runs) — the tombstone check
--    never weakens signature verification (already done, in Deno, before
--    this function is ever called) and can only make an OTHERWISE-erroring
--    event resolve to a safe no-op; it never changes the outcome of an
--    event whose subject still exists.
--
-- ===========================================================================
-- ROLLBACK (manual): restore process_lemon_squeezy_webhook()'s body from
-- 20260730141500_webhook_checkout_intent_binding.sql (signature unchanged,
-- only the new tombstone short-circuit block is removed).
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

  -- 1. Idempotency claim — the whole point of ls_signature being UNIQUE. A
  --    genuine retry of the identical delivery hits unique_violation here
  --    and returns immediately, before touching anything else.
  begin
    insert into public.subscription_webhook_events
      (ls_signature, event_name, resource_type, resource_id, test_mode)
    values (p_ls_signature, p_event_name, p_resource_type, p_resource_id, coalesce(p_test_mode, false));
  exception when unique_violation then
    return 'duplicate';
  end;

  -- Etapa 7C.2b — tombstone short-circuit. See this migration's own § 5
  -- header comment for exactly why this must run here: after the
  -- idempotency claim (so a retried delivery is still recognized as a
  -- duplicate first), but before ANY event-name routing (so a follow-up
  -- event for an already-deleted subscription/household never reaches the
  -- "unknown ls_subscription_id" raise below).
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
    return 'ignored_deleted_subject';
  end if;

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

      -- Etapa 6B.2 — the checkout intent this subscription must correspond
      -- to. Every precondition below is checked BEFORE any row is written,
      -- so a subscription_created without a valid intent can never grant
      -- Pro, not even partially.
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

      -- Defense in depth: reserve_checkout_intent() already refuses to
      -- start a new checkout while a non-terminal subscription exists for
      -- this household — re-verified here, atomically, in case any race
      -- outside that RPC's own advisory lock somehow let two checkouts
      -- proceed for the same household.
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

      -- Anti-remap: a household may only ever be tied to one Lemon Squeezy
      -- customer id. A different customer id for an already-linked household
      -- is rejected explicitly (clearer than letting a mismatched upsert
      -- silently no-op); a customer id already claimed by a DIFFERENT
      -- household is rejected by billing_customers' own UNIQUE(ls_customer_id)
      -- below.
      select ls_customer_id into v_existing_customer
      from public.billing_customers where household_id = v_payload_household
      for update;
      if found and v_existing_customer is distinct from v_ls_customer_id then
        raise exception 'process_lemon_squeezy_webhook: household % is already linked to a different Lemon Squeezy customer', v_payload_household;
      elsif not found then
        insert into public.billing_customers (household_id, ls_customer_id)
        values (v_payload_household, v_ls_customer_id);
      end if;

      -- ls_subscription_id's own UNIQUE constraint rejects a subscription id
      -- that already exists (under this household or any other) — a real
      -- subscription_created is only ever delivered once per new subscription.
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

      -- Consume the intent in the SAME transaction as the subscription
      -- insert above — either both happen or, on any later failure in this
      -- function, neither does.
      update public.billing_checkout_intents set
        status = 'consumed',
        consumed_at = now(),
        checkout_url = null
      where id = v_checkout_intent_id;

      return 'applied';
    end if;

    -- Follow-up subscription-object events: resolve the household from the
    -- EXISTING subscription row — never from the payload. household_id is
    -- immutable on this table (guard_subscription_household_immutable(),
    -- 6A.2), so even a malicious/buggy UPDATE below could never move it.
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

    -- Out-of-order: never let an older provider_updated_at overwrite a newer one.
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

    -- A newer accepted payment always clears any standing revocation and
    -- advances the effective-payment pointer, regardless of whether one was
    -- actually set — a still-later, out-of-order refund of an older invoice
    -- can then never re-revoke past this point (checked in the refund branch
    -- below).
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

    -- Only a FULL refund is even a candidate for revocation — a partial
    -- refund (refunded=false, or a non-'refunded' invoice status) is logged
    -- via the ledger claim above only; it never touches subscriptions.
    if not (v_refunded or v_invoice_status = 'refunded') then
      return 'ignored_partial_refund';
    end if;

    perform pg_advisory_xact_lock(hashtext(v_existing_sub.household_id::text), hashtext('lemon_squeezy_webhook'));

    -- The invariant this migration adds columns for: a refund only revokes
    -- when its own invoice is not older than the most recent effective
    -- payment already accepted for this subscription.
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
    -- Informative only (per 6B.1 scope) — the ledger claim above is the
    -- entire effect. Pro/Free stays determined by the subscription object
    -- (status/access_revoked_at) and household_plan_snapshot(), never by this.
    return 'ignored_informational';

  else
    return 'ignored_unsupported';
  end if;
end;
$$;
comment on function public.process_lemon_squeezy_webhook(text, text, text, text, boolean, jsonb) is
  'Etapa 6B.1/6B.2/7C.2b. Idempotent (ls_signature UNIQUE), advisory-lock-serialized per household, and — as of 7C.2b — tombstone-aware: a webhook whose customer/subscription id (hashed, never raw) matches a live account-deletion tombstone is safely ignored (200 ignored_deleted_subject) before it can ever raise on a since-deleted subject.';
