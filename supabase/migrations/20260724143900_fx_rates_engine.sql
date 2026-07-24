-- Etapa 3C.6 — global, auditable FX rate engine. Forward-only. fx_rates holds
-- GLOBAL reference rates (never household data): NBM/ECB official or a
-- Frankfurter blend. Rates are numeric (never float) and written ONLY by the
-- server-side Edge Function (service role); authenticated users may only SELECT.
-- Every function is SECURITY INVOKER with a fixed empty search_path; no
-- SECURITY DEFINER; no DELETE; RLS on every new table.

-- ===========================================================================
-- 1. fx_rates — one row per (pair, date, source). Reference rates only.
-- ===========================================================================
create table public.fx_rates (
  id uuid primary key default gen_random_uuid(),
  rate_date date not null,
  base_currency text not null check (base_currency ~ '^[A-Z]{3}$'),
  quote_currency text not null check (quote_currency ~ '^[A-Z]{3}$'),
  -- Ample precision; kept as a decimal string in TypeScript.
  rate numeric(30, 12) not null check (rate > 0),
  source text not null check (source in ('NBM', 'ECB', 'FRANKFURTER_BLEND')),
  provider_key text check (provider_key is null or char_length(provider_key) <= 60),
  rate_kind text not null check (rate_kind in ('official_reference', 'blended_reference')),
  fetched_at timestamptz not null default now(),
  -- The provider's real effective date (may precede rate_date: weekend/holiday).
  provider_effective_date date not null,
  is_stale boolean not null default false,
  -- Small, non-personal metadata only (size-capped).
  metadata jsonb not null default '{}'
    check (jsonb_typeof(metadata) = 'object' and pg_column_size(metadata) <= 2048),
  created_at timestamptz not null default now(),
  constraint fx_rates_distinct_currencies check (base_currency <> quote_currency),
  constraint fx_rates_effective_not_future check (provider_effective_date <= rate_date),
  constraint fx_rates_pair_date_source_uk unique (base_currency, quote_currency, rate_date, source)
);
comment on table public.fx_rates is 'Global FX REFERENCE rates (NBM/ECB official, or Frankfurter blend). Never real bank rates. Written only by the server-side edge function.';
-- Covering index for lookups and the unique key's leading columns.
create index fx_rates_lookup_idx on public.fx_rates (base_currency, quote_currency, source, rate_date desc);

-- ===========================================================================
-- 2. fx_sync_state — tiny concurrency/cooldown record per (pair, source). Not
--   client data (server-only); prevents hammering the provider on misses.
-- ===========================================================================
create table public.fx_sync_state (
  base_currency text not null check (base_currency ~ '^[A-Z]{3}$'),
  quote_currency text not null check (quote_currency ~ '^[A-Z]{3}$'),
  source text not null check (source in ('NBM', 'ECB', 'FRANKFURTER_BLEND')),
  last_attempt_at timestamptz not null default now(),
  last_status text not null check (last_status in ('ok', 'missing', 'error')),
  last_effective_date date,
  primary key (base_currency, quote_currency, source)
);

-- ===========================================================================
-- 3. RLS + grants. fx_rates: authenticated SELECT only. fx_sync_state: no client
--   access at all (only the service role, which bypasses RLS, touches it).
-- ===========================================================================
alter table public.fx_rates enable row level security;
alter table public.fx_sync_state enable row level security;

revoke all on table public.fx_rates from anon, authenticated;
revoke all on table public.fx_sync_state from anon, authenticated;
grant select on table public.fx_rates to authenticated;

-- Any authenticated user may read the global reference rates; nobody writes via
-- the data API (writes happen only through the edge function's service role).
create policy fx_rates_select on public.fx_rates
  for select to authenticated using (true);
-- fx_sync_state is server-only: an explicit deny-all policy (never any rows for
-- clients) keeps it out of the data API while satisfying the RLS linter.
create policy fx_sync_state_no_client on public.fx_sync_state
  for select to authenticated using (false);

-- ===========================================================================
-- 4. Transaction provenance — forward-only. Nullable so existing inserts are
--   unaffected. The rate values themselves reuse the existing exchange_rate /
--   transfer_exchange_rate columns; these add WHERE the rate came from.
-- ===========================================================================
alter table public.transactions
  add column fx_rate_id uuid references public.fx_rates (id) on delete set null,
  add column exchange_rate_origin text
    check (exchange_rate_origin is null or exchange_rate_origin in
      ('NBM', 'ECB', 'FRANKFURTER_BLEND', 'BANK_ACTUAL', 'MANUAL', 'IDENTITY', 'LEGACY_UNKNOWN')),
  add column exchange_rate_date date,
  add column exchange_rate_provider text
    check (exchange_rate_provider is null or char_length(exchange_rate_provider) <= 60),
  add column transfer_fx_rate_id uuid references public.fx_rates (id) on delete set null,
  add column transfer_exchange_rate_origin text
    check (transfer_exchange_rate_origin is null or transfer_exchange_rate_origin in
      ('NBM', 'ECB', 'FRANKFURTER_BLEND', 'BANK_ACTUAL', 'MANUAL', 'IDENTITY', 'LEGACY_UNKNOWN')),
  add column transfer_exchange_rate_date date,
  add column transfer_exchange_rate_provider text
    check (transfer_exchange_rate_provider is null or char_length(transfer_exchange_rate_provider) <= 60);

create index transactions_fx_rate_idx on public.transactions (fx_rate_id);
create index transactions_transfer_fx_rate_idx on public.transactions (transfer_fx_rate_id);

-- ===========================================================================
-- 5. Base-currency rate snapshot — extend the existing setter so a cross-currency
--   transaction can carry a CHOSEN base-conversion rate (Etapa 3C.6). Same
--   currency stays 1:1; a cross-currency rate with a recorded origin is kept and
--   the base_amount derived exactly (numeric); otherwise it stays null (no
--   invented FX), exactly as before. Transfers keep the computed effective rate.
-- ===========================================================================
create or replace function public.set_transaction_rates()
  returns trigger language plpgsql security invoker set search_path = ''
as $$
declare
  v_base text;
begin
  select h.base_currency into v_base from public.households h where h.id = new.household_id;
  new.base_currency := v_base;

  if v_base is not null and new.currency = v_base then
    new.exchange_rate := 1;
    new.base_amount := new.amount;
  elsif new.exchange_rate_origin is not null and new.exchange_rate is not null then
    -- Cross-currency with a chosen rate: keep it, derive the base amount exactly.
    new.base_amount := round(new.amount * new.exchange_rate, 4);
  else
    new.exchange_rate := null;
    new.base_amount := null;
  end if;

  if new.type = 'transfer'
     and new.amount is not null and new.to_amount is not null
     and new.amount <> 0 then
    new.transfer_exchange_rate := (new.to_amount / new.amount)::numeric(20, 8);
  else
    new.transfer_exchange_rate := null;
  end if;

  return new;
end;
$$;
revoke all on function public.set_transaction_rates() from public, anon, authenticated;

-- ===========================================================================
-- 6. Provenance integrity guard. Only checks rows that OPT IN by setting an
--   origin, so existing flows are untouched. Enforces:
--     * base-conversion provider origin (NBM/ECB/blend) ⇒ fx_rate_id set AND the
--       snapshot's rate matches the recorded exchange_rate (to 8 dp);
--     * BANK_ACTUAL / MANUAL / LEGACY_UNKNOWN ⇒ no global fx_rate_id;
--     * IDENTITY ⇒ recorded rate is exactly 1 (or absent).
--   Transfers link a snapshot but the EFFECTIVE rate (to_amount/amount) may
--   differ from the reference (rounding / bank actual), so only the link is
--   enforced there — never an exact rate match.
-- ===========================================================================
create or replace function public.guard_transaction_fx_provenance()
  returns trigger language plpgsql security invoker set search_path = ''
as $$
declare
  v_snap numeric(30, 12);
begin
  if new.exchange_rate_origin is not null then
    if new.exchange_rate_origin in ('NBM', 'ECB', 'FRANKFURTER_BLEND') then
      if new.fx_rate_id is null then
        raise exception 'a provider exchange rate requires a linked fx_rate snapshot';
      end if;
      select rate into v_snap from public.fx_rates where id = new.fx_rate_id;
      if v_snap is null then raise exception 'linked fx_rate not found'; end if;
      if new.exchange_rate is not null and round(v_snap, 8) is distinct from round(new.exchange_rate, 8) then
        raise exception 'exchange_rate does not match the linked fx_rate snapshot';
      end if;
    elsif new.exchange_rate_origin = 'IDENTITY' then
      if new.exchange_rate is not null and new.exchange_rate <> 1 then
        raise exception 'an IDENTITY rate must be exactly 1';
      end if;
      if new.fx_rate_id is not null then raise exception 'IDENTITY carries no fx_rate snapshot'; end if;
    else -- BANK_ACTUAL / MANUAL / LEGACY_UNKNOWN
      if new.fx_rate_id is not null then
        raise exception 'a manual/bank/legacy rate carries no global fx_rate snapshot';
      end if;
    end if;
  end if;

  if new.transfer_exchange_rate_origin is not null then
    if new.transfer_exchange_rate_origin in ('NBM', 'ECB', 'FRANKFURTER_BLEND') then
      if new.transfer_fx_rate_id is null then
        raise exception 'a provider transfer rate requires a linked fx_rate snapshot';
      end if;
      if not exists (select 1 from public.fx_rates where id = new.transfer_fx_rate_id) then
        raise exception 'linked transfer fx_rate not found';
      end if;
    else -- IDENTITY / BANK_ACTUAL / MANUAL / LEGACY_UNKNOWN
      if new.transfer_fx_rate_id is not null then
        raise exception 'a non-provider transfer rate carries no global fx_rate snapshot';
      end if;
    end if;
  end if;

  return new;
end;
$$;
revoke all on function public.guard_transaction_fx_provenance() from public, anon, authenticated;
create trigger transactions_fx_provenance_guard before insert or update on public.transactions
  for each row execute function public.guard_transaction_fx_provenance();

-- ===========================================================================
-- 7. Legacy backfill — existing cross-currency rows with a rate but no
--   provenance become LEGACY_UNKNOWN (never an invented provider). The rate
--   values are NOT rewritten.
-- ===========================================================================
update public.transactions
  set exchange_rate_origin = 'LEGACY_UNKNOWN',
      exchange_rate_date = coalesce(exchange_rate_date, occurred_at)
  where exchange_rate_origin is null
    and base_currency is not null
    and currency is distinct from base_currency
    and exchange_rate is not null;

update public.transactions
  set transfer_exchange_rate_origin = 'LEGACY_UNKNOWN',
      transfer_exchange_rate_date = coalesce(transfer_exchange_rate_date, occurred_at)
  where transfer_exchange_rate_origin is null
    and type = 'transfer'
    and to_currency is not null
    and to_currency is distinct from currency
    and transfer_exchange_rate is not null;
