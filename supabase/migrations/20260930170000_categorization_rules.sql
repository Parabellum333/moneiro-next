-- Track C, CI-C1 — household categorization rules.
--
-- A rule says: when a transaction's merchant and/or description contains
-- `pattern` (case-insensitive), propose `category_id`. Rules only ever
-- produce suggestions in the client; nothing here rewrites existing
-- transactions. The category must belong to the same household (composite
-- foreign key), so a rule can never point across households.

create table public.categorization_rules (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  pattern text not null check (char_length(btrim(pattern)) between 1 and 120),
  match_field text not null default 'any' check (match_field in ('merchant', 'description', 'any')),
  category_id uuid not null,
  priority integer not null default 100 check (priority between 0 and 1000),
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint categorization_rules_category_household_fk
    foreign key (category_id, household_id)
    references public.categories (id, household_id) on delete cascade
);

comment on table public.categorization_rules is
  'Track C, CI-C1 — case-insensitive merchant/description patterns that suggest a category. Suggestions only.';

create index categorization_rules_household_idx
  on public.categorization_rules (household_id, priority);

create or replace function public.touch_categorization_rule()
  returns trigger
  language plpgsql
  security invoker
  set search_path = ''
as $$
begin
  if new.household_id is distinct from old.household_id then
    raise exception using errcode = '22023', message = 'a rule cannot move to another household';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function public.touch_categorization_rule() from public, anon, authenticated;

create trigger categorization_rules_touch
  before update on public.categorization_rules
  for each row execute function public.touch_categorization_rule();

alter table public.categorization_rules enable row level security;

create policy categorization_rules_select on public.categorization_rules for select to authenticated
  using (exists (select 1 from public.household_members m
    where m.household_id = categorization_rules.household_id and m.user_id = (select auth.uid())));

create policy categorization_rules_insert on public.categorization_rules for insert to authenticated
  with check (exists (select 1 from public.household_members m
    where m.household_id = categorization_rules.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')));

create policy categorization_rules_update on public.categorization_rules for update to authenticated
  using (exists (select 1 from public.household_members m
    where m.household_id = categorization_rules.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')))
  with check (exists (select 1 from public.household_members m
    where m.household_id = categorization_rules.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')));

create policy categorization_rules_delete on public.categorization_rules for delete to authenticated
  using (exists (select 1 from public.household_members m
    where m.household_id = categorization_rules.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')));

revoke all on public.categorization_rules from anon;
grant select, insert, update, delete on public.categorization_rules to authenticated;
