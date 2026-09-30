-- Gate 47 — Tax Organizer framework contract.
-- Run with: supabase test db (requires a local Supabase stack / Docker).
-- Proves the registry structure, draft-safe defaults, SELECT-only RLS
-- (anon denied, authenticated read-only, no client writes), and the
-- MD/RO bootstrap rows. Contains zero legal content by construction.
begin;
select plan(23);

-- Structure (direct catalog assertions: no pgTAP-overload ambiguity).
select ok(
  exists(select 1 from pg_tables where schemaname = 'public' and tablename = 'tax_jurisdictions'),
  'tax_jurisdictions table exists'
);
select ok(
  exists(select 1 from pg_tables where schemaname = 'public' and tablename = 'tax_sources'),
  'tax_sources table exists'
);
select ok(
  exists(
    select 1
    from pg_constraint
    where conrelid = 'public.tax_jurisdictions'::regclass
      and contype = 'p'
  ),
  'tax_jurisdictions has a primary key'
);
select has_column('public', 'tax_jurisdictions', 'status', 'jurisdictions carry status');
select has_column('public', 'tax_jurisdictions', 'version', 'jurisdictions carry version');
select has_column('public', 'tax_sources', 'jurisdiction_code', 'sources link jurisdiction');
select has_column('public', 'tax_sources', 'status', 'sources carry status');
select is(
  (
    select column_default
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'tax_jurisdictions'
      and column_name = 'status'
  ),
  '''draft''::text',
  'status defaults to draft'
);
select is(
  (select count(*)::int from public.tax_jurisdictions),
  2,
  'bootstrap carries exactly MD and RO'
);
select is(
  (select string_agg(code, ',' order by code) from public.tax_jurisdictions),
  'MD,RO',
  'bootstrap codes are MD and RO'
);
select is(
  (select count(*)::int from public.tax_jurisdictions where status = 'draft' and version = 1),
  2,
  'bootstrap rows are codes only, both draft'
);

-- RLS is on, anon sees nothing.
select is(
  (select relrowsecurity from pg_class where relname = 'tax_jurisdictions'),
  true,
  'RLS enabled on jurisdictions'
);
select is(
  (select relrowsecurity from pg_class where relname = 'tax_sources'),
  true,
  'RLS enabled on sources'
);
set local role anon;
select throws_ok(
  $$ select count(*) from public.tax_jurisdictions $$,
  '42501',
  null,
  'anon has zero access to jurisdictions'
);
select throws_ok(
  $$ select count(*) from public.tax_sources $$,
  '42501',
  null,
  'anon has zero access to sources'
);
select throws_ok(
  $$ insert into public.tax_sources (jurisdiction_code, title, publisher) values ('MD', 'x', 'y') $$,
  '42501',
  null,
  'anon cannot insert sources'
);

-- Authenticated: read-only. Writes fail closed (no insert/update/delete policy).
reset role;
set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000aa","role":"authenticated"}',
  true
);
select is(
  (select count(*)::int from public.tax_jurisdictions),
  2,
  'authenticated reads both bootstrap rows'
);
select throws_ok(
  $$ insert into public.tax_jurisdictions (code, name) values ('XX', 'Nowhere') $$,
  '42501',
  null,
  'authenticated cannot insert jurisdictions'
);
select throws_ok(
  $$ update public.tax_jurisdictions set status = 'effective' where code = 'MD' $$,
  '42501',
  null,
  'authenticated cannot flip a draft to effective'
);
select throws_ok(
  $$ delete from public.tax_jurisdictions where code = 'MD' $$,
  '42501',
  null,
  'authenticated cannot delete registry rows'
);
select throws_ok(
  $$ insert into public.tax_sources (jurisdiction_code, title, publisher) values ('MD', 'x', 'y') $$,
  '42501',
  null,
  'authenticated cannot insert sources'
);
select throws_ok(
  $$ update public.tax_sources set status = 'effective' where jurisdiction_code = 'MD' $$,
  '42501',
  null,
  'authenticated cannot flip a source to effective'
);
select throws_ok(
  $$ delete from public.tax_sources where jurisdiction_code = 'MD' $$,
  '42501',
  null,
  'authenticated cannot delete sources'
);

select * from finish();
rollback;
