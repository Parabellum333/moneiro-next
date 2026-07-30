-- Etapa 6A.2 — local foundation for Free/Pro billing entitlements
-- (Lemon Squeezy, household-scoped). No Edge Function, no remote Lemon
-- Squeezy access, no gates on any existing feature — this migration only
-- creates the schema and the read-only entitlements RPC the future Edge
-- Functions (6B.1/6B.2) and feature gates (6A.3) will build on.
--
-- Ownership model (6A.1, approved): the subscription belongs to the
-- household, never to an individual user — every other financial table in
-- this schema is already household-scoped (see docs/finance-architecture.md),
-- and Pro benefits every household member, not just the one who paid.
--
-- Source of truth: `subscriptions` mirrors Lemon Squeezy's own subscription
-- object 1:1 in shape (status enum, ends_at, renews_at, pause_mode,
-- test_mode) — there is deliberately no separate `entitlements` table. The
-- effective plan is always derived live from `subscriptions` by
-- get_household_entitlements() below, exactly like account_balances is
-- derived from transactions rather than duplicated.
--
-- No SECURITY DEFINER on billing_customers/subscriptions/
-- subscription_webhook_events themselves — service_role's BYPASSRLS
-- attribute plus an explicit table GRANT is enough for the (future) webhook
-- Edge Function, matching the fx_provider_rate_limits precedent
-- (20260728202158). get_household_entitlements() is the one function in
-- this migration that IS SECURITY DEFINER, and it is the only justified
-- exception project-wide: the raw billing tables are never exposed to the
-- client (RLS denies authenticated entirely, like fx_provider_rate_limits),
-- so a SECURITY INVOKER function called by an authenticated client could not
-- read them at all. The function performs its own explicit household-
-- membership check before reading anything, which is exactly the
-- authorization RLS would otherwise provide — fixed empty search_path,
-- narrow explicit grants, revoked from anon/public.
--
-- ===========================================================================
-- ROLLBACK (manual, in reverse order):
--
--   drop function if exists public.get_household_entitlements(uuid);
--   drop table if exists public.subscription_webhook_events;
--   drop table if exists public.subscriptions;
--   drop table if exists public.billing_customers;
-- ===========================================================================

-- ===========================================================================
-- 1. billing_customers — one Lemon Squeezy customer per household.
-- ===========================================================================
create table public.billing_customers (
  household_id uuid primary key references public.households (id) on delete cascade,
  ls_customer_id text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint billing_customers_ls_customer_id_fmt
    check (ls_customer_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  constraint billing_customers_ls_customer_id_unique unique (ls_customer_id),
  -- Composite unique target for subscriptions' structural (household_id,
  -- ls_customer_id) FK below — the same "tenant can never be spoofed via a
  -- mismatched foreign row" pattern documented for transactions in
  -- docs/finance-architecture.md, applied here to billing.
  constraint billing_customers_household_ls_customer_unique
    unique (household_id, ls_customer_id)
);
comment on table public.billing_customers is
  'One Lemon Squeezy customer per household (Etapa 6A.1/6A.2). No email, name or other PII — that stays in profiles and at Lemon Squeezy. Written only by the (future) webhook Edge Function via service_role.';
comment on column public.billing_customers.ls_customer_id is
  'Lemon Squeezy customer id (data.attributes.customer_id from any webhook payload), stored as text per the platform''s own id shape.';

revoke all on table public.billing_customers from anon, authenticated;
alter table public.billing_customers enable row level security;
-- Deny-all policy exists only to satisfy the RLS linter (a table with RLS
-- enabled and no policy at all is otherwise flagged) — REVOKE ALL above
-- already denies every privilege before RLS is even evaluated. The browser
-- never reads this table directly; get_household_entitlements() below is the
-- only sanctioned read path.
create policy billing_customers_no_client on public.billing_customers
  for select to authenticated using (false);
grant select, insert, update on table public.billing_customers to service_role;

-- ===========================================================================
-- 2. subscriptions — mirrors Lemon Squeezy's subscription object shape.
--    household_id is intentionally NOT unique: a household that churns and
--    later resubscribes gets a new Lemon Squeezy subscription id, and its
--    history is kept rather than overwritten. get_household_entitlements()
--    always selects the row with the greatest provider_updated_at.
-- ===========================================================================
create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  ls_customer_id text not null,
  ls_subscription_id text not null,
  variant_id text not null,
  status text not null
    check (status in ('on_trial', 'active', 'paused', 'past_due', 'unpaid', 'cancelled', 'expired')),
  pause_mode text check (pause_mode in ('free', 'void')),
  test_mode boolean not null default false,
  renews_at timestamptz,
  ends_at timestamptz,
  trial_ends_at timestamptz,
  -- The timestamp Lemon Squeezy itself last updated this subscription
  -- (data.attributes.updated_at from the webhook payload) — the basis for
  -- out-of-order protection: a delayed/replayed webhook is only applied if
  -- its provider_updated_at is newer than what is already stored.
  provider_updated_at timestamptz not null,
  -- A full refund or chargeback overrides every other status field (6A.1
  -- decision 6): once set, the household is Free regardless of `status`.
  access_revoked_at timestamptz,
  access_revoked_reason text check (access_revoked_reason in ('refund', 'chargeback')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint subscriptions_ls_subscription_id_fmt
    check (ls_subscription_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  constraint subscriptions_ls_subscription_id_unique unique (ls_subscription_id),
  constraint subscriptions_variant_id_fmt check (variant_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  -- pause_mode is only meaningful while status = 'paused'.
  constraint subscriptions_pause_mode_requires_paused
    check (pause_mode is null or status = 'paused'),
  -- access_revoked_at and access_revoked_reason are set together or not at all.
  constraint subscriptions_access_revoked_consistency
    check ((access_revoked_at is null) = (access_revoked_reason is null)),
  -- Structural tenant isolation, same pattern as transactions' composite FKs
  -- (docs/finance-architecture.md "Tenancy"): a subscription can never claim
  -- a household/customer pair Lemon Squeezy did not actually associate.
  constraint subscriptions_household_customer_fkey
    foreign key (household_id, ls_customer_id)
    references public.billing_customers (household_id, ls_customer_id)
);
comment on table public.subscriptions is
  'One row per Lemon Squeezy subscription (Etapa 6A.1/6A.2), household-scoped. Mirrors the provider''s own object shape 1:1 — there is no separate entitlements table; the effective plan is always derived live by get_household_entitlements(). Written only by the (future) webhook Edge Function via service_role.';
comment on column public.subscriptions.household_id is
  'Not unique: a household may accumulate more than one row over time (churn + resubscribe creates a new Lemon Squeezy subscription id). The current one is whichever has the greatest provider_updated_at.';
comment on column public.subscriptions.provider_updated_at is
  'Lemon Squeezy''s own updated_at for this subscription object, used to reject a stale/out-of-order webhook delivery — never advanced by anything other than an actual provider payload.';
comment on column public.subscriptions.access_revoked_at is
  'Set only on a full refund or chargeback. Overrides `status` entirely: while set, the household is Free regardless of what status says.';

create index subscriptions_household_idx on public.subscriptions (household_id);
create index subscriptions_household_current_idx
  on public.subscriptions (household_id, provider_updated_at desc);

-- Tenant identifier is immutable once set, same convention as accounts/
-- categories/transactions (docs/finance-architecture.md "Tenancy").
create or replace function public.guard_subscription_household_immutable()
  returns trigger
  language plpgsql
  security invoker
  set search_path = ''
as $$
begin
  if new.household_id is distinct from old.household_id then
    raise exception 'subscriptions.household_id cannot be changed';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_subscription_household_immutable() from public, anon, authenticated;

create trigger subscriptions_guard_household_immutable
  before update on public.subscriptions
  for each row execute function public.guard_subscription_household_immutable();

revoke all on table public.subscriptions from anon, authenticated;
alter table public.subscriptions enable row level security;
create policy subscriptions_no_client on public.subscriptions
  for select to authenticated using (false);
grant select, insert, update on table public.subscriptions to service_role;

-- ===========================================================================
-- 3. subscription_webhook_events — idempotency ledger for the (future)
--    webhook Edge Function. Lemon Squeezy does not expose a dedicated event
--    id in its webhook payloads (meta only carries event_name and, when
--    present, custom_data) — the X-Signature header value is therefore the
--    natural, already-verified deduplication key: a true retry of the same
--    delivery carries an identical raw body and therefore an identical
--    HMAC-SHA256 signature, while any genuinely different event (even for
--    the same resource) differs in body and therefore in signature.
--
--    Deliberately excluded: the raw request body, the webhook signing
--    secret, and any PII (email/name/card details) — only enough to prove a
--    delivery was processed once and to support reconciliation by resource.
-- ===========================================================================
create table public.subscription_webhook_events (
  id uuid primary key default gen_random_uuid(),
  ls_signature text not null,
  event_name text not null check (char_length(event_name) between 1 and 64),
  resource_type text not null check (char_length(resource_type) between 1 and 32),
  resource_id text not null check (char_length(resource_id) between 1 and 64),
  test_mode boolean not null default false,
  processed_at timestamptz not null default now(),
  constraint subscription_webhook_events_ls_signature_unique unique (ls_signature),
  constraint subscription_webhook_events_ls_signature_fmt
    check (char_length(ls_signature) between 32 and 256)
);
comment on table public.subscription_webhook_events is
  'Idempotency ledger for Lemon Squeezy webhook deliveries (Etapa 6A.2). Keyed by the X-Signature header value (Lemon Squeezy exposes no separate event id). No raw body, no webhook secret, no PII. Written only by the (future) webhook Edge Function via service_role.';
comment on column public.subscription_webhook_events.ls_signature is
  'The verified X-Signature header value for this delivery — the unique dedup key. Never the signing secret itself.';

create index subscription_webhook_events_resource_idx
  on public.subscription_webhook_events (resource_type, resource_id);

revoke all on table public.subscription_webhook_events from anon, authenticated;
alter table public.subscription_webhook_events enable row level security;
create policy subscription_webhook_events_no_client on public.subscription_webhook_events
  for select to authenticated using (false);
grant select, insert on table public.subscription_webhook_events to service_role;

-- ===========================================================================
-- 4. get_household_entitlements() — the one sanctioned read path.
--
--    SECURITY DEFINER (the sole, justified exception in this schema — see
--    header comment): billing_customers/subscriptions deny authenticated
--    entirely, so a SECURITY INVOKER function could not read them on the
--    caller's behalf. The function substitutes its own explicit
--    household_members membership check for the RLS the tables themselves
--    do not grant, before reading anything.
--
--    Deterministic time evaluation: uses only now() (Postgres freezes
--    now() at transaction start — every call within one transaction sees
--    the same instant), never a client-supplied "as of" timestamp. There is
--    no parameter through which a caller could assert a false "now".
--
--    Status mapping (Etapa 6A.1 decision 6):
--      active | on_trial              -> pro, effective_until = null (ongoing)
--      past_due                       -> pro, effective_until = null (trusts
--                                         the provider's own status; no local
--                                         cutoff is computed)
--      paused, pause_mode = 'free'    -> pro, effective_until = null
--      paused, pause_mode is null/'void' -> free
--      cancelled, now() < ends_at     -> pro, effective_until = ends_at
--      cancelled, now() >= ends_at    -> free
--      unpaid | expired               -> free
--      access_revoked_at is not null  -> free, regardless of status (checked first)
--      no subscription row at all     -> free
-- ===========================================================================
create or replace function public.get_household_entitlements(p_household_id uuid)
returns table (
  plan text,
  status text,
  effective_until timestamptz,
  accounts_limit integer,
  budgets_limit integer,
  recurring_rules_limit integer,
  goals_limit integer,
  statement_imports_limit integer,
  receipt_ocr_limit integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_sub record;
  v_plan text;
  v_status text;
  v_effective_until timestamptz;
begin
  if p_household_id is null then
    raise exception 'get_household_entitlements: p_household_id is required';
  end if;

  if not exists (
    select 1 from public.household_members m
    where m.household_id = p_household_id and m.user_id = auth.uid()
  ) then
    raise exception 'not authenticated' using errcode = 'P0001';
  end if;

  select s.status, s.pause_mode, s.ends_at, s.access_revoked_at
  into v_sub
  from public.subscriptions s
  where s.household_id = p_household_id
  order by s.provider_updated_at desc
  limit 1;

  if not found then
    v_plan := 'free';
    v_status := null;
    v_effective_until := null;
  else
    v_status := v_sub.status;
    if v_sub.access_revoked_at is not null then
      v_plan := 'free';
      v_effective_until := null;
    elsif v_sub.status in ('active', 'on_trial', 'past_due') then
      v_plan := 'pro';
      v_effective_until := null;
    elsif v_sub.status = 'paused' and v_sub.pause_mode = 'free' then
      v_plan := 'pro';
      v_effective_until := null;
    elsif v_sub.status = 'cancelled' and v_sub.ends_at is not null and v_now < v_sub.ends_at then
      v_plan := 'pro';
      v_effective_until := v_sub.ends_at;
    else
      -- paused with pause_mode null/'void', unpaid, expired, or cancelled
      -- past its ends_at.
      v_plan := 'free';
      v_effective_until := null;
    end if;
  end if;

  return query select
    v_plan,
    v_status,
    v_effective_until,
    case when v_plan = 'pro' then null else 3 end,
    case when v_plan = 'pro' then null else 5 end,
    case when v_plan = 'pro' then null else 5 end,
    case when v_plan = 'pro' then null else 3 end,
    case when v_plan = 'pro' then null else 1 end,
    case when v_plan = 'pro' then null else 10 end;
end;
$$;
comment on function public.get_household_entitlements(uuid) is
  'The one sanctioned read path for a household''s Free/Pro entitlements (Etapa 6A.2). Verifies the caller is a member of p_household_id itself (SECURITY DEFINER substituting for the RLS billing_customers/subscriptions deliberately do not grant), then derives plan/status/effective_until/limits live from subscriptions. Returns null limits to mean "unlimited" (Pro); Free limits are fixed constants owned by this function, never by the client.';

revoke all on function public.get_household_entitlements(uuid) from public, anon;
grant execute on function public.get_household_entitlements(uuid) to authenticated;
