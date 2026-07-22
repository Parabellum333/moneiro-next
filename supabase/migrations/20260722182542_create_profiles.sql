-- Moneiro — personal profiles.
-- One row per authenticated user, keyed by auth.users.id. No demo data.
-- Authorization is derived solely from auth.uid(); never from user metadata.

-- ---------------------------------------------------------------------------
-- Table
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  country_code text,
  fiscal_residence_country_code text,
  locale text,
  base_currency text,
  timezone text,
  simple_mode boolean not null default false,
  onboarding_completed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  -- display_name: at most 80 characters.
  constraint profiles_display_name_len
    check (display_name is null or char_length(display_name) <= 80),
  -- Country codes: ISO 3166-1 alpha-2, uppercase.
  constraint profiles_country_code_fmt
    check (country_code is null or country_code ~ '^[A-Z]{2}$'),
  constraint profiles_fiscal_country_code_fmt
    check (
      fiscal_residence_country_code is null
      or fiscal_residence_country_code ~ '^[A-Z]{2}$'
    ),
  -- Currency: ISO 4217, uppercase, exactly three characters.
  constraint profiles_base_currency_fmt
    check (base_currency is null or base_currency ~ '^[A-Z]{3}$'),
  -- Locale: BCP 47 language tag (lenient shape check).
  constraint profiles_locale_fmt
    check (locale is null or locale ~ '^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$'),
  -- Timezone: IANA identifier (length-bounded; full validation lives in app).
  constraint profiles_timezone_len
    check (timezone is null or char_length(timezone) between 1 and 64)
);

comment on table public.profiles is
  'Per-user profile and regional preferences. RLS-restricted to the owner.';

-- ---------------------------------------------------------------------------
-- updated_at trigger
-- SECURITY INVOKER (never DEFINER — must not be used to bypass RLS) and a
-- pinned empty search_path. Execution is revoked from API roles so the
-- function can never be reached as a Data API RPC endpoint; it only ever runs
-- as a trigger.
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
  returns trigger
  language plpgsql
  security invoker
  set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function public.set_updated_at() from public;
revoke all on function public.set_updated_at() from anon;
revoke all on function public.set_updated_at() from authenticated;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row
  execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Data API privileges (table grants) — handled separately from RLS.
-- anon gets nothing. authenticated gets only what the app needs; no DELETE
-- from the browser in this stage.
-- ---------------------------------------------------------------------------
revoke all on table public.profiles from anon;
revoke all on table public.profiles from authenticated;
grant select, insert, update on table public.profiles to authenticated;

-- ---------------------------------------------------------------------------
-- Row Level Security — the actual authorization boundary.
-- Every policy is scoped TO authenticated, requires a non-null auth.uid(),
-- and matches the row to the caller. Ownership (id) can never change because
-- INSERT/UPDATE WITH CHECK both pin id = auth.uid().
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;

create policy profiles_select_own
  on public.profiles
  for select
  to authenticated
  using (auth.uid() is not null and id = auth.uid());

create policy profiles_insert_own
  on public.profiles
  for insert
  to authenticated
  with check (auth.uid() is not null and id = auth.uid());

create policy profiles_update_own
  on public.profiles
  for update
  to authenticated
  using (auth.uid() is not null and id = auth.uid())
  with check (auth.uid() is not null and id = auth.uid());
