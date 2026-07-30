-- Etapa 6B.2 — checkout intents: the one new table this stage is approved to
-- add (billing_checkout_intents). Prevents duplicate checkouts, proves a
-- subscription_created webhook corresponds to a checkout this app itself
-- created for the right household/variant/owner, and gives every checkout a
-- server-owned expiry — all local, all still synthetic (no real Lemon
-- Squeezy API key, product, or variant id anywhere in this migration).
--
-- Design summary (see docs/billing-architecture.md for the full contract):
--   * SECURITY INVOKER throughout, same convention as process_lemon_squeezy_
--     webhook() (6B.1) and consume_fx_provider_quota() — every RPC here is
--     callable only by service_role, which already bypasses RLS and holds
--     its own explicit table grants (below); no client role can reach any
--     of them.
--   * A transaction-scoped advisory lock keyed by household_id serializes
--     every reserve_checkout_intent() call for the same household — the
--     same pattern the six 6A.3a enforcement triggers and the 6B.1 webhook
--     RPC already use. Combined with the partial unique index below (belt
--     and suspenders — a real DB-level invariant, not just an RPC-level
--     check), a household can never end up with two simultaneously "live"
--     (creating/ready) intents even under real concurrency.
--   * Lease-based recovery: a 'creating' row carries lease_expires_at (short
--     — see LEASE_SECONDS below). A second caller that finds a live lease
--     is told to wait; once the lease has actually expired without ever
--     reaching 'ready', a later caller safely reclaims the SAME row in
--     place (UPDATE, not a second INSERT) rather than leaving an orphaned
--     row behind.
--   * checkout_url is a capability secret: nulled out the instant an intent
--     is no longer 'ready' (consumed or expired) — a completed/expired
--     checkout can never be fetched back out of this table by anyone.
--
-- ===========================================================================
-- ROLLBACK (manual, in reverse order):
--
--   drop function if exists public.get_ready_checkout_intent(uuid);
--   drop function if exists public.fail_checkout_intent(uuid, text);
--   drop function if exists public.finalize_checkout_intent(uuid, text, text, timestamptz);
--   drop function if exists public.reserve_checkout_intent(uuid, uuid, text, text);
--   drop table if exists public.billing_checkout_intents;
-- ===========================================================================

-- ===========================================================================
-- 1. billing_checkout_intents
-- ===========================================================================
create table public.billing_checkout_intents (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  requested_by uuid not null references auth.users (id) on delete cascade,
  billing_period text not null check (billing_period in ('monthly', 'annual')),
  ls_variant_id text not null check (ls_variant_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  status text not null check (status in ('creating', 'ready', 'consumed', 'expired', 'failed')),
  ls_checkout_id text,
  checkout_url text,
  checkout_expires_at timestamptz,
  lease_expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  consumed_at timestamptz,
  -- Sanitized, fixed-vocabulary error codes only — never raw provider text
  -- (matches the 6A.3a/6B.1 convention of never storing arbitrary text from
  -- an external system).
  error_code text check (error_code is null or error_code ~ '^[a-z_]{1,64}$'),
  constraint billing_checkout_intents_ls_checkout_id_unique unique (ls_checkout_id),
  constraint billing_checkout_intents_ls_checkout_id_fmt
    check (ls_checkout_id is null or ls_checkout_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  -- consumed_at is set if and only if status = 'consumed'.
  constraint billing_checkout_intents_consumed_consistency
    check ((status = 'consumed') = (consumed_at is not null)),
  -- checkout_url only ever exists while the intent is genuinely 'ready' —
  -- nulled the instant it stops being retrievable (consumed/expired/failed/
  -- still creating).
  constraint billing_checkout_intents_url_only_when_ready
    check (checkout_url is null or status = 'ready')
);
comment on table public.billing_checkout_intents is
  'Etapa 6B.2 — one row per checkout attempt (household-scoped). Prevents duplicate Lemon Squeezy checkouts, proves a subscription_created webhook corresponds to a checkout this app created, and gives every checkout a server-owned 30-minute expiry. checkout_url is a capability secret — nulled outside status=''ready''. Written only by service_role via reserve/finalize/fail_checkout_intent().';
comment on column public.billing_checkout_intents.requested_by is
  'The user who requested this checkout — verified to be the household owner by checkout-create at request time; the webhook trusts that check happened once, at creation, and never re-derives role from this column.';
comment on column public.billing_checkout_intents.checkout_url is
  'The hosted Lemon Squeezy checkout URL — a capability secret. Never logged, never cached beyond this row, nulled the moment status leaves ''ready''.';
comment on column public.billing_checkout_intents.lease_expires_at is
  'Short-lived claim while status=''creating'' — lets a concurrent caller detect an in-flight reservation vs. a genuinely abandoned one (e.g. the Edge Function crashed mid-request) that is safe to reclaim.';
comment on column public.billing_checkout_intents.error_code is
  'A fixed, sanitized vocabulary only (matches ^[a-z_]+$) — never raw Lemon Squeezy response text or an exception message.';

-- One "live" (creating or ready) intent per household, enforced at the DB
-- level independent of the RPC's own advisory-lock discipline.
create unique index billing_checkout_intents_one_live_per_household
  on public.billing_checkout_intents (household_id)
  where status in ('creating', 'ready');

create index billing_checkout_intents_household_status_idx
  on public.billing_checkout_intents (household_id, status);
create index billing_checkout_intents_expiry_idx
  on public.billing_checkout_intents (checkout_expires_at)
  where status = 'ready';
create index billing_checkout_intents_lease_idx
  on public.billing_checkout_intents (lease_expires_at)
  where status = 'creating';

create or replace function public.billing_checkout_intents_set_updated_at()
  returns trigger
  language plpgsql
  security invoker
  set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.billing_checkout_intents_set_updated_at() from public, anon, authenticated;
create trigger billing_checkout_intents_set_updated_at
  before update on public.billing_checkout_intents
  for each row execute function public.billing_checkout_intents_set_updated_at();

revoke all on table public.billing_checkout_intents from anon, authenticated;
alter table public.billing_checkout_intents enable row level security;
-- Deny-all policy exists only to satisfy the RLS linter — REVOKE ALL above
-- already denies every privilege before RLS is even evaluated. No client
-- role (including authenticated, the household owner's own session) ever
-- reads this table directly; a checkout URL is only ever handed back by the
-- checkout-create Edge Function's own HTTP response, once, at creation time.
create policy billing_checkout_intents_no_client on public.billing_checkout_intents
  for select to authenticated using (false);
grant select, insert, update on table public.billing_checkout_intents to service_role;

-- ===========================================================================
-- 2. reserve_checkout_intent — the one entrypoint checkout-create calls
--    before ever contacting Lemon Squeezy. Returns an outcome the Edge
--    Function branches on; only 'claimed_creating' means "you personally
--    now own the right to POST /checkouts for this household".
--
--    Outcomes:
--      'reuse_ready'                    — an existing, unexpired, same-
--                                          period/variant 'ready' intent is
--                                          returned as-is (checkout_url set).
--      'claimed_creating'                — a fresh (or reclaimed-from-a-
--                                          dead-lease) 'creating' row is now
--                                          owned by this caller.
--      'wait_in_progress'                — a different, still-live lease is
--                                          in flight; retry shortly (lease_
--                                          expires_at tells the caller when).
--      'blocked_existing_subscription'   — the household already has a
--                                          non-terminal subscription
--                                          (active/on_trial/past_due/paused-
--                                          free/cancelled-still-valid) —
--                                          manage it via the portal instead.
--      'blocked_period_conflict'         — an unexpired 'ready' intent
--                                          exists for a DIFFERENT billing
--                                          period/variant; wait for it to
--                                          expire (no cancel path exists).
-- ===========================================================================
create or replace function public.reserve_checkout_intent(
  p_household_id uuid,
  p_requested_by uuid,
  p_billing_period text,
  p_ls_variant_id text,
  p_lease_seconds integer default 20
)
returns table (intent_id uuid, outcome text, checkout_url text, checkout_expires_at timestamptz, lease_expires_at timestamptz)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_existing record;
  v_sub record;
  v_non_terminal boolean;
  v_new_id uuid;
begin
  if p_household_id is null or p_requested_by is null then
    raise exception 'reserve_checkout_intent: household_id and requested_by are required';
  end if;
  if p_billing_period not in ('monthly', 'annual') then
    raise exception 'reserve_checkout_intent: invalid billing_period';
  end if;
  if p_ls_variant_id is null or p_ls_variant_id = '' then
    raise exception 'reserve_checkout_intent: ls_variant_id is required';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_household_id::text), hashtext('checkout_intent'));

  -- A household with an already-manageable subscription can never start a
  -- second one — regardless of access_revoked_at (a refund/chargeback can
  -- make the derived PLAN 'free' while the underlying Lemon Squeezy
  -- subscription is still very much alive) — the raw status/pause_mode/
  -- ends_at are what matter here, never the derived plan.
  select s.status, s.pause_mode, s.ends_at into v_sub
  from public.subscriptions s
  where s.household_id = p_household_id
  order by s.provider_updated_at desc
  limit 1;
  if found then
    v_non_terminal :=
      v_sub.status in ('active', 'on_trial', 'past_due')
      or (v_sub.status = 'paused' and v_sub.pause_mode = 'free')
      or (v_sub.status = 'cancelled' and v_sub.ends_at is not null and v_now < v_sub.ends_at);
    if v_non_terminal then
      raise exception using
        errcode = 'MN003',
        message = 'checkout_blocked_existing_subscription';
    end if;
  end if;

  select * into v_existing
  from public.billing_checkout_intents
  where household_id = p_household_id and status in ('creating', 'ready')
  for update;

  if found then
    if v_existing.status = 'ready' then
      if v_existing.checkout_expires_at is not null and v_existing.checkout_expires_at > v_now then
        if v_existing.billing_period = p_billing_period and v_existing.ls_variant_id = p_ls_variant_id then
          return query select v_existing.id, 'reuse_ready'::text, v_existing.checkout_url, v_existing.checkout_expires_at, null::timestamptz;
          return;
        else
          raise exception using
            errcode = 'MN004',
            message = 'checkout_period_conflict';
        end if;
      else
        -- Expired 'ready' intent that never got cleaned up — expire it in
        -- place, then fall through to claim a fresh one below.
        update public.billing_checkout_intents
          set status = 'expired', checkout_url = null
          where id = v_existing.id;
      end if;
    elsif v_existing.status = 'creating' then
      if v_existing.lease_expires_at is not null and v_existing.lease_expires_at > v_now then
        return query select v_existing.id, 'wait_in_progress'::text, null::text, null::timestamptz, v_existing.lease_expires_at;
        return;
      else
        -- Dead lease (e.g. the Edge Function crashed mid-request) — reclaim
        -- the SAME row in place rather than a second INSERT (the partial
        -- unique index would reject a second live row for this household
        -- anyway; UPDATE is the correct reclaim path).
        update public.billing_checkout_intents set
          requested_by = p_requested_by,
          billing_period = p_billing_period,
          ls_variant_id = p_ls_variant_id,
          lease_expires_at = v_now + make_interval(secs => p_lease_seconds)
          where id = v_existing.id;
        return query select v_existing.id, 'claimed_creating'::text, null::text, null::timestamptz, null::timestamptz;
        return;
      end if;
    end if;
  end if;

  insert into public.billing_checkout_intents (
    household_id, requested_by, billing_period, ls_variant_id, status, lease_expires_at
  ) values (
    p_household_id, p_requested_by, p_billing_period, p_ls_variant_id, 'creating',
    v_now + make_interval(secs => p_lease_seconds)
  )
  returning id into v_new_id;

  return query select v_new_id, 'claimed_creating'::text, null::text, null::timestamptz, null::timestamptz;
end;
$$;
comment on function public.reserve_checkout_intent(uuid, uuid, text, text, integer) is
  'Etapa 6B.2 — the sole entrypoint checkout-create calls before contacting Lemon Squeezy. Advisory-lock-serialized per household; blocks a second checkout while a non-terminal subscription already exists; reuses an unexpired ready intent for the same period/variant; reclaims a dead creating lease in place. Callable only by service_role.';
revoke all on function public.reserve_checkout_intent(uuid, uuid, text, text, integer)
  from public, anon, authenticated;
grant execute on function public.reserve_checkout_intent(uuid, uuid, text, text, integer) to service_role;

-- ===========================================================================
-- 3. finalize_checkout_intent — called ONLY after a genuinely successful,
--    already-validated Lemon Squeezy POST /checkouts response. If this call
--    itself fails (a real DB error), checkout-create must not return the
--    checkout URL to the client — the row stays 'creating' and its lease
--    simply expires; there is deliberately no automatic retry of the
--    provider POST.
-- ===========================================================================
create or replace function public.finalize_checkout_intent(
  p_intent_id uuid,
  p_ls_checkout_id text,
  p_checkout_url text,
  p_checkout_expires_at timestamptz
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_status text;
begin
  if p_intent_id is null or p_ls_checkout_id is null or p_checkout_url is null or p_checkout_expires_at is null then
    raise exception 'finalize_checkout_intent: all parameters are required';
  end if;

  select status into v_status from public.billing_checkout_intents where id = p_intent_id for update;
  if not found then
    raise exception 'finalize_checkout_intent: intent % not found', p_intent_id;
  end if;
  if v_status <> 'creating' then
    raise exception 'finalize_checkout_intent: intent % is not in creating state (found %)', p_intent_id, v_status;
  end if;

  update public.billing_checkout_intents set
    status = 'ready',
    ls_checkout_id = p_ls_checkout_id,
    checkout_url = p_checkout_url,
    checkout_expires_at = p_checkout_expires_at
  where id = p_intent_id;
end;
$$;
comment on function public.finalize_checkout_intent(uuid, text, text, timestamptz) is
  'Etapa 6B.2 — transitions a creating intent to ready after a validated Lemon Squeezy checkout response. Callable only by service_role.';
revoke all on function public.finalize_checkout_intent(uuid, text, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.finalize_checkout_intent(uuid, text, text, timestamptz) to service_role;

-- ===========================================================================
-- 4. fail_checkout_intent — called when the provider POST itself failed
--    (network error, invalid/rejected response) so the household's "one
--    live intent" slot frees up sooner than the lease would otherwise allow.
-- ===========================================================================
create or replace function public.fail_checkout_intent(
  p_intent_id uuid,
  p_error_code text
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_status text;
begin
  if p_intent_id is null then
    raise exception 'fail_checkout_intent: intent_id is required';
  end if;
  if p_error_code is not null and p_error_code !~ '^[a-z_]{1,64}$' then
    raise exception 'fail_checkout_intent: error_code must match ^[a-z_]+$';
  end if;

  select status into v_status from public.billing_checkout_intents where id = p_intent_id for update;
  if not found then
    raise exception 'fail_checkout_intent: intent % not found', p_intent_id;
  end if;
  if v_status <> 'creating' then
    -- Already resolved (ready/consumed/expired/failed) — a late failure
    -- signal for an already-decided intent is a no-op, not an error.
    return;
  end if;

  update public.billing_checkout_intents set
    status = 'failed',
    error_code = p_error_code
  where id = p_intent_id;
end;
$$;
comment on function public.fail_checkout_intent(uuid, text) is
  'Etapa 6B.2 — marks a creating intent failed when the provider POST itself failed, freeing the household''s one-live-intent slot sooner than the lease would. Callable only by service_role.';
revoke all on function public.fail_checkout_intent(uuid, text) from public, anon, authenticated;
grant execute on function public.fail_checkout_intent(uuid, text) to service_role;

-- ===========================================================================
-- 5. get_ready_checkout_intent — read-only lookup used by checkout-create
--    while polling through a 'wait_in_progress' outcome, and by finalize's
--    caller to read back exactly what it just wrote.
-- ===========================================================================
create or replace function public.get_ready_checkout_intent(p_household_id uuid)
returns table (intent_id uuid, checkout_url text, checkout_expires_at timestamptz, billing_period text, ls_variant_id text)
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if p_household_id is null then
    raise exception 'get_ready_checkout_intent: household_id is required';
  end if;
  return query
    select i.id, i.checkout_url, i.checkout_expires_at, i.billing_period, i.ls_variant_id
    from public.billing_checkout_intents i
    where i.household_id = p_household_id
      and i.status = 'ready'
      and i.checkout_expires_at is not null
      and i.checkout_expires_at > now()
    limit 1;
end;
$$;
comment on function public.get_ready_checkout_intent(uuid) is
  'Etapa 6B.2 — read-only lookup of a household''s current unexpired ready checkout intent, if any. Callable only by service_role.';
revoke all on function public.get_ready_checkout_intent(uuid) from public, anon, authenticated;
grant execute on function public.get_ready_checkout_intent(uuid) to service_role;
