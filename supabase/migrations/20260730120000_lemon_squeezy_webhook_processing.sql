-- Etapa 6B.1 — the internal, service_role-only RPC the (new) lemon-squeezy-
-- webhook Edge Function calls to atomically sync billing_customers/
-- subscriptions/subscription_webhook_events from an already-verified,
-- already-validated, already-sanitized Lemon Squeezy webhook payload. This
-- migration does NOT change what "Pro" means: household_plan_snapshot()
-- (6A.3a) and the six entitlement-enforcement triggers are completely
-- untouched — this RPC only ever writes rows those already read.
--
-- Design summary (see docs/billing-architecture.md for the full contract):
--   * One RPC, one transaction: the idempotency-ledger claim, tenant
--     validation, out-of-order check, and the actual upsert all happen
--     inside a single PL/pgSQL function call — Postgres already makes one
--     function invocation atomic, so a later `raise exception` anywhere in
--     the body rolls back everything the function did so far, INCLUDING the
--     ledger claim (the only exception is the ledger insert's own narrow
--     `unique_violation` handler below, which exists purely to turn a real
--     retry into a clean 'duplicate' outcome without rolling that one
--     statement back).
--   * No SECURITY DEFINER: this RPC is callable only by service_role, which
--     already bypasses RLS and (per this project's Supabase baseline) holds
--     full table privileges — SECURITY INVOKER is sufficient, matching
--     consume_fx_provider_quota() (20260728202158), the only other
--     service_role-only RPC in this schema.
--   * Anti-remap for subscription_created is enforced primarily by the
--     EXISTING schema constraints from 6A.2 (billing_customers.household_id
--     is the primary key, billing_customers.ls_customer_id is UNIQUE,
--     subscriptions.ls_subscription_id is UNIQUE) — attempting to associate
--     an already-claimed ls_customer_id/ls_subscription_id with a different
--     household_id violates one of those constraints and raises, rolling
--     back the whole call. subscriptions.household_id is additionally
--     immutable post-creation via the existing
--     guard_subscription_household_immutable() trigger (6A.2) — a later
--     event can never move a subscription between households even via an
--     UPDATE this RPC issues.
--   * Provider-ordering columns (the minimum needed, per the gate's explicit
--     allowance — no new table): subscriptions.last_effective_payment_*
--     track the most recent invoice-level "money actually received" event
--     this RPC applied, independent of subscription-object status. A
--     refund's own invoice timestamp is compared against this pointer:
--     older than the most recent effective payment -> the refund cannot be
--     for the current paid period, so it is ignored (never revokes); at or
--     after it -> the refund is for the household's current period and
--     revokes access. A later payment success/recovered always updates the
--     pointer (and can clear an existing revocation), so a still-later,
--     out-of-order delivery of an old refund can never re-revoke a more
--     recent, already-accepted payment.
--
-- ===========================================================================
-- ROLLBACK (manual, in reverse order):
--
--   drop function if exists public.process_lemon_squeezy_webhook(text, text, text, text, boolean, jsonb);
--   revoke select on table public.households from service_role;
--   alter table public.subscriptions drop column if exists last_effective_payment_at;
--   alter table public.subscriptions drop column if exists last_effective_payment_invoice_id;
-- ===========================================================================

-- ===========================================================================
-- 1. Provider-ordering columns on subscriptions — see header comment.
-- ===========================================================================
alter table public.subscriptions
  add column last_effective_payment_invoice_id text,
  add column last_effective_payment_at timestamptz;
comment on column public.subscriptions.last_effective_payment_invoice_id is
  'Lemon Squeezy subscription-invoice id (data.id) of the most recent subscription_payment_success/recovered event this RPC applied (Etapa 6B.1). Used only to order invoice-level events against each other — never displayed, never any other financial detail.';
comment on column public.subscriptions.last_effective_payment_at is
  'The provider''s own updated_at for that same invoice — the ordering key. A subscription_payment_refunded event only revokes access when its own invoice timestamp is >= this value; an out-of-order refund of an older, already-superseded invoice never revokes.';

-- households only grants SELECT/INSERT/UPDATE to `authenticated` (6A.2/finance
-- core) — service_role needs its own explicit grant to read it (BYPASSRLS
-- only skips RLS policies, not the base object-privilege system), matching
-- the same explicit-grant convention fx_provider_rate_limits and the three
-- billing tables already use for service_role. INSERT/UPDATE/DELETE are
-- deliberately not granted — this RPC only ever needs to confirm a household
-- id exists, never to create, rename, or remove one.
grant select on table public.households to service_role;

-- ===========================================================================
-- 2. process_lemon_squeezy_webhook — the one atomic entrypoint the webhook
--    Edge Function calls, once, per verified delivery. p_payload is a small,
--    already-validated/sanitized JSON object the Edge Function's own shared
--    handler builds from the verified request body — never the raw body
--    itself, never the signing secret, never email/name/card/portal URLs.
--
--    p_payload shape (only the fields relevant to p_event_name are read):
--      Subscription-object events (subscription_created/updated/cancelled/
--      resumed/expired/paused/unpaused):
--        { "household_id": uuid | null,   -- required, subscription_created only
--          "ls_customer_id": text,
--          "ls_subscription_id": text,
--          "variant_id": text,
--          "status": text,
--          "pause_mode": text | null,
--          "renews_at": timestamptz | null,
--          "ends_at": timestamptz | null,
--          "trial_ends_at": timestamptz | null,
--          "provider_updated_at": timestamptz }
--      Invoice-object events (subscription_payment_success/recovered/
--      refunded/failed):
--        { "household_id": uuid | null,   -- only if custom_data was present
--          "ls_subscription_id": text,
--          "invoice_id": text,
--          "refunded": boolean,
--          "invoice_status": text,
--          "provider_updated_at": timestamptz }
--
--    Returns one outcome string:
--      'applied'                 — the event was validated and its effect
--                                   (create/update/revoke/un-revoke) committed.
--      'duplicate'                — this exact delivery (same ls_signature)
--                                   was already processed; no re-application.
--      'ignored_unsupported'      — a valid, signed, but unhandled event_name.
--      'ignored_informational'    — subscription_payment_failed: recorded,
--                                   never mutates subscriptions.
--      'ignored_out_of_order'     — a stale subscription-object or invoice-
--                                   object event; nothing was overwritten.
--      'ignored_partial_refund'   — a non-full refund; access is never revoked.
--
--    Any other failure (missing household, unknown subscription for a
--    follow-up event, a constraint violation) raises — the Edge Function
--    must not answer 200 in that case, so Lemon Squeezy retries the delivery.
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
    v_provider_updated_at := (p_payload ->> 'provider_updated_at')::timestamptz;
    if v_ls_customer_id is null or v_ls_subscription_id is null or v_provider_updated_at is null then
      raise exception 'process_lemon_squeezy_webhook: subscription-object payload missing required fields';
    end if;

    if p_event_name = 'subscription_created' then
      v_payload_household := (p_payload ->> 'household_id')::uuid;
      if v_payload_household is null then
        raise exception 'process_lemon_squeezy_webhook: subscription_created requires custom_data.household_id';
      end if;

      perform pg_advisory_xact_lock(hashtext(v_payload_household::text), hashtext('lemon_squeezy_webhook'));

      if not exists (select 1 from public.households h where h.id = v_payload_household) then
        raise exception 'process_lemon_squeezy_webhook: household % does not exist', v_payload_household;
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
        p_payload ->> 'variant_id', p_payload ->> 'status', p_payload ->> 'pause_mode',
        coalesce(p_test_mode, false),
        (p_payload ->> 'renews_at')::timestamptz, (p_payload ->> 'ends_at')::timestamptz,
        (p_payload ->> 'trial_ends_at')::timestamptz, v_provider_updated_at
      );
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
  'Etapa 6B.1 — the sole atomic entrypoint the lemon-squeezy-webhook Edge Function calls with an already-verified-signature, already-validated, already-sanitized payload. Never duplicates the Free/Pro status-mapping matrix (household_plan_snapshot() remains the only place that lives) — this RPC only syncs billing_customers/subscriptions/subscription_webhook_events. Callable only by service_role.';

revoke all on function public.process_lemon_squeezy_webhook(text, text, text, text, boolean, jsonb)
  from public, anon, authenticated;
grant execute on function public.process_lemon_squeezy_webhook(text, text, text, text, boolean, jsonb)
  to service_role;
