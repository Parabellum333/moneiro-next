-- Security Gate 5S.7c.1 — per-user rate limiting for the fx-rates Edge
-- Function's real calls to the external Frankfurter provider. A cache hit
-- (or a cooldown-skipped attempt) never touches this; only an actual outbound
-- provider request consumes quota — see supabase/functions/fx-rates/index.ts.
--
-- No SECURITY DEFINER: the Edge Function always calls the quota function via
-- its service-role client. service_role's BYPASSRLS attribute skips RLS, but
-- (like every other role) it still needs an explicit table GRANT for the
-- SELECT/INSERT/UPDATE the function performs — granted below — so
-- SECURITY INVOKER is sufficient and matches this project's existing
-- convention (no SECURITY DEFINER function exists anywhere else in this
-- schema). No new client-facing surface: anon/authenticated get zero access
-- to either the table or the function, enforced by both RLS and explicit
-- REVOKE.
--
-- fx_provider_rate_limits holds NO personal data: only a user id (FK to
-- auth.users, cascades on delete), a rolling-window start, and a request
-- counter. No email, JWT, IP, currency pair, amount, or other financial data.
--
-- ===========================================================================
-- ROLLBACK (manual, in reverse order — does not touch fx_rates/fx_sync_state
-- or any other existing object):
--
--   drop function if exists public.consume_fx_provider_quota(uuid, integer, integer);
--   drop policy if exists fx_provider_rate_limits_no_client on public.fx_provider_rate_limits;
--   drop table if exists public.fx_provider_rate_limits;
-- ===========================================================================

-- ===========================================================================
-- 1. fx_provider_rate_limits — at most one row per user.
-- ===========================================================================
create table public.fx_provider_rate_limits (
  user_id uuid primary key references auth.users (id) on delete cascade,
  window_start timestamptz not null default now(),
  request_count integer not null default 0 check (request_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.fx_provider_rate_limits is
  'Server-only per-user quota state for real fx-rates provider calls (5S.7c.1). No client access (anon/authenticated). No personal or financial data — only a user id, a rolling window start, and a counter.';
comment on column public.fx_provider_rate_limits.window_start is
  'Start of the current 1-hour rolling window, in database time (now()).';
comment on column public.fx_provider_rate_limits.request_count is
  'Real provider calls consumed within the current window (cache hits never increment this).';

-- ===========================================================================
-- 2. RLS: enabled, zero client access. The explicit deny-all policy mirrors
--    fx_sync_state_no_client (supabase/migrations/20260724143900_fx_rates_engine.sql)
--    — it exists to satisfy the RLS linter (a table with RLS enabled and no
--    policy at all is otherwise flagged), not to grant anything: REVOKE ALL
--    below already denies every privilege before RLS is even evaluated.
-- ===========================================================================
alter table public.fx_provider_rate_limits enable row level security;

revoke all on table public.fx_provider_rate_limits from anon, authenticated;

create policy fx_provider_rate_limits_no_client on public.fx_provider_rate_limits
  for select to authenticated using (false);

-- service_role's BYPASSRLS attribute means the policy above never applies to
-- it, but table-level grants are still required for the SELECT/INSERT/UPDATE
-- that consume_fx_provider_quota() performs on its behalf. No DELETE: rows
-- are only ever removed by the auth.users FK cascade, which does not require
-- a grant on the referencing table.
grant select, insert, update on table public.fx_provider_rate_limits to service_role;

-- ===========================================================================
-- 3. consume_fx_provider_quota — atomic check-and-increment for one user.
--
--   * Locks (creating if absent) exactly this user's row via `for update`,
--     so concurrent calls for the SAME user serialize on that row lock —
--     two simultaneous requests can never both succeed past the limit.
--   * Resets the window when it has expired.
--   * Returns (allowed, remaining, retry_after_seconds). `remaining` is 0 and
--     `retry_after_seconds` is >= 1 whenever `allowed` is false.
--   * A request that is NOT allowed does not increment the counter further.
-- ===========================================================================
create or replace function public.consume_fx_provider_quota(
  p_user_id uuid,
  p_limit integer default 60,
  p_window_seconds integer default 3600
)
returns table (allowed boolean, remaining integer, retry_after_seconds integer)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_window_start timestamptz;
  v_count integer;
  v_window_end timestamptz;
begin
  if p_user_id is null then
    raise exception 'consume_fx_provider_quota: p_user_id is required';
  end if;
  if p_limit is null or p_limit <= 0 then
    raise exception 'consume_fx_provider_quota: p_limit must be a positive integer';
  end if;
  if p_window_seconds is null or p_window_seconds <= 0 then
    raise exception 'consume_fx_provider_quota: p_window_seconds must be a positive integer';
  end if;

  insert into public.fx_provider_rate_limits as t (user_id, window_start, request_count)
  values (p_user_id, v_now, 0)
  on conflict (user_id) do nothing;

  select t.window_start, t.request_count into v_window_start, v_count
  from public.fx_provider_rate_limits t
  where t.user_id = p_user_id
  for update;

  v_window_end := v_window_start + make_interval(secs => p_window_seconds);

  if v_now >= v_window_end then
    v_window_start := v_now;
    v_count := 0;
    v_window_end := v_now + make_interval(secs => p_window_seconds);
  end if;

  if v_count < p_limit then
    v_count := v_count + 1;
    update public.fx_provider_rate_limits t
      set window_start = v_window_start, request_count = v_count, updated_at = v_now
      where t.user_id = p_user_id;
    return query select true, (p_limit - v_count), 0;
  else
    update public.fx_provider_rate_limits t
      set window_start = v_window_start, request_count = v_count, updated_at = v_now
      where t.user_id = p_user_id;
    return query select
      false,
      0,
      greatest(1, ceil(extract(epoch from (v_window_end - v_now)))::integer);
  end if;
end;
$$;
comment on function public.consume_fx_provider_quota(uuid, integer, integer) is
  'Atomic per-user quota check-and-increment for real fx-rates provider calls (5S.7c.1). Called only by the fx-rates Edge Function via its service-role client — never reachable by anon/authenticated.';

revoke all on function public.consume_fx_provider_quota(uuid, integer, integer)
  from public, anon, authenticated;
grant execute on function public.consume_fx_provider_quota(uuid, integer, integer)
  to service_role;
