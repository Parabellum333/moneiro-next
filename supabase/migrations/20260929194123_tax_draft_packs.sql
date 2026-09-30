-- Gate 48 — draft jurisdiction packs and source seeds. Bibliography only.
--
-- This migration carries NO rates, thresholds, formulas, filing claims,
-- filing advice, current-law assertions, or launch-effective copy. Packs are
-- per-jurisdiction-year organizers (draft); sources are bibliographic
-- references (title/publisher/location/consultation date). All jurisdictional
-- content stays AWAITING_OWNER_LEGAL. A pack with no linked sources is the
-- explicit missing-source state (proven in tax_packs.test.sql).
--
-- Same access shape as Gate 47: global reference, authenticated SELECT-only,
-- no client writes. service_role has no grant here either.

create table public.tax_packs (
  id uuid primary key default gen_random_uuid(),
  jurisdiction_code text not null references public.tax_jurisdictions (code),
  tax_year integer not null check (tax_year between 2000 and 2100),
  status text not null default 'draft'
    check (status in ('draft', 'review', 'effective')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  unique (jurisdiction_code, tax_year)
);

comment on table public.tax_packs is
  'Gate 48 — draft organizer packs per jurisdiction and year. Structural rows only; no legal content.';

alter table public.tax_packs enable row level security;

create policy tax_packs_select_authenticated
  on public.tax_packs for select
  to authenticated
  using (true);

revoke all on table public.tax_packs from anon, authenticated;
grant select on table public.tax_packs to authenticated;

-- Draft packs: calendar years are facts, not law. Content arrives later.
insert into public.tax_packs (jurisdiction_code, tax_year)
values
  ('MD', 2024),
  ('MD', 2025),
  ('MD', 2026),
  ('RO', 2024),
  ('RO', 2025),
  ('RO', 2026);

-- Bibliographic seeds: titles, publishers and locations of official sources.
-- Naming a source is not asserting what it says.
insert into public.tax_sources
  (jurisdiction_code, title, publisher, url, accessed_on)
values
  (
    'MD',
    'Codul fiscal al Republicii Moldova',
    'Monitorul Oficial al Republicii Moldova',
    'https://www.legis.md',
    '2026-09-29'
  ),
  (
    'MD',
    'Ghiduri pentru contribuabili',
    'Serviciul Fiscal de Stat',
    'https://sfs.md',
    '2026-09-29'
  ),
  (
    'RO',
    'Codul fiscal al României (Legea 227/2015)',
    'Monitorul Oficial al României',
    'https://legislatie.just.ro',
    '2026-09-29'
  ),
  (
    'RO',
    'Asistență contribuabili',
    'Agenția Națională de Administrare Fiscală',
    'https://www.anaf.ro',
    '2026-09-29'
  );
