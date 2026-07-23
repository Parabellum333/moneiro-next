-- Etapa 3C.4 fix — save_savings_goal could not resolve the household when
-- creating a virtual-reserve goal (no linked account, no goal id yet). Add an
-- explicit p_household_id (used only for that case). The membership check still
-- authorizes it, so a caller can never target a household they are not a
-- writable member of. Forward-only: drops the previous overload, recreates it.

drop function if exists public.save_savings_goal(
  uuid, text, text, text, text, text, text, date, uuid, boolean, int, text, text);

create or replace function public.save_savings_goal(
  p_goal_id uuid,
  p_title text,
  p_goal_type text,
  p_currency text,
  p_target_amount text,
  p_funding_mode text,
  p_priority text default 'medium',
  p_target_date date default null,
  p_linked_account_id uuid default null,
  p_include_in_safe_to_spend boolean default true,
  p_emergency_months int default null,
  p_status text default 'active',
  p_note text default null,
  p_household_id uuid default null
) returns uuid
  language plpgsql
  security invoker
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_household uuid;
  v_acc public.accounts;
  v_goal uuid;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;

  -- Resolve the household: from the goal (update), the linked account (dedicated
  -- create), or the explicit household (virtual create). Authorization below
  -- guarantees the caller is a writable member of whichever it resolves to.
  if p_goal_id is not null then
    select household_id into v_household from public.savings_goals where id = p_goal_id;
    if v_household is null then
      raise exception 'goal not found';
    end if;
  elsif p_linked_account_id is not null then
    select household_id into v_household from public.accounts where id = p_linked_account_id;
    if v_household is null then
      raise exception 'account not found';
    end if;
  elsif p_household_id is not null then
    v_household := p_household_id;
  else
    raise exception 'a household could not be resolved (provide a goal, an account or a household)';
  end if;

  if not exists (
    select 1 from public.household_members m
    where m.household_id = v_household and m.user_id = v_uid
      and m.role in ('owner', 'admin', 'member')
  ) then
    raise exception 'not a writable member of this household';
  end if;

  if p_funding_mode = 'dedicated_account' and p_linked_account_id is null then
    raise exception 'a dedicated goal needs a linked account';
  end if;
  if p_funding_mode = 'virtual_reserve' and p_linked_account_id is not null then
    raise exception 'a virtual-reserve goal must not link an account';
  end if;

  if p_goal_id is null then
    insert into public.savings_goals (
      household_id, title, goal_type, currency, target_amount, target_date,
      priority, funding_mode, linked_account_id, status, include_in_safe_to_spend,
      emergency_months, note
    ) values (
      v_household, p_title, p_goal_type, p_currency, p_target_amount::numeric(20, 4),
      p_target_date, coalesce(p_priority, 'medium'), p_funding_mode, p_linked_account_id,
      coalesce(p_status, 'active'), p_include_in_safe_to_spend, p_emergency_months, p_note
    ) returning id into v_goal;
  else
    update public.savings_goals set
      title = p_title, goal_type = p_goal_type, currency = p_currency,
      target_amount = p_target_amount::numeric(20, 4), target_date = p_target_date,
      priority = coalesce(p_priority, 'medium'), funding_mode = p_funding_mode,
      linked_account_id = p_linked_account_id, status = coalesce(p_status, 'active'),
      include_in_safe_to_spend = p_include_in_safe_to_spend,
      emergency_months = p_emergency_months, note = p_note
    where id = p_goal_id
    returning id into v_goal;
  end if;

  if p_funding_mode = 'dedicated_account' and p_linked_account_id is not null then
    select * into v_acc from public.accounts where id = p_linked_account_id;
    if v_acc.is_liability is distinct from false then
      raise exception 'a liability account cannot back a goal';
    end if;
    update public.accounts set available_for_spending = false where id = p_linked_account_id;
  end if;

  return v_goal;
end;
$$;
revoke all on function public.save_savings_goal(
  uuid, text, text, text, text, text, text, date, uuid, boolean, int, text, text, uuid) from public;
revoke all on function public.save_savings_goal(
  uuid, text, text, text, text, text, text, date, uuid, boolean, int, text, text, uuid) from anon;
grant execute on function public.save_savings_goal(
  uuid, text, text, text, text, text, text, date, uuid, boolean, int, text, text, uuid) to authenticated;
