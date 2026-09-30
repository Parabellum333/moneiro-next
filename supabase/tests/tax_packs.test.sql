-- Gate 48 — draft jurisdiction packs and source seeds.
-- Run with: supabase test db (requires a local Supabase stack / Docker).
-- Proves pack structure, MD/RO draft seeds, source provenance, SELECT-only
-- RLS, the explicit missing-source state, and that nothing is effective.
-- Contains zero legal content by construction (bibliography only).
begin;
select plan(19);

-- Structure (direct catalog assertions: this CLI's pgTAP build lacks the
-- schema-qualified has_table/col_is_pk overloads — see Gate 47).
select ok(
  exists(select 1 from pg_tables where schemaname = 'public' and tablename = 'tax_packs'),
  'tax_packs table exists'
);
select has_column('public', 'tax_packs', 'jurisdiction_code', 'packs link jurisdiction');
select has_column('public', 'tax_packs', 'tax_year', 'packs carry year');
select has_column('public', 'tax_packs', 'status', 'packs carry status');

-- Draft seeds: MD/RO × 2024–2026, no legal content.
select is(
  (select count(*)::int from public.tax_packs),
  6,
  'six draft packs seeded'
);
select is(
  (select count(*)::int from public.tax_packs where jurisdiction_code = 'MD'),
  3,
  'MD has three year packs'
);
select is(
  (select count(*)::int from public.tax_packs where jurisdiction_code = 'RO'),
  3,
  'RO has three year packs'
);
select is(
  (select count(*)::int from public.tax_packs where status = 'draft'),
  6,
  'every pack is draft'
);

-- Provenance seeds: bibliography with publisher, location, consultation date.
select is(
  (select count(*)::int from public.tax_sources),
  4,
  'four sources seeded'
);
select is(
  (select count(*)::int from public.tax_sources
    where publisher is not null and url is not null and accessed_on is not null),
  4,
  'every source carries full provenance'
);

-- Non-effective: nothing anywhere claims to be in force.
select is(
  (select count(*)::int from public.tax_jurisdictions where status = 'effective')
  + (select count(*)::int from public.tax_packs where status = 'effective')
  + (select count(*)::int from public.tax_sources where status = 'effective'),
  0,
  'nothing is effective anywhere'
);

-- RLS: anon denied, authenticated read-only.
select is(
  (select relrowsecurity from pg_class where relname = 'tax_packs'),
  true,
  'RLS enabled on packs'
);
set local role anon;
select throws_ok(
  $$ select count(*) from public.tax_packs $$,
  '42501',
  null,
  'anon has zero access to packs'
);
reset role;
set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000aa","role":"authenticated"}',
  true
);
select is(
  (select count(*)::int from public.tax_packs),
  6,
  'authenticated reads all six packs'
);
select throws_ok(
  $$ insert into public.tax_packs (jurisdiction_code, tax_year) values ('MD', 2030) $$,
  '42501',
  null,
  'authenticated cannot insert packs'
);
select throws_ok(
  $$ update public.tax_packs set status = 'effective' where jurisdiction_code = 'MD' and tax_year = 2024 $$,
  '42501',
  null,
  'authenticated cannot flip a pack to effective'
);
select throws_ok(
  $$ delete from public.tax_packs where jurisdiction_code = 'MD' and tax_year = 2024 $$,
  '42501',
  null,
  'authenticated cannot delete packs'
);

-- Missing-source state: a jurisdiction with no sources reads explicitly
-- empty (transactional fixture, rolled back below — never committed).
reset role;
insert into public.tax_jurisdictions (code, name) values ('XX', 'Nowhere');
insert into public.tax_packs (jurisdiction_code, tax_year) values ('XX', 2025);
select is(
  (select count(*)::int from public.tax_sources where jurisdiction_code = 'XX'),
  0,
  'a jurisdiction with no sources reads explicitly empty'
);
select is(
  (select count(*)::int from public.tax_sources where jurisdiction_code = 'MD'),
  2,
  'contrast: MD does have sources, so emptiness is real, not a broken join'
);

select * from finish();
rollback;
