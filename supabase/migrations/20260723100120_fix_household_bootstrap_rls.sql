-- Fix the infinite RLS recursion on household_members. New migration only.
--
-- Cause: household_members INSERT policy subqueried households, whose SELECT
-- policy subqueries household_members — a mutual households <-> household_members
-- reference that Postgres flags as "infinite recursion detected in policy for
-- relation household_members", making ensure_personal_setup() return 500.
--
-- Fix: the INSERT policy no longer references households (it only checks the
-- caller and role). The household-ownership check moves into a BEFORE INSERT
-- trigger, breaking the cycle without weakening tenant isolation and without
-- SECURITY DEFINER or disabling RLS.
--
-- Only the owner bootstrap is allowed from the browser: a user may insert a
-- single membership for themselves, as 'owner', on a household they created.
-- Future family/shared invitations will go through a separate, controlled RPC —
-- the browser can never add arbitrary members or other roles directly.

drop policy if exists household_members_insert on public.household_members;

-- New INSERT policy: no subquery to households (no recursion). Owner-only,
-- self-only, non-null uid.
create policy household_members_insert on public.household_members
  for insert to authenticated
  with check (
    (select auth.uid()) is not null
    and user_id = (select auth.uid())
    and role = 'owner'
  );

-- Validation trigger: confirms the household exists and is owned by the caller,
-- and re-checks the bootstrap shape. SECURITY INVOKER (RLS applies to its read),
-- fixed empty search_path, and not callable directly.
create or replace function public.check_household_member_bootstrap()
  returns trigger
  language plpgsql
  security invoker
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_created_by uuid;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;
  if new.user_id <> v_uid then
    raise exception 'can only add yourself to a household';
  end if;
  if new.role <> 'owner' then
    raise exception 'only the owner role may be created from the browser';
  end if;

  -- RLS applies to this read: a household the caller did not create is invisible
  -- (created_by branch), so v_created_by is null and the insert is rejected.
  select created_by into v_created_by
  from public.households
  where id = new.household_id;

  if v_created_by is null or v_created_by <> v_uid then
    raise exception 'household not found or not owned by the caller';
  end if;

  return new;
end;
$$;

revoke all on function public.check_household_member_bootstrap() from public;
revoke all on function public.check_household_member_bootstrap() from anon;
revoke all on function public.check_household_member_bootstrap() from authenticated;

create trigger household_members_bootstrap_check
  before insert on public.household_members
  for each row execute function public.check_household_member_bootstrap();
