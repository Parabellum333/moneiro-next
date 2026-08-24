-- Gate 22: explicit, reversible lifecycle verbs for core Money references.
--
-- Archive/restore only changes the reference row's `is_archived` flag. It does
-- not touch transactions, product detail rows, reconciliation history or any
-- amount. Direct flag writes are refused so every API caller uses the same
-- checked lifecycle contract. Both function families remain SECURITY INVOKER:
-- the caller's existing SELECT/UPDATE RLS policies are authoritative.

create or replace function public.guard_account_lifecycle_write()
  returns trigger
  language plpgsql
  security invoker
  set search_path = ''
as $$
begin
  if new.is_archived is distinct from old.is_archived
     and current_setting('app.account_lifecycle_id', true) is distinct from old.id::text then
    raise exception 'account archive state must change through its lifecycle function';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_account_lifecycle_write() from public, anon, authenticated;

create trigger aa_accounts_lifecycle_guard
  before update on public.accounts
  for each row execute function public.guard_account_lifecycle_write();

create or replace function public.archive_account(p_account_id uuid)
  returns void
  language plpgsql
  security invoker
  set search_path = ''
as $$
declare
  v_archived boolean;
  v_rows integer;
begin
  if p_account_id is null then
    raise exception 'account id is required';
  end if;

  select a.is_archived into v_archived
  from public.accounts a
  where a.id = p_account_id
  for update;

  if not found then
    raise exception 'account not found or inaccessible';
  end if;
  if v_archived then
    raise exception 'only an active account can be archived';
  end if;

  perform set_config('app.account_lifecycle_id', p_account_id::text, true);
  begin
    update public.accounts set is_archived = true where id = p_account_id;
    get diagnostics v_rows = row_count;
  exception when others then
    perform set_config('app.account_lifecycle_id', '', true);
    raise;
  end;
  perform set_config('app.account_lifecycle_id', '', true);

  if v_rows <> 1 then
    raise exception 'account lifecycle change not permitted';
  end if;
end;
$$;

create or replace function public.restore_account(p_account_id uuid)
  returns void
  language plpgsql
  security invoker
  set search_path = ''
as $$
declare
  v_archived boolean;
  v_rows integer;
begin
  if p_account_id is null then
    raise exception 'account id is required';
  end if;

  select a.is_archived into v_archived
  from public.accounts a
  where a.id = p_account_id
  for update;

  if not found then
    raise exception 'account not found or inaccessible';
  end if;
  if not v_archived then
    raise exception 'only an archived account can be restored';
  end if;

  perform set_config('app.account_lifecycle_id', p_account_id::text, true);
  begin
    -- The existing accounts_enforce_active_limit trigger remains authoritative
    -- for archived -> active transitions and can reject this restore.
    update public.accounts set is_archived = false where id = p_account_id;
    get diagnostics v_rows = row_count;
  exception when others then
    perform set_config('app.account_lifecycle_id', '', true);
    raise;
  end;
  perform set_config('app.account_lifecycle_id', '', true);

  if v_rows <> 1 then
    raise exception 'account lifecycle change not permitted';
  end if;
end;
$$;

revoke all on function public.archive_account(uuid) from public, anon;
revoke all on function public.restore_account(uuid) from public, anon;
grant execute on function public.archive_account(uuid) to authenticated;
grant execute on function public.restore_account(uuid) to authenticated;

comment on function public.archive_account(uuid) is
  'Gate 22: SECURITY INVOKER soft-archive of one RLS-visible account. No amount, transaction or dependent row changes.';
comment on function public.restore_account(uuid) is
  'Gate 22: SECURITY INVOKER restore of one RLS-visible account. Existing active-account entitlement limits still apply.';

create or replace function public.guard_category_lifecycle_write()
  returns trigger
  language plpgsql
  security invoker
  set search_path = ''
as $$
begin
  if new.is_archived is distinct from old.is_archived
     and current_setting('app.category_lifecycle_id', true) is distinct from old.id::text then
    raise exception 'category archive state must change through its lifecycle function';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_category_lifecycle_write() from public, anon, authenticated;

-- Run after categories_system_guard so the older, more specific system-row
-- error remains stable for any forbidden system-category write.
create trigger zz_categories_lifecycle_guard
  before update on public.categories
  for each row execute function public.guard_category_lifecycle_write();

create or replace function public.archive_category(p_category_id uuid)
  returns void
  language plpgsql
  security invoker
  set search_path = ''
as $$
declare
  v_archived boolean;
  v_system boolean;
  v_rows integer;
begin
  if p_category_id is null then
    raise exception 'category id is required';
  end if;

  select c.is_archived, (c.key is not null or c.is_default)
    into v_archived, v_system
  from public.categories c
  where c.id = p_category_id
  for update;

  if not found then
    raise exception 'category not found or inaccessible';
  end if;
  if v_system then
    raise exception 'a system category cannot be archived or restored';
  end if;
  if v_archived then
    raise exception 'only an active category can be archived';
  end if;

  perform set_config('app.category_lifecycle_id', p_category_id::text, true);
  begin
    update public.categories set is_archived = true where id = p_category_id;
    get diagnostics v_rows = row_count;
  exception when others then
    perform set_config('app.category_lifecycle_id', '', true);
    raise;
  end;
  perform set_config('app.category_lifecycle_id', '', true);

  if v_rows <> 1 then
    raise exception 'category lifecycle change not permitted';
  end if;
end;
$$;

create or replace function public.restore_category(p_category_id uuid)
  returns void
  language plpgsql
  security invoker
  set search_path = ''
as $$
declare
  v_archived boolean;
  v_system boolean;
  v_rows integer;
begin
  if p_category_id is null then
    raise exception 'category id is required';
  end if;

  select c.is_archived, (c.key is not null or c.is_default)
    into v_archived, v_system
  from public.categories c
  where c.id = p_category_id
  for update;

  if not found then
    raise exception 'category not found or inaccessible';
  end if;
  if v_system then
    raise exception 'a system category cannot be archived or restored';
  end if;
  if not v_archived then
    raise exception 'only an archived category can be restored';
  end if;

  perform set_config('app.category_lifecycle_id', p_category_id::text, true);
  begin
    update public.categories set is_archived = false where id = p_category_id;
    get diagnostics v_rows = row_count;
  exception when others then
    perform set_config('app.category_lifecycle_id', '', true);
    raise;
  end;
  perform set_config('app.category_lifecycle_id', '', true);

  if v_rows <> 1 then
    raise exception 'category lifecycle change not permitted';
  end if;
end;
$$;

revoke all on function public.archive_category(uuid) from public, anon;
revoke all on function public.restore_category(uuid) from public, anon;
grant execute on function public.archive_category(uuid) to authenticated;
grant execute on function public.restore_category(uuid) to authenticated;

comment on function public.archive_category(uuid) is
  'Gate 22: SECURITY INVOKER soft-archive of one custom category. Historical references remain unchanged.';
comment on function public.restore_category(uuid) is
  'Gate 22: SECURITY INVOKER restore of one custom category. System categories remain immutable.';
