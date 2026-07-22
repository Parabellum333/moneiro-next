-- Tighten privileges on the account_balances view. Supabase's default
-- privileges granted `authenticated` broad access at CREATE time; the view is
-- read-only, so reduce it to exactly SELECT. anon keeps no access.
revoke all on public.account_balances from authenticated;
revoke all on public.account_balances from anon;
grant select on public.account_balances to authenticated;
