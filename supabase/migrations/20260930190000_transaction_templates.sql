-- Track C, CI-C6 — household transaction templates ("Coffee 45 MDL").
--
-- A template prefills the quick-add form; saving it as a transaction is
-- still an explicit user action through the normal transaction write path.
-- The account must belong to the household and the currency must be that
-- account's currency (both enforced by composite foreign keys), and the
-- optional category must belong to the household too.

create table public.transaction_templates (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  type text not null check (type in ('expense', 'income')),
  amount numeric(20, 4) not null check (amount > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  account_id uuid not null,
  category_id uuid,
  merchant text check (merchant is null or char_length(merchant) <= 120),
  position integer not null default 0 check (position between 0 and 1000),
  created_at timestamptz not null default now(),
  constraint transaction_templates_account_household_fk
    foreign key (account_id, household_id)
    references public.accounts (id, household_id) on delete cascade,
  constraint transaction_templates_account_currency_fk
    foreign key (account_id, currency)
    references public.accounts (id, currency) on delete cascade,
  constraint transaction_templates_category_household_fk
    foreign key (category_id, household_id)
    references public.categories (id, household_id) on delete set null (category_id)
);

comment on table public.transaction_templates is
  'Track C, CI-C6 — quick-add presets. They only prefill a form; they never create a transaction by themselves.';

create index transaction_templates_household_idx
  on public.transaction_templates (household_id, position);

create or replace function public.guard_transaction_template_household()
  returns trigger
  language plpgsql
  security invoker
  set search_path = ''
as $$
begin
  if new.household_id is distinct from old.household_id then
    raise exception using errcode = '22023', message = 'a template cannot move to another household';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_transaction_template_household() from public, anon, authenticated;

create trigger transaction_templates_household_guard
  before update on public.transaction_templates
  for each row execute function public.guard_transaction_template_household();

alter table public.transaction_templates enable row level security;

create policy transaction_templates_select on public.transaction_templates for select to authenticated
  using (exists (select 1 from public.household_members m
    where m.household_id = transaction_templates.household_id and m.user_id = (select auth.uid())));

create policy transaction_templates_insert on public.transaction_templates for insert to authenticated
  with check (exists (select 1 from public.household_members m
    where m.household_id = transaction_templates.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')));

create policy transaction_templates_update on public.transaction_templates for update to authenticated
  using (exists (select 1 from public.household_members m
    where m.household_id = transaction_templates.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')))
  with check (exists (select 1 from public.household_members m
    where m.household_id = transaction_templates.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')));

create policy transaction_templates_delete on public.transaction_templates for delete to authenticated
  using (exists (select 1 from public.household_members m
    where m.household_id = transaction_templates.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')));

revoke all on public.transaction_templates from anon;
grant select, insert, update, delete on public.transaction_templates to authenticated;
