-- Track C, CI-C2 — subcategories and transaction tags.
--
-- Subcategories: a custom category may sit under one parent of the same kind
-- in the same household, one level deep. A transaction still belongs to
-- exactly one category, so totals never count a transaction twice; grouping
-- a child under its parent is presentation only. System categories stay flat
-- (they can be parents, never children).
--
-- Tags: free labels on a transaction ("vacation", "work"), normalized to
-- lower case, unique per transaction, same household as the transaction.
-- Tags never change amounts or categories.

alter table public.categories
  add column parent_id uuid;

alter table public.categories
  add constraint categories_parent_household_fk
    foreign key (parent_id, household_id)
    references public.categories (id, household_id) on delete set null (parent_id),
  add constraint categories_parent_not_self check (parent_id is null or parent_id <> id);

create index categories_parent_idx on public.categories (parent_id) where parent_id is not null;

create or replace function public.guard_category_parent()
  returns trigger
  language plpgsql
  security invoker
  set search_path = ''
as $$
declare
  v_parent_kind text;
  v_parent_parent uuid;
begin
  if new.parent_id is null then
    return new;
  end if;
  if new.key is not null or new.is_default then
    raise exception using errcode = '22023', message = 'a system category cannot be a subcategory';
  end if;
  select c.kind, c.parent_id into v_parent_kind, v_parent_parent
  from public.categories c
  where c.id = new.parent_id;
  if v_parent_kind is distinct from new.kind then
    raise exception using errcode = '22023', message = 'a subcategory must have the same kind as its parent';
  end if;
  if v_parent_parent is not null then
    raise exception using errcode = '22023', message = 'subcategories are one level deep';
  end if;
  if exists (select 1 from public.categories c where c.parent_id = new.id) then
    raise exception using errcode = '22023', message = 'a category with subcategories cannot become a subcategory';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_category_parent() from public, anon, authenticated;

create trigger categories_parent_guard
  before insert or update of parent_id, kind on public.categories
  for each row execute function public.guard_category_parent();

create table public.transaction_tags (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  transaction_id uuid not null,
  tag text not null check (
    char_length(tag) between 1 and 30
    and tag = lower(tag)
    and tag !~ '\s'
  ),
  created_at timestamptz not null default now(),
  constraint transaction_tags_transaction_household_fk
    foreign key (transaction_id, household_id)
    references public.transactions (id, household_id) on delete cascade,
  constraint transaction_tags_uk unique (transaction_id, tag)
);

comment on table public.transaction_tags is
  'Track C, CI-C2 — lower-case labels on transactions. Presentation and filtering only; never money.';

create index transaction_tags_household_tag_idx on public.transaction_tags (household_id, tag);

alter table public.transaction_tags enable row level security;

create policy transaction_tags_select on public.transaction_tags for select to authenticated
  using (exists (select 1 from public.household_members m
    where m.household_id = transaction_tags.household_id and m.user_id = (select auth.uid())));

create policy transaction_tags_insert on public.transaction_tags for insert to authenticated
  with check (exists (select 1 from public.household_members m
    where m.household_id = transaction_tags.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')));

create policy transaction_tags_delete on public.transaction_tags for delete to authenticated
  using (exists (select 1 from public.household_members m
    where m.household_id = transaction_tags.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')));

revoke all on public.transaction_tags from anon;
grant select, insert, delete on public.transaction_tags to authenticated;
