-- Security Gate 5S.7c.1b — corrective migration. Discovered while building the
-- first real-HTTP test of the fx-rates Edge Function against the local stack
-- (previously nothing ever exercised its real runtime path — see
-- docs/security.md 5S.7c.1a/5S.7c.1b): `service_role`'s BYPASSRLS attribute
-- skips Row Level Security, but — exactly like fx_provider_rate_limits before
-- its own grant was added in 20260728202158_fx_provider_rate_limit.sql —
-- BYPASSRLS is not a substitute for an ordinary table GRANT. Neither
-- fx_rates nor fx_sync_state (created in
-- 20260724143900_fx_rates_engine.sql, Etapa 3C.6) ever granted service_role
-- SELECT/INSERT/UPDATE, so the Edge Function's own service-role client could
-- never actually read or write its own cache — a pre-existing bug, unrelated
-- to and predating the rate limiter, now fixed here without touching the
-- original migration.
--
-- No RLS change, no policy change, no schema change: this migration is
-- GRANT-only. fx_rates keeps its existing `authenticated` SELECT-only policy
-- and grant; anon/authenticated grants are completely untouched.
--
-- ===========================================================================
-- ROLLBACK (manual, in reverse order — does not touch fx_rates/fx_sync_state
-- data, columns, RLS, or any other existing object):
--
--   revoke insert, update on table public.fx_sync_state from service_role;
--   revoke select on table public.fx_sync_state from service_role;
--   revoke insert, update on table public.fx_rates from service_role;
--   revoke select on table public.fx_rates from service_role;
-- ===========================================================================

-- fx_rates: the Edge Function reads it (cache/backfill lookups) and writes it
-- (upsert on a real provider fetch). No DELETE — nothing ever deletes a rate.
grant select, insert, update on table public.fx_rates to service_role;

-- fx_sync_state: the Edge Function reads it (cooldown check) and writes it
-- (recordSync upsert after every real attempt). No DELETE here either.
grant select, insert, update on table public.fx_sync_state to service_role;
