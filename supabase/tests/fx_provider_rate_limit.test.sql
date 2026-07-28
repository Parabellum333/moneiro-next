-- Security Gate 5S.7c.1 — behavioural tests for the per-user FX provider rate
-- limiter (fx_provider_rate_limits + consume_fx_provider_quota()). Proves:
--   * the table exists, RLS is enabled, and anon/authenticated reach neither
--     the table nor the function at all (only service_role may call it);
--   * 60 requests per user per rolling hour are allowed, the 61st is denied;
--   * `remaining` and `retry_after_seconds` are correct;
--   * two users' quotas are fully independent;
--   * a burst of rapid same-user requests never allows more than the limit
--     (the row lock inside the function is what a real concurrent caller
--     would also serialize on — a single pgTAP transaction cannot open a
--     second live connection to prove true cross-connection concurrency, so
--     this is the strongest same-process proof available);
--   * an expired window resets the counter;
--   * at most one row ever exists per user, and it is removed when the user
--     is deleted (FK cascade);
--   * the pre-existing fx_rates grants are untouched by this migration.
-- Run with: supabase test db   (needs Docker). Everything is rolled back.
begin;
select plan(17);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000f1', 'f1@example.test'),
  ('00000000-0000-0000-0000-0000000000f2', 'f2@example.test'),
  ('00000000-0000-0000-0000-0000000000f3', 'f3@example.test'),
  ('00000000-0000-0000-0000-0000000000f4', 'f4@example.test'),
  ('00000000-0000-0000-0000-0000000000f5', 'f5@example.test');

-- Local helper: calls consume_fx_provider_quota() N times for one user, in an
-- explicit loop, and counts how many were allowed. A set-returning function
-- referenced directly in a SELECT list is not guaranteed to be re-invoked once
-- per row of an unrelated generate_series — an explicit loop removes that
-- ambiguity so the burst tests below are unambiguous.
create function pg_temp.burst_quota(p_user uuid, p_n integer) returns integer
language plpgsql as $$
declare
  n_allowed integer := 0;
  r record;
begin
  for i in 1..p_n loop
    select * into r from public.consume_fx_provider_quota(p_user);
    if r.allowed then n_allowed := n_allowed + 1; end if;
  end loop;
  return n_allowed;
end;
$$;
grant execute on function pg_temp.burst_quota(uuid, integer) to service_role;

-- --- 1-2: the table exists with RLS enabled ---------------------------------
select ok(
  exists(select 1 from pg_tables where schemaname = 'public' and tablename = 'fx_provider_rate_limits'),
  'fx_provider_rate_limits exists');

select ok(
  (select relrowsecurity from pg_class where oid = 'public.fx_provider_rate_limits'::regclass),
  'RLS is enabled on fx_provider_rate_limits');

-- --- 3-4: zero client access to the table -----------------------------------
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}', true);
select throws_ok(
  $$ select count(*) from public.fx_provider_rate_limits $$,
  '42501', null, 'authenticated has zero access to fx_provider_rate_limits');

set local role anon;
select throws_ok(
  $$ select count(*) from public.fx_provider_rate_limits $$,
  '42501', null, 'anon has zero access to fx_provider_rate_limits');

-- --- 5-6: zero client access to the function --------------------------------
select throws_ok(
  $$ select public.consume_fx_provider_quota('00000000-0000-0000-0000-0000000000f1'::uuid) $$,
  '42501', null, 'anon cannot call consume_fx_provider_quota');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}', true);
select throws_ok(
  $$ select public.consume_fx_provider_quota('00000000-0000-0000-0000-0000000000f1'::uuid) $$,
  '42501', null, 'authenticated cannot call consume_fx_provider_quota');

-- --- 7: service_role can call it (this is request #1 for f1) ---------------
set local role service_role;
select lives_ok(
  $$ select public.consume_fx_provider_quota('00000000-0000-0000-0000-0000000000f1'::uuid) $$,
  'service_role can call consume_fx_provider_quota');

-- --- 8: requests 2-60 for f1 are all still allowed ---------------------------
select is(
  (select pg_temp.burst_quota('00000000-0000-0000-0000-0000000000f1'::uuid, 59)),
  59, 'requests 2 through 60 for f1 are all allowed');

-- --- 9: request 61 for f1 is denied ------------------------------------------
select is(
  (select allowed from public.consume_fx_provider_quota('00000000-0000-0000-0000-0000000000f1'::uuid)),
  false, 'request 61 for f1 is denied');

-- --- 10: remaining is correct on a fresh user's first request ---------------
select is(
  (select remaining from public.consume_fx_provider_quota('00000000-0000-0000-0000-0000000000f3'::uuid)),
  59, 'remaining is limit-1 (59) after a fresh user''s first request');

-- --- 11: retry_after_seconds is positive once exhausted ---------------------
select ok(
  (select retry_after_seconds > 0 from public.consume_fx_provider_quota('00000000-0000-0000-0000-0000000000f1'::uuid)),
  'retry_after_seconds is positive once f1''s quota is exhausted');

-- --- 12: f1's exhausted quota does not affect f2 -----------------------------
select is(
  (select allowed from public.consume_fx_provider_quota('00000000-0000-0000-0000-0000000000f2'::uuid)),
  true, 'f2''s quota is independent of f1''s exhausted quota');

-- --- 13: a rapid burst for one user never allows more than the limit --------
-- A single pgTAP transaction cannot open a second live connection, so real
-- cross-connection concurrency cannot be reproduced here. This instead proves
-- the accounting itself never overshoots even under tight, repeated
-- contention on the very same row that a concurrent caller would lock on.
select is(
  (select pg_temp.burst_quota('00000000-0000-0000-0000-0000000000f4'::uuid, 70)),
  60, 'a burst of 70 rapid requests for one user allows exactly 60, never more');

-- --- 14: the window resets after it expires ---------------------------------
select public.consume_fx_provider_quota('00000000-0000-0000-0000-0000000000f5'::uuid); -- creates f5's row
reset role;
update public.fx_provider_rate_limits
  set window_start = now() - interval '2 hours', request_count = 60
  where user_id = '00000000-0000-0000-0000-0000000000f5';
set local role service_role;
select ok(
  (with q as (select * from public.consume_fx_provider_quota('00000000-0000-0000-0000-0000000000f5'::uuid))
   select allowed and remaining = 59 from q),
  'once the window has expired, the counter resets and the next request is allowed with remaining = limit-1');

-- --- 15: at most one row ever exists per user --------------------------------
reset role;
select is(
  (select count(*)::int from public.fx_provider_rate_limits where user_id = '00000000-0000-0000-0000-0000000000f1'),
  1, 'at most one row exists for f1 despite 61+ requests');

-- --- 16: deleting the user cascades to remove their quota row ---------------
delete from auth.users where id = '00000000-0000-0000-0000-0000000000f2';
select is(
  (select count(*)::int from public.fx_provider_rate_limits where user_id = '00000000-0000-0000-0000-0000000000f2'),
  0, 'deleting the user cascades to remove their quota row');

-- --- 17: the pre-existing fx_rates grants are unchanged ---------------------
select is(
  (select string_agg(privilege_type, ',' order by privilege_type) from information_schema.role_table_grants
     where table_schema = 'public' and table_name = 'fx_rates' and grantee = 'authenticated'),
  'SELECT',
  'fx_rates grants for authenticated are unchanged (SELECT only)');

select * from finish();
rollback;
