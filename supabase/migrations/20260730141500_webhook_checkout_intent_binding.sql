-- Etapa 6B.2 — binds process_lemon_squeezy_webhook() (6B.1) to the checkout
-- intents introduced earlier in this stage (20260730140000). A pure
-- CREATE OR REPLACE of the same function — its external contract (name,
-- signature, return type, error/idempotency behavior for every event it
-- already handled) is unchanged; only the subscription_created branch gains
-- the intent-consumption requirement below. Nothing else in this file
-- touches 6A.3a's Free/Pro status-mapping matrix or the six entitlement-
-- enforcement triggers.
--
-- New invariant: subscription_created now REQUIRES
-- meta.custom_data.checkout_intent_id in addition to household_id (enforced
-- one layer up, in src/features/billing/webhookHandler.ts's sanitization —
-- see that file's own diff). This function validates, atomically, in the
-- SAME transaction as the subscription/customer insert:
--   * the intent exists;
--   * status = 'ready' (never already consumed, expired, or failed);
--   * its household_id matches the payload's household_id;
--   * its ls_variant_id matches the subscription's own variant_id;
--   * the SUBSCRIPTION's own provider-reported creation time
--     (data.attributes.created_at, never the webhook's receipt time — a
--     delayed delivery must not falsely appear to have missed the window)
--     is not later than the intent's checkout_expires_at;
--   * the household still has no OTHER non-terminal subscription (defense
--     in depth alongside reserve_checkout_intent()'s own same check —
--     belt-and-suspenders against any race the advisory lock + partial
--     unique index somehow didn't fully close).
-- Any failure raises — exactly like every other precondition in this
-- function, rolling back the whole call (including the idempotency-ledger
-- claim) so a legitimate retry is reprocessed from scratch, never silently
-- granting Pro without a valid intent.
--
-- On success, in the SAME transaction as the subscription insert: the
-- intent transitions to 'consumed', consumed_at is set, and checkout_url is
-- nulled (it is a capability secret — see 20260730140000's own comment).
-- The ledger's own ls_signature UNIQUE constraint (6B.1) already makes a
-- retried delivery of the identical webhook return 'duplicate' before ever
-- reaching this logic, so an intent is consumed at most once regardless of
-- how many times the same webhook is retried.
--
-- ===========================================================================
-- ROLLBACK (manual): restore process_lemon_squeezy_webhook()'s body from
-- 20260730120000_lemon_squeezy_webhook_processing.sql (its signature is
-- unchanged, only the subscription_created branch's body is replaced here).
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
  'Etapa 6B.1/6B.2 — the sole atomic entrypoint the lemon-squeezy-webhook Edge Function calls with an already-verified-signature, already-validated, already-sanitized payload. subscription_created additionally requires and atomically consumes a valid, ready, matching billing_checkout_intents row. Never duplicates the Free/Pro status-mapping matrix (household_plan_snapshot() remains the only place that lives). Callable only by service_role.';

revoke all on function public.process_lemon_squeezy_webhook(text, text, text, text, boolean, jsonb)
  from public, anon, authenticated;
grant execute on function public.process_lemon_squeezy_webhook(text, text, text, text, boolean, jsonb)
  to service_role;
