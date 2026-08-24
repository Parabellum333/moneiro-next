-- Gate 24: checked lifecycle symmetry for planning and import-profile rows.
-- Every transition is RLS-visible, SECURITY INVOKER, target-scoped and
-- reversible without guessing a previous status. No money, currency, date,
-- allocation, mapping or transaction relationship is rewritten.

-- Preserve the exact pre-archive state for multi-state domains. Existing
-- legacy archived rows intentionally remain NULL and cannot be guessed back.
alter table public.savings_goals
  add column archived_from_status text
  check (archived_from_status in ('active', 'paused', 'completed'));
alter table public.savings_goals
  add constraint savings_goals_archive_provenance check (
    (status = 'archived' and archived_from_status is not null)
    or (status <> 'archived' and archived_from_status is null)
  ) not valid;

alter table public.recurring_rules
  add column archived_from_status text
  check (archived_from_status in ('active', 'suspended'));
alter table public.recurring_rules
  add constraint recurring_rules_archive_provenance check (
    (status = 'archived' and archived_from_status is not null)
    or (status <> 'archived' and archived_from_status is null)
  ) not valid;

create or replace function public.guard_planning_lifecycle_write()
  returns trigger language plpgsql security invoker set search_path = ''
as $$
declare v_target text := current_setting('app.planning_lifecycle_id', true);
begin
  if tg_op = 'INSERT' then
    if new.status = 'archived' then
      raise exception 'an archived planning row must be created through its lifecycle function';
    end if;
    return new;
  end if;

  if old.status = 'archived' and v_target is distinct from old.id::text then
    raise exception 'an archived planning row is read-only until restored';
  end if;
  if (old.status = 'archived' or new.status = 'archived')
     and v_target is distinct from old.id::text then
    raise exception 'planning archive state must change through its lifecycle function';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_planning_lifecycle_write() from public, anon, authenticated;

create trigger aa_savings_goals_lifecycle_guard
  before insert or update on public.savings_goals
  for each row execute function public.guard_planning_lifecycle_write();
create trigger aa_recurring_rules_lifecycle_guard
  before insert or update on public.recurring_rules
  for each row execute function public.guard_planning_lifecycle_write();
create trigger aa_budget_periods_lifecycle_guard
  before insert or update on public.budget_periods
  for each row execute function public.guard_planning_lifecycle_write();

create or replace function public.archive_savings_goal(p_goal_id uuid)
  returns void language plpgsql security invoker set search_path = ''
as $$
declare v_goal public.savings_goals; v_rows integer;
begin
  if p_goal_id is null then raise exception 'goal id is required'; end if;
  select * into v_goal from public.savings_goals where id = p_goal_id for update;
  if not found then raise exception 'goal not found or inaccessible'; end if;
  if not exists (select 1 from public.household_members m
    where m.household_id = v_goal.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')
  ) then raise exception 'not a writable member of this household'; end if;
  if v_goal.status = 'archived' then raise exception 'only a non-archived goal can be archived'; end if;
  perform set_config('app.planning_lifecycle_id', p_goal_id::text, true);
  update public.savings_goals
  set archived_from_status = v_goal.status, status = 'archived'
  where id = p_goal_id;
  get diagnostics v_rows = row_count;
  perform set_config('app.planning_lifecycle_id', '', true);
  if v_rows <> 1 then raise exception 'goal lifecycle change not permitted'; end if;
end;
$$;

create or replace function public.restore_savings_goal(p_goal_id uuid)
  returns void language plpgsql security invoker set search_path = ''
as $$
declare v_goal public.savings_goals; v_rows integer;
begin
  if p_goal_id is null then raise exception 'goal id is required'; end if;
  select * into v_goal from public.savings_goals where id = p_goal_id for update;
  if not found then raise exception 'goal not found or inaccessible'; end if;
  if not exists (select 1 from public.household_members m
    where m.household_id = v_goal.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')
  ) then raise exception 'not a writable member of this household'; end if;
  if v_goal.status <> 'archived' then raise exception 'only an archived goal can be restored'; end if;
  if v_goal.archived_from_status is null then raise exception 'the archived goal has no restorable prior status'; end if;
  if v_goal.linked_account_id is not null and exists (
    select 1 from public.accounts a where a.id = v_goal.linked_account_id and a.is_archived
  ) then raise exception 'restore the goal account first'; end if;
  perform set_config('app.planning_lifecycle_id', p_goal_id::text, true);
  update public.savings_goals
  set status = v_goal.archived_from_status, archived_from_status = null
  where id = p_goal_id;
  get diagnostics v_rows = row_count;
  perform set_config('app.planning_lifecycle_id', '', true);
  if v_rows <> 1 then raise exception 'goal lifecycle change not permitted'; end if;
end;
$$;

create or replace function public.archive_recurring_rule(p_rule_id uuid)
  returns void language plpgsql security invoker set search_path = ''
as $$
declare v_rule public.recurring_rules; v_rows integer;
begin
  if p_rule_id is null then raise exception 'recurring rule id is required'; end if;
  select * into v_rule from public.recurring_rules where id = p_rule_id for update;
  if not found then raise exception 'recurring rule not found or inaccessible'; end if;
  if not exists (select 1 from public.household_members m
    where m.household_id = v_rule.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')
  ) then raise exception 'not a writable member of this household'; end if;
  if v_rule.status = 'archived' then raise exception 'only a non-archived recurring rule can be archived'; end if;
  perform set_config('app.planning_lifecycle_id', p_rule_id::text, true);
  update public.recurring_rules
  set archived_from_status = v_rule.status, status = 'archived'
  where id = p_rule_id;
  get diagnostics v_rows = row_count;
  perform set_config('app.planning_lifecycle_id', '', true);
  if v_rows <> 1 then raise exception 'recurring rule lifecycle change not permitted'; end if;
end;
$$;

create or replace function public.restore_recurring_rule(p_rule_id uuid)
  returns void language plpgsql security invoker set search_path = ''
as $$
declare v_rule public.recurring_rules; v_rows integer;
begin
  if p_rule_id is null then raise exception 'recurring rule id is required'; end if;
  select * into v_rule from public.recurring_rules where id = p_rule_id for update;
  if not found then raise exception 'recurring rule not found or inaccessible'; end if;
  if not exists (select 1 from public.household_members m
    where m.household_id = v_rule.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')
  ) then raise exception 'not a writable member of this household'; end if;
  if v_rule.status <> 'archived' then raise exception 'only an archived recurring rule can be restored'; end if;
  if v_rule.archived_from_status is null then raise exception 'the archived recurring rule has no restorable prior status'; end if;
  if exists (select 1 from public.accounts a
    where a.id in (v_rule.account_id, v_rule.to_account_id) and a.is_archived
  ) then raise exception 'restore the recurring rule accounts first'; end if;
  perform set_config('app.planning_lifecycle_id', p_rule_id::text, true);
  update public.recurring_rules
  set status = v_rule.archived_from_status, archived_from_status = null
  where id = p_rule_id;
  get diagnostics v_rows = row_count;
  perform set_config('app.planning_lifecycle_id', '', true);
  if v_rows <> 1 then raise exception 'recurring rule lifecycle change not permitted'; end if;
end;
$$;

create or replace function public.archive_budget_period(p_period_id uuid)
  returns void language plpgsql security invoker set search_path = ''
as $$
declare v_status text; v_household uuid; v_rows integer;
begin
  if p_period_id is null then raise exception 'budget period id is required'; end if;
  select status, household_id into v_status, v_household
    from public.budget_periods where id = p_period_id for update;
  if not found then raise exception 'budget period not found or inaccessible'; end if;
  if not exists (select 1 from public.household_members m
    where m.household_id = v_household and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')
  ) then raise exception 'not a writable member of this household'; end if;
  if v_status <> 'active' then raise exception 'only an active budget period can be archived'; end if;
  perform set_config('app.planning_lifecycle_id', p_period_id::text, true);
  update public.budget_periods set status = 'archived' where id = p_period_id;
  get diagnostics v_rows = row_count;
  perform set_config('app.planning_lifecycle_id', '', true);
  if v_rows <> 1 then raise exception 'budget lifecycle change not permitted'; end if;
end;
$$;

create or replace function public.restore_budget_period(p_period_id uuid)
  returns void language plpgsql security invoker set search_path = ''
as $$
declare v_period public.budget_periods; v_rows integer;
begin
  if p_period_id is null then raise exception 'budget period id is required'; end if;
  select * into v_period from public.budget_periods where id = p_period_id for update;
  if not found then raise exception 'budget period not found or inaccessible'; end if;
  if not exists (select 1 from public.household_members m
    where m.household_id = v_period.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')
  ) then raise exception 'not a writable member of this household'; end if;
  if v_period.status <> 'archived' then raise exception 'only an archived budget period can be restored'; end if;
  if exists (select 1 from public.budget_periods p
    where p.household_id = v_period.household_id and p.month = v_period.month
      and p.status = 'active'
  ) then raise exception 'an active budget already exists for this month'; end if;
  perform set_config('app.planning_lifecycle_id', p_period_id::text, true);
  update public.budget_periods set status = 'active' where id = p_period_id;
  get diagnostics v_rows = row_count;
  perform set_config('app.planning_lifecycle_id', '', true);
  if v_rows <> 1 then raise exception 'budget lifecycle change not permitted'; end if;
end;
$$;

create or replace function public.guard_budget_allocation_parent()
  returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if not exists (select 1 from public.budget_periods p
    where p.id = new.period_id and p.status = 'active'
  ) then raise exception 'an archived budget period is read-only until restored'; end if;
  return new;
end;
$$;
revoke all on function public.guard_budget_allocation_parent() from public, anon, authenticated;
create trigger aa_budget_allocations_active_parent
  before insert or update on public.budget_allocations
  for each row execute function public.guard_budget_allocation_parent();

-- Reserve events are virtual money. Both directions re-check that the derived
-- reserve remains non-negative and cannot exceed the current account balance.
create or replace function public.archive_goal_reserve_event(p_event_id uuid)
  returns void language plpgsql security invoker set search_path = ''
as $$
declare
  v_e public.goal_reserve_events;
  v_effect numeric(20,4);
  v_goal_total numeric(20,4);
  v_account_total numeric(20,4);
  v_balance numeric(20,4);
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  if p_event_id is null then raise exception 'reserve event id is required'; end if;
  select * into v_e from public.goal_reserve_events where id = p_event_id for update;
  if not found then raise exception 'reserve event not found or inaccessible'; end if;
  if not exists (select 1 from public.household_members m
    where m.household_id = v_e.household_id and m.user_id = v_uid
      and m.role in ('owner', 'admin', 'member')
  ) then raise exception 'not a writable member of this household'; end if;
  if v_e.is_archived then raise exception 'only an active reserve event can be archived'; end if;
  perform 1 from public.accounts where id = v_e.account_id for update;
  perform 1 from public.savings_goals where id = v_e.goal_id for update;

  v_effect := case v_e.event_type when 'reserve' then v_e.amount
    when 'release' then -v_e.amount else v_e.amount end;
  select coalesce(sum(case event_type when 'reserve' then amount
    when 'release' then -amount else amount end), 0)
    into v_goal_total from public.goal_reserve_events
    where goal_id = v_e.goal_id and not is_archived;
  select coalesce(sum(case event_type when 'reserve' then amount
    when 'release' then -amount else amount end), 0)
    into v_account_total from public.goal_reserve_events
    where account_id = v_e.account_id and not is_archived;
  select coalesce(balance, 0) into v_balance
    from public.account_balances where account_id = v_e.account_id;

  v_goal_total := v_goal_total - v_effect;
  v_account_total := v_account_total - v_effect;
  if v_goal_total < 0 then raise exception 'the lifecycle change would make the goal reserve negative'; end if;
  if v_account_total < 0 then raise exception 'the lifecycle change would make the account reserve negative'; end if;
  if v_account_total > v_balance then raise exception 'the lifecycle change would exceed the account balance'; end if;

  perform set_config('app.savings_ctx', 'on', true);
  update public.goal_reserve_events set is_archived = true where id = p_event_id;
end;
$$;

create or replace function public.restore_goal_reserve_event(p_event_id uuid)
  returns void language plpgsql security invoker set search_path = ''
as $$
declare
  v_e public.goal_reserve_events;
  v_effect numeric(20,4);
  v_goal_total numeric(20,4);
  v_account_total numeric(20,4);
  v_balance numeric(20,4);
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  if p_event_id is null then raise exception 'reserve event id is required'; end if;
  select * into v_e from public.goal_reserve_events where id = p_event_id for update;
  if not found then raise exception 'reserve event not found or inaccessible'; end if;
  if not exists (select 1 from public.household_members m
    where m.household_id = v_e.household_id and m.user_id = v_uid
      and m.role in ('owner', 'admin', 'member')
  ) then raise exception 'not a writable member of this household'; end if;
  if not v_e.is_archived then raise exception 'only an archived reserve event can be restored'; end if;
  perform 1 from public.accounts where id = v_e.account_id for update;
  perform 1 from public.savings_goals where id = v_e.goal_id for update;
  if exists (select 1 from public.accounts where id = v_e.account_id and is_archived)
    then raise exception 'restore the reserve account first'; end if;
  if exists (select 1 from public.savings_goals where id = v_e.goal_id and status = 'archived')
    then raise exception 'restore the goal first'; end if;

  v_effect := case v_e.event_type when 'reserve' then v_e.amount
    when 'release' then -v_e.amount else v_e.amount end;
  select coalesce(sum(case event_type when 'reserve' then amount
    when 'release' then -amount else amount end), 0)
    into v_goal_total from public.goal_reserve_events
    where goal_id = v_e.goal_id and not is_archived;
  select coalesce(sum(case event_type when 'reserve' then amount
    when 'release' then -amount else amount end), 0)
    into v_account_total from public.goal_reserve_events
    where account_id = v_e.account_id and not is_archived;
  select coalesce(balance, 0) into v_balance
    from public.account_balances where account_id = v_e.account_id;

  v_goal_total := v_goal_total + v_effect;
  v_account_total := v_account_total + v_effect;
  if v_goal_total < 0 then raise exception 'the lifecycle change would make the goal reserve negative'; end if;
  if v_account_total < 0 then raise exception 'the lifecycle change would make the account reserve negative'; end if;
  if v_account_total > v_balance then raise exception 'the lifecycle change would exceed the account balance'; end if;

  perform set_config('app.savings_ctx', 'on', true);
  update public.goal_reserve_events set is_archived = false where id = p_event_id;
end;
$$;

-- Interest owns one to three transaction legs. Restore is all-or-nothing and
-- refuses any mismatched leg state or an archived savings account.
create or replace function public.archive_savings_interest(p_event_id uuid)
  returns void language plpgsql security invoker set search_path = ''
as $$
declare
  v_e public.savings_interest_events;
  v_expected integer;
  v_matching integer;
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  if p_event_id is null then raise exception 'interest event id is required'; end if;
  select * into v_e from public.savings_interest_events where id = p_event_id for update;
  if not found then raise exception 'interest event not found or inaccessible'; end if;
  if not exists (select 1 from public.household_members m
    where m.household_id = v_e.household_id and m.user_id = v_uid
      and m.role in ('owner', 'admin', 'member')
  ) then raise exception 'not a writable member of this household'; end if;
  if v_e.is_archived then raise exception 'only an active interest event can be archived'; end if;
  perform 1 from public.accounts where id = v_e.savings_account_id for update;

  v_expected := 1 + (case when v_e.withholding_transaction_id is null then 0 else 1 end)
                  + (case when v_e.fee_transaction_id is null then 0 else 1 end);
  select count(*) into v_matching from public.transactions t
  where t.id in (v_e.income_transaction_id, v_e.withholding_transaction_id, v_e.fee_transaction_id)
    and not t.is_archived;
  if v_matching <> v_expected then
    raise exception 'interest transaction legs are not in one restorable lifecycle state';
  end if;

  perform set_config('app.savings_ctx', 'on', true);
  update public.transactions set is_archived = true
  where id in (v_e.income_transaction_id, v_e.withholding_transaction_id, v_e.fee_transaction_id)
    and id is not null;
  update public.savings_interest_events set is_archived = true where id = p_event_id;
end;
$$;

create or replace function public.restore_savings_interest(p_event_id uuid)
  returns void language plpgsql security invoker set search_path = ''
as $$
declare
  v_e public.savings_interest_events;
  v_expected integer;
  v_matching integer;
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  if p_event_id is null then raise exception 'interest event id is required'; end if;
  select * into v_e from public.savings_interest_events where id = p_event_id for update;
  if not found then raise exception 'interest event not found or inaccessible'; end if;
  if not exists (select 1 from public.household_members m
    where m.household_id = v_e.household_id and m.user_id = v_uid
      and m.role in ('owner', 'admin', 'member')
  ) then raise exception 'not a writable member of this household'; end if;
  if not v_e.is_archived then raise exception 'only an archived interest event can be restored'; end if;
  perform 1 from public.accounts where id = v_e.savings_account_id for update;
  if exists (select 1 from public.accounts
    where id = v_e.savings_account_id and is_archived
  ) then raise exception 'restore the savings account first'; end if;

  v_expected := 1 + (case when v_e.withholding_transaction_id is null then 0 else 1 end)
                  + (case when v_e.fee_transaction_id is null then 0 else 1 end);
  select count(*) into v_matching from public.transactions t
  where t.id in (v_e.income_transaction_id, v_e.withholding_transaction_id, v_e.fee_transaction_id)
    and t.is_archived;
  if v_matching <> v_expected then
    raise exception 'interest transaction legs are not in one restorable lifecycle state';
  end if;

  perform set_config('app.savings_ctx', 'on', true);
  update public.transactions set is_archived = false
  where id in (v_e.income_transaction_id, v_e.withholding_transaction_id, v_e.fee_transaction_id)
    and id is not null;
  update public.savings_interest_events set is_archived = false where id = p_event_id;
end;
$$;

-- Import profiles use a boolean lifecycle but active names are unique. Restore
-- reports the conflict and never silently renames or overwrites a profile.
create or replace function public.guard_import_profile_lifecycle_write()
  returns trigger language plpgsql security invoker set search_path = ''
as $$
declare v_target text := current_setting('app.import_profile_lifecycle_id', true);
begin
  if tg_op = 'INSERT' then
    if new.is_archived then raise exception 'an import profile cannot be created archived'; end if;
    return new;
  end if;
  if old.is_archived and v_target is distinct from old.id::text then
    raise exception 'an archived import profile is read-only until restored';
  end if;
  if new.is_archived is distinct from old.is_archived
     and v_target is distinct from old.id::text then
    raise exception 'import profile archive state must change through its lifecycle function';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_import_profile_lifecycle_write() from public, anon, authenticated;
create trigger aa_statement_import_profiles_lifecycle_guard
  before insert or update on public.statement_import_profiles
  for each row execute function public.guard_import_profile_lifecycle_write();

create or replace function public.archive_statement_import_profile(p_profile_id uuid)
  returns void language plpgsql security invoker set search_path = ''
as $$
declare v_archived boolean; v_household uuid; v_rows integer;
begin
  if p_profile_id is null then raise exception 'import profile id is required'; end if;
  select is_archived, household_id into v_archived, v_household from public.statement_import_profiles
    where id = p_profile_id for update;
  if not found then raise exception 'import profile not found or inaccessible'; end if;
  if not exists (select 1 from public.household_members m
    where m.household_id = v_household and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')
  ) then raise exception 'not a writable member of this household'; end if;
  if v_archived then raise exception 'only an active import profile can be archived'; end if;
  perform set_config('app.import_profile_lifecycle_id', p_profile_id::text, true);
  update public.statement_import_profiles set is_archived = true where id = p_profile_id;
  get diagnostics v_rows = row_count;
  perform set_config('app.import_profile_lifecycle_id', '', true);
  if v_rows <> 1 then raise exception 'import profile lifecycle change not permitted'; end if;
end;
$$;

create or replace function public.restore_statement_import_profile(p_profile_id uuid)
  returns void language plpgsql security invoker set search_path = ''
as $$
declare v_profile public.statement_import_profiles; v_rows integer;
begin
  if p_profile_id is null then raise exception 'import profile id is required'; end if;
  select * into v_profile from public.statement_import_profiles where id = p_profile_id for update;
  if not found then raise exception 'import profile not found or inaccessible'; end if;
  if not exists (select 1 from public.household_members m
    where m.household_id = v_profile.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')
  ) then raise exception 'not a writable member of this household'; end if;
  if not v_profile.is_archived then raise exception 'only an archived import profile can be restored'; end if;
  if v_profile.account_id is not null and exists (
    select 1 from public.accounts a where a.id = v_profile.account_id and a.is_archived
  ) then raise exception 'restore the profile account first'; end if;
  if exists (select 1 from public.statement_import_profiles p
    where p.household_id = v_profile.household_id
      and p.account_id is not distinct from v_profile.account_id
      and lower(p.name) = lower(v_profile.name) and not p.is_archived
  ) then raise exception 'an active import profile already uses this name'; end if;
  perform set_config('app.import_profile_lifecycle_id', p_profile_id::text, true);
  update public.statement_import_profiles set is_archived = false where id = p_profile_id;
  get diagnostics v_rows = row_count;
  perform set_config('app.import_profile_lifecycle_id', '', true);
  if v_rows <> 1 then raise exception 'import profile lifecycle change not permitted'; end if;
end;
$$;

-- Public wrappers only; helpers and trigger functions remain unreachable.
revoke all on function public.archive_savings_goal(uuid) from public, anon;
revoke all on function public.restore_savings_goal(uuid) from public, anon;
revoke all on function public.archive_recurring_rule(uuid) from public, anon;
revoke all on function public.restore_recurring_rule(uuid) from public, anon;
revoke all on function public.archive_budget_period(uuid) from public, anon;
revoke all on function public.restore_budget_period(uuid) from public, anon;
revoke all on function public.archive_goal_reserve_event(uuid) from public, anon;
revoke all on function public.restore_goal_reserve_event(uuid) from public, anon;
revoke all on function public.archive_savings_interest(uuid) from public, anon;
revoke all on function public.restore_savings_interest(uuid) from public, anon;
revoke all on function public.archive_statement_import_profile(uuid) from public, anon;
revoke all on function public.restore_statement_import_profile(uuid) from public, anon;

grant execute on function public.archive_savings_goal(uuid) to authenticated;
grant execute on function public.restore_savings_goal(uuid) to authenticated;
grant execute on function public.archive_recurring_rule(uuid) to authenticated;
grant execute on function public.restore_recurring_rule(uuid) to authenticated;
grant execute on function public.archive_budget_period(uuid) to authenticated;
grant execute on function public.restore_budget_period(uuid) to authenticated;
grant execute on function public.archive_goal_reserve_event(uuid) to authenticated;
grant execute on function public.restore_goal_reserve_event(uuid) to authenticated;
grant execute on function public.archive_savings_interest(uuid) to authenticated;
grant execute on function public.restore_savings_interest(uuid) to authenticated;
grant execute on function public.archive_statement_import_profile(uuid) to authenticated;
grant execute on function public.restore_statement_import_profile(uuid) to authenticated;

-- The existing bounded history RPCs already return is_archived and the UI has
-- archived-row semantics, but their predicates made those rows unreachable.
-- Preserve their signatures/grants and remove exactly that stale predicate.
do $gate24_history$
declare
  v_goal_definition text;
  v_interest_definition text;
begin
  select pg_get_functiondef(
    'public.list_goal_reserve_events_page(uuid,uuid,integer,date,timestamptz,uuid)'::regprocedure
  ) into v_goal_definition;
  select pg_get_functiondef(
    'public.list_savings_interest_events_page(uuid,uuid,integer,date,timestamptz,uuid)'::regprocedure
  ) into v_interest_definition;
  if position('    and not e.is_archived' in v_goal_definition) = 0
     or position('    and not e.is_archived' in v_interest_definition) = 0 then
    raise exception 'Gate 24 history predicate contract changed';
  end if;
  execute replace(v_goal_definition, E'    and not e.is_archived\n', '');
  execute replace(v_interest_definition, E'    and not e.is_archived\n', '');
end;
$gate24_history$;
