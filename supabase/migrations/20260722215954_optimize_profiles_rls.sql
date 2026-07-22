-- Optimize public.profiles RLS policies (fixes auth_rls_initplan warnings).
-- Wrapping auth.uid() in a scalar subselect — (select auth.uid()) — lets the
-- planner evaluate it once per statement instead of once per row.
-- Same roles, operations and restrictions. No DELETE, no SECURITY DEFINER.

drop policy if exists profiles_select_own on public.profiles;
drop policy if exists profiles_insert_own on public.profiles;
drop policy if exists profiles_update_own on public.profiles;

create policy profiles_select_own
  on public.profiles
  for select
  to authenticated
  using ((select auth.uid()) is not null and id = (select auth.uid()));

create policy profiles_insert_own
  on public.profiles
  for insert
  to authenticated
  with check ((select auth.uid()) is not null and id = (select auth.uid()));

create policy profiles_update_own
  on public.profiles
  for update
  to authenticated
  using ((select auth.uid()) is not null and id = (select auth.uid()))
  with check ((select auth.uid()) is not null and id = (select auth.uid()));
