-- Gate 47 — Tax Organizer framework: versioned jurisdiction registry and
-- immutable source registry.
--
-- Draft-safe ONLY: this migration carries NO rates, thresholds, formulas,
-- filing claims, filing advice, or effective legal content of any kind.
-- Jurisdiction rows are registry keys plus display names. All jurisdictional
-- content stays AWAITING_OWNER_LEGAL (Gate 48+ builds draft packs on top).
--
-- Both tables are GLOBAL reference data (not household-scoped): clients get
-- SELECT-only via RLS (authenticated; anon denied by absence of any policy).
-- No insert/update/delete policy exists, so client writes fail closed and
-- source metadata is append-only in practice. service_role has NO grant here
-- (verified denied): a future owner-authorized Edge use needs its own
-- explicit service-role grant migration, following the billing/fx precedent.
-- Migrations remain the only writer.

create table public.tax_jurisdictions (
  code text primary key,
  name text not null,
  status text not null default 'draft'
    check (status in ('draft', 'review', 'effective')),
  version integer not null default 1,
  created_at timestamptz not null default now()
);

comment on table public.tax_jurisdictions is
  'Gate 47 — registry of tax jurisdictions. Codes and display names only; no legal content.';

create table public.tax_sources (
  id uuid primary key default gen_random_uuid(),
  jurisdiction_code text not null references public.tax_jurisdictions (code),
  title text not null,
  publisher text not null,
  url text null,
  accessed_on date null,
  version integer not null default 1,
  status text not null default 'draft'
    check (status in ('draft', 'review', 'effective')),
  created_at timestamptz not null default now()
);

comment on table public.tax_sources is
  'Gate 47 — immutable bibliographic source registry. Titles/publishers only; no legal content.';

alter table public.tax_jurisdictions enable row level security;
alter table public.tax_sources enable row level security;

create policy tax_jurisdictions_select_authenticated
  on public.tax_jurisdictions for select
  to authenticated
  using (true);

create policy tax_sources_select_authenticated
  on public.tax_sources for select
  to authenticated
  using (true);

-- Explicit Data-API grants (new tables are NOT auto-exposed): authenticated
-- gets SELECT-only; anon gets nothing. RLS policies above do the row filtering.
revoke all on table public.tax_jurisdictions from anon, authenticated;
revoke all on table public.tax_sources from anon, authenticated;
grant select on table public.tax_jurisdictions to authenticated;
grant select on table public.tax_sources to authenticated;

-- Registry bootstrap: codes and display names only, draft, version 1.
-- Pack content (fixtures, provenance, classification) arrives in Gate 48+.
insert into public.tax_jurisdictions (code, name)
values
  ('MD', 'Moldova'),
  ('RO', 'Romania');
