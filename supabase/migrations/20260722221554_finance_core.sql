-- Moneiro finance core: households, members, accounts, categories, transactions.
-- Money is stored as PostgreSQL numeric (never float). Balances are derived,
-- not duplicated. All exposed tables have RLS; no anon access, no DELETE from
-- the browser, no SECURITY DEFINER. Authorization is membership/ownership based.

-- ===========================================================================
-- Households (a personal financial space; family members come later)
-- ===========================================================================
create table if not exists public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Personal',
  created_by uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint households_name_len check (char_length(name) between 1 and 80)
);

create table if not exists public.household_members (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'member', 'viewer')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (household_id, user_id)
);

-- ===========================================================================
-- Accounts
-- ===========================================================================
create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null,
  type text not null check (
    type in ('cash', 'checking', 'savings', 'card', 'loan',
             'investment', 'ewallet', 'other')
  ),
  currency text not null,
  initial_balance numeric(20, 4) not null default 0,
  institution text,
  include_in_net_worth boolean not null default true,
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint accounts_name_len check (char_length(name) between 1 and 80),
  constraint accounts_currency_fmt check (currency ~ '^[A-Z]{3}$'),
  constraint accounts_institution_len
    check (institution is null or char_length(institution) <= 120)
);

-- ===========================================================================
-- Categories — stable keys in the DB, translated in i18n (never store text)
-- ===========================================================================
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  -- Stable key for default categories (translated in the app). Custom
  -- categories use `name` and leave `key` null.
  key text,
  name text,
  kind text not null check (kind in ('income', 'expense')),
  is_default boolean not null default false,
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint categories_key_fmt
    check (key is null or key ~ '^[a-z][a-z0-9_]{0,48}$'),
  constraint categories_name_len
    check (name is null or char_length(name) between 1 and 60),
  -- Either a default (has key) or a custom category (has name).
  constraint categories_identity check (key is not null or name is not null)
);

-- One default category per key per household (idempotent seeding).
create unique index if not exists categories_household_key_uk
  on public.categories (household_id, key) where key is not null;

-- ===========================================================================
-- Transactions — income / expense / transfer / adjustment.
-- Original amount + currency are kept, plus the base-currency snapshot
-- (base_currency, exchange_rate, base_amount). The rate is a snapshot and is
-- never rewritten retroactively. Transfers keep both legs' amounts + the
-- effective rate in a single row, so create/update is atomic. Splits are
-- prepared in a separate table without changing the current UI.
-- ===========================================================================
create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  type text not null check (type in ('income', 'expense', 'transfer', 'adjustment')),
  status text not null default 'cleared' check (status in ('pending', 'cleared')),
  source text not null default 'manual' check (source in ('manual', 'import', 'receipt')),

  account_id uuid not null references public.accounts (id) on delete restrict,
  category_id uuid references public.categories (id) on delete set null,

  amount numeric(20, 4) not null,
  currency text not null,

  -- Base-currency snapshot (household base). Optional until a rate is known.
  base_currency text,
  exchange_rate numeric(20, 8),
  base_amount numeric(20, 4),

  -- Transfer destination leg (null unless type = 'transfer').
  to_account_id uuid references public.accounts (id) on delete restrict,
  to_amount numeric(20, 4),
  to_currency text,

  merchant text,
  description text,
  occurred_at date not null,
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint transactions_amount_nonzero check (amount <> 0),
  -- Magnitudes are positive except adjustments, which may correct up or down.
  constraint transactions_amount_sign check (type = 'adjustment' or amount > 0),
  constraint transactions_currency_fmt check (currency ~ '^[A-Z]{3}$'),
  constraint transactions_base_currency_fmt
    check (base_currency is null or base_currency ~ '^[A-Z]{3}$'),
  constraint transactions_to_currency_fmt
    check (to_currency is null or to_currency ~ '^[A-Z]{3}$'),
  constraint transactions_rate_positive
    check (exchange_rate is null or exchange_rate > 0),
  constraint transactions_merchant_len
    check (merchant is null or char_length(merchant) <= 120),
  constraint transactions_description_len
    check (description is null or char_length(description) <= 500),
  -- Transfer shape: destination leg present and distinct only for transfers.
  constraint transactions_transfer_shape check (
    (type = 'transfer'
      and to_account_id is not null and to_amount is not null and to_amount > 0
      and to_currency is not null and to_account_id <> account_id)
    or
    (type <> 'transfer'
      and to_account_id is null and to_amount is null and to_currency is null)
  ),
  -- Transfers and adjustments carry no category.
  constraint transactions_category_shape
    check (type not in ('transfer', 'adjustment') or category_id is null)
);

-- Prepared for future split transactions (no UI yet).
create table if not exists public.transaction_splits (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.transactions (id) on delete cascade,
  category_id uuid references public.categories (id) on delete set null,
  amount numeric(20, 4) not null,
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint transaction_splits_amount_positive check (amount > 0),
  constraint transaction_splits_description_len
    check (description is null or char_length(description) <= 500)
);

-- ===========================================================================
-- Indexes for the common lookups (household, account, date)
-- ===========================================================================
create index if not exists household_members_user_idx
  on public.household_members (user_id);
create index if not exists accounts_household_idx
  on public.accounts (household_id);
create index if not exists accounts_household_active_idx
  on public.accounts (household_id) where is_archived = false;
create index if not exists categories_household_idx
  on public.categories (household_id);
create index if not exists transactions_household_idx
  on public.transactions (household_id);
create index if not exists transactions_account_idx
  on public.transactions (account_id);
create index if not exists transactions_to_account_idx
  on public.transactions (to_account_id) where to_account_id is not null;
create index if not exists transactions_household_date_idx
  on public.transactions (household_id, occurred_at desc);
create index if not exists transaction_splits_txn_idx
  on public.transaction_splits (transaction_id);

-- ===========================================================================
-- updated_at triggers (reuse public.set_updated_at from the profiles migration)
-- ===========================================================================
create trigger households_set_updated_at before update on public.households
  for each row execute function public.set_updated_at();
create trigger household_members_set_updated_at before update on public.household_members
  for each row execute function public.set_updated_at();
create trigger accounts_set_updated_at before update on public.accounts
  for each row execute function public.set_updated_at();
create trigger categories_set_updated_at before update on public.categories
  for each row execute function public.set_updated_at();
create trigger transactions_set_updated_at before update on public.transactions
  for each row execute function public.set_updated_at();
create trigger transaction_splits_set_updated_at before update on public.transaction_splits
  for each row execute function public.set_updated_at();

-- ===========================================================================
-- Derived balances view. security_invoker = on so the caller's RLS applies
-- (a plain view would run as owner and bypass RLS). Balance is computed from
-- initial_balance + the real transactions, in the account's own currency.
-- ===========================================================================
create view public.account_balances
  with (security_invoker = on) as
select
  a.id as account_id,
  a.household_id,
  a.currency,
  (a.initial_balance + coalesce(sum(
    case
      when t.type = 'income' then t.amount
      when t.type = 'adjustment' then t.amount
      when t.type = 'expense' then -t.amount
      when t.type = 'transfer' and t.account_id = a.id then -t.amount
      when t.type = 'transfer' and t.to_account_id = a.id then t.to_amount
      else 0
    end
  ), 0))::numeric(20, 4) as balance
from public.accounts a
left join public.transactions t
  on (t.account_id = a.id or t.to_account_id = a.id)
  and t.is_archived = false
group by a.id, a.household_id, a.currency, a.initial_balance;

-- ===========================================================================
-- Data API privileges (handled separately from RLS). anon gets nothing.
-- ===========================================================================
revoke all on table public.households from anon, authenticated;
revoke all on table public.household_members from anon, authenticated;
revoke all on table public.accounts from anon, authenticated;
revoke all on table public.categories from anon, authenticated;
revoke all on table public.transactions from anon, authenticated;
revoke all on table public.transaction_splits from anon, authenticated;

grant select, insert, update on table public.households to authenticated;
grant select, insert on table public.household_members to authenticated;
grant select, insert, update on table public.accounts to authenticated;
grant select, insert, update on table public.categories to authenticated;
grant select, insert, update on table public.transactions to authenticated;
grant select, insert, update on table public.transaction_splits to authenticated;

revoke all on public.account_balances from anon;
grant select on public.account_balances to authenticated;

-- ===========================================================================
-- Row Level Security
-- ===========================================================================
alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.accounts enable row level security;
alter table public.categories enable row level security;
alter table public.transactions enable row level security;
alter table public.transaction_splits enable row level security;

-- households -----------------------------------------------------------------
create policy households_select on public.households
  for select to authenticated
  using (
    (select auth.uid()) is not null
    and (
      created_by = (select auth.uid())
      or exists (
        select 1 from public.household_members m
        where m.household_id = households.id and m.user_id = (select auth.uid())
      )
    )
  );

create policy households_insert on public.households
  for insert to authenticated
  with check ((select auth.uid()) is not null and created_by = (select auth.uid()));

create policy households_update on public.households
  for update to authenticated
  using (
    exists (
      select 1 from public.household_members m
      where m.household_id = households.id
        and m.user_id = (select auth.uid())
        and m.role in ('owner', 'admin')
    )
  )
  with check (
    exists (
      select 1 from public.household_members m
      where m.household_id = households.id
        and m.user_id = (select auth.uid())
        and m.role in ('owner', 'admin')
    )
  );

-- household_members (no self-referencing subqueries → no RLS recursion) -------
create policy household_members_select on public.household_members
  for select to authenticated
  using ((select auth.uid()) is not null and user_id = (select auth.uid()));

create policy household_members_insert on public.household_members
  for insert to authenticated
  with check (
    (select auth.uid()) is not null
    and user_id = (select auth.uid())
    and exists (
      select 1 from public.households h
      where h.id = household_id and h.created_by = (select auth.uid())
    )
  );

-- Shared membership predicates for the data tables ---------------------------
-- SELECT: any member. WRITE: owner/admin/member (viewers are read-only).
create policy accounts_select on public.accounts
  for select to authenticated
  using (exists (
    select 1 from public.household_members m
    where m.household_id = accounts.household_id and m.user_id = (select auth.uid())
  ));
create policy accounts_insert on public.accounts
  for insert to authenticated
  with check (exists (
    select 1 from public.household_members m
    where m.household_id = accounts.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')
  ));
create policy accounts_update on public.accounts
  for update to authenticated
  using (exists (
    select 1 from public.household_members m
    where m.household_id = accounts.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')
  ))
  with check (exists (
    select 1 from public.household_members m
    where m.household_id = accounts.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')
  ));

create policy categories_select on public.categories
  for select to authenticated
  using (exists (
    select 1 from public.household_members m
    where m.household_id = categories.household_id and m.user_id = (select auth.uid())
  ));
create policy categories_insert on public.categories
  for insert to authenticated
  with check (exists (
    select 1 from public.household_members m
    where m.household_id = categories.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')
  ));
create policy categories_update on public.categories
  for update to authenticated
  using (exists (
    select 1 from public.household_members m
    where m.household_id = categories.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')
  ))
  with check (exists (
    select 1 from public.household_members m
    where m.household_id = categories.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')
  ));

create policy transactions_select on public.transactions
  for select to authenticated
  using (exists (
    select 1 from public.household_members m
    where m.household_id = transactions.household_id and m.user_id = (select auth.uid())
  ));
create policy transactions_insert on public.transactions
  for insert to authenticated
  with check (exists (
    select 1 from public.household_members m
    where m.household_id = transactions.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')
  ));
create policy transactions_update on public.transactions
  for update to authenticated
  using (exists (
    select 1 from public.household_members m
    where m.household_id = transactions.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')
  ))
  with check (exists (
    select 1 from public.household_members m
    where m.household_id = transactions.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')
  ));

-- transaction_splits: authorized via the parent transaction's household ------
create policy transaction_splits_select on public.transaction_splits
  for select to authenticated
  using (exists (
    select 1 from public.transactions t
    join public.household_members m on m.household_id = t.household_id
    where t.id = transaction_splits.transaction_id and m.user_id = (select auth.uid())
  ));
create policy transaction_splits_insert on public.transaction_splits
  for insert to authenticated
  with check (exists (
    select 1 from public.transactions t
    join public.household_members m on m.household_id = t.household_id
    where t.id = transaction_splits.transaction_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')
  ));
create policy transaction_splits_update on public.transaction_splits
  for update to authenticated
  using (exists (
    select 1 from public.transactions t
    join public.household_members m on m.household_id = t.household_id
    where t.id = transaction_splits.transaction_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')
  ))
  with check (exists (
    select 1 from public.transactions t
    join public.household_members m on m.household_id = t.household_id
    where t.id = transaction_splits.transaction_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')
  ));

-- ===========================================================================
-- Idempotent personal setup: household + owner membership + default
-- categories. SECURITY INVOKER (never DEFINER), fixed empty search_path,
-- executable only by authenticated. All writes pass through the RLS policies
-- above for the calling user.
-- ===========================================================================
create or replace function public.ensure_personal_setup()
  returns uuid
  language plpgsql
  security invoker
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_household uuid;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;

  select id into v_household
  from public.households
  where created_by = v_uid
  order by created_at
  limit 1;

  if v_household is null then
    insert into public.households (name, created_by)
    values ('Personal', v_uid)
    returning id into v_household;

    insert into public.household_members (household_id, user_id, role)
    values (v_household, v_uid, 'owner');
  else
    insert into public.household_members (household_id, user_id, role)
    values (v_household, v_uid, 'owner')
    on conflict (household_id, user_id) do nothing;
  end if;

  insert into public.categories (household_id, key, kind, is_default)
  select v_household, d.key, d.kind, true
  from (values
    ('salary', 'income'), ('business', 'income'),
    ('gifts', 'income'), ('other_income', 'income'),
    ('groceries', 'expense'), ('dining', 'expense'),
    ('transport', 'expense'), ('housing', 'expense'),
    ('utilities', 'expense'), ('health', 'expense'),
    ('shopping', 'expense'), ('entertainment', 'expense'),
    ('education', 'expense'), ('travel', 'expense'),
    ('fees', 'expense'), ('other_expense', 'expense')
  ) as d(key, kind)
  on conflict (household_id, key) where key is not null do nothing;

  return v_household;
end;
$$;

revoke all on function public.ensure_personal_setup() from public;
revoke all on function public.ensure_personal_setup() from anon;
grant execute on function public.ensure_personal_setup() to authenticated;
