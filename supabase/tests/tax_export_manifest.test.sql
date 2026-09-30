-- Gate 50 — versioned export manifest and reproducible audit trail.
-- Proves deterministic snapshots, exact-decimal amounts, immutability,
-- and household RLS. The manifest never leaves the database here.
begin;
select plan(23);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000050a1', 'gate50-owner@example.test'),
  ('00000000-0000-0000-0000-0000000050f1', 'gate50-viewer@example.test'),
  ('00000000-0000-0000-0000-0000000050b1', 'gate50-other@example.test');

set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000050b1","role":"authenticated"}',
  true
);
insert into public.households (id, created_by, base_currency) values
  ('00000000-0000-0000-0000-000000005022', '00000000-0000-0000-0000-0000000050b1', 'RON');
insert into public.household_members (household_id, user_id, role) values
  ('00000000-0000-0000-0000-000000005022', '00000000-0000-0000-0000-0000000050b1', 'owner');

select set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000050a1","role":"authenticated"}',
  true
);
insert into public.households (id, created_by, base_currency) values
  ('00000000-0000-0000-0000-000000005011', '00000000-0000-0000-0000-0000000050a1', 'MDL');
insert into public.household_members (household_id, user_id, role) values
  ('00000000-0000-0000-0000-000000005011', '00000000-0000-0000-0000-0000000050a1', 'owner');

insert into public.accounts (id, household_id, name, type, currency, initial_balance) values
  ('00000000-0000-0000-0000-0000000050c1', '00000000-0000-0000-0000-000000005011', 'Cash', 'cash', 'MDL', 0);

insert into public.transactions
  (id, household_id, type, source, account_id, amount, currency, occurred_at)
values
  ('00000000-0000-0000-0000-000000005001', '00000000-0000-0000-0000-000000005011', 'expense', 'manual', '00000000-0000-0000-0000-0000000050c1', 10, 'MDL', date '2025-03-01'),
  ('00000000-0000-0000-0000-000000005002', '00000000-0000-0000-0000-000000005011', 'expense', 'manual', '00000000-0000-0000-0000-0000000050c1', 20, 'MDL', date '2025-06-15'),
  ('00000000-0000-0000-0000-000000005003', '00000000-0000-0000-0000-000000005011', 'expense', 'manual', '00000000-0000-0000-0000-0000000050c1', 30, 'MDL', date '2024-12-31'),
  ('00000000-0000-0000-0000-000000005004', '00000000-0000-0000-0000-000000005011', 'expense', 'manual', '00000000-0000-0000-0000-0000000050c1', 40, 'MDL', date '2025-09-01');
select public.archive_transaction('00000000-0000-0000-0000-000000005004');

reset role;
alter table public.household_members disable trigger household_members_bootstrap_check;
insert into public.household_members (household_id, user_id, role) values
  ('00000000-0000-0000-0000-000000005011', '00000000-0000-0000-0000-0000000050f1', 'viewer');
alter table public.household_members enable trigger household_members_bootstrap_check;
set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000050a1","role":"authenticated"}',
  true
);

select ok(
  exists(select 1 from pg_tables where schemaname = 'public' and tablename = 'tax_export_manifests'),
  'manifest table exists'
);
select ok(
  exists(select 1 from pg_tables where schemaname = 'public' and tablename = 'tax_export_items'),
  'item table exists'
);

select lives_ok(
  $$ select public.create_tax_export_manifest(
    '00000000-0000-0000-0000-000000005011',
    (select id from public.tax_packs where jurisdiction_code = 'MD' and tax_year = 2025)
  ) $$,
  'a manifest builds over the pack year'
);

select is(
  (select item_count from public.tax_export_manifests order by version limit 1),
  2,
  'only in-year, non-archived transactions are snapshotted'
);
select is(
  (select count(*)::int from public.tax_export_items i
    join public.tax_export_manifests m on m.id = i.manifest_id
    where m.version = 1
      and i.transaction_id in (
        '00000000-0000-0000-0000-000000005003',
        '00000000-0000-0000-0000-000000005004'
      )),
  0,
  'last-year and archived rows are excluded'
);
select ok(
  (select content_sha256 from public.tax_export_manifests order by version limit 1)
    ~ '^[0-9a-f]{64}$',
  'content hash is a sha256 hex string'
);
select is(
  (select version from public.tax_export_manifests order by version limit 1),
  1,
  'first manifest is version 1'
);
select is(
  (select pack_version from public.tax_export_manifests order by version limit 1),
  (select version from public.tax_packs where jurisdiction_code = 'MD' and tax_year = 2025),
  'manifest records the pack version it snapshotted'
);
select is(
  (select amount_text from public.tax_export_items i
    join public.tax_export_manifests m on m.id = i.manifest_id
    where m.version = 1 and i.transaction_id = '00000000-0000-0000-0000-000000005001'),
  '10.0000',
  'amounts cross as exact decimal text'
);
select is(
  (select review_state from public.tax_export_items i
    join public.tax_export_manifests m on m.id = i.manifest_id
    where m.version = 1 and i.transaction_id = '00000000-0000-0000-0000-000000005001'),
  'unopened',
  'a transaction with no review exports as unopened'
);

select lives_ok(
  $$ select public.create_tax_export_manifest(
    '00000000-0000-0000-0000-000000005011',
    (select id from public.tax_packs where jurisdiction_code = 'MD' and tax_year = 2025)
  ) $$,
  'a second build over unchanged inputs succeeds'
);
select is(
  (select content_sha256 from public.tax_export_manifests order by version desc limit 1),
  (select content_sha256 from public.tax_export_manifests order by version limit 1),
  'unchanged inputs reproduce the identical hash'
);
select is(
  (select version from public.tax_export_manifests order by version desc limit 1),
  2,
  'the rebuild is version 2'
);

select lives_ok(
  $$ select public.open_tax_classification(
    '00000000-0000-0000-0000-000000005011',
    '00000000-0000-0000-0000-000000005001',
    (select id from public.tax_packs where jurisdiction_code = 'MD' and tax_year = 2025)
  ) $$,
  'setup: open a review'
);
select lives_ok(
  $$ select public.review_tax_classification(
    (select id from public.tax_classification_reviews
      where transaction_id = '00000000-0000-0000-0000-000000005001'),
    'organizer note'
  ) $$,
  'setup: review the transaction'
);
select lives_ok(
  $$ select public.create_tax_export_manifest(
    '00000000-0000-0000-0000-000000005011',
    (select id from public.tax_packs where jurisdiction_code = 'MD' and tax_year = 2025)
  ) $$,
  'a third build after a review succeeds'
);
select isnt(
  (select content_sha256 from public.tax_export_manifests order by version desc limit 1),
  (select content_sha256 from public.tax_export_manifests order by version limit 1),
  'changed inputs change the hash'
);

select throws_ok(
  $$ insert into public.tax_export_manifests
       (household_id, pack_id, version, content_sha256, item_count, pack_version, created_by)
     values (
       '00000000-0000-0000-0000-000000005011',
       (select id from public.tax_packs where jurisdiction_code = 'MD' and tax_year = 2025),
       99, repeat('a', 64), 0, 1,
       '00000000-0000-0000-0000-0000000050a1'
     ) $$,
  null,
  'tax export tables are written only through tax export RPCs',
  'direct manifest inserts are refused'
);

select throws_ok(
  $$ update public.tax_export_items set review_state = 'reviewed'
     where manifest_id = (select id from public.tax_export_manifests order by version limit 1) $$,
  '42501',
  null,
  'export rows cannot be updated'
);

select throws_ok(
  $$ delete from public.tax_export_manifests
     where id = (select id from public.tax_export_manifests order by version limit 1) $$,
  '42501',
  null,
  'export rows cannot be deleted'
);

select set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000050f1","role":"authenticated"}',
  true
);
select throws_ok(
  $$ select public.create_tax_export_manifest(
    '00000000-0000-0000-0000-000000005011',
    (select id from public.tax_packs where jurisdiction_code = 'MD' and tax_year = 2025)
  ) $$,
  '42501',
  'not a writable member of this household',
  'a viewer cannot build a manifest'
);

select set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000050b1","role":"authenticated"}',
  true
);
select is(
  (select count(*)::int from public.tax_export_manifests),
  0,
  'another household sees no manifests'
);

reset role;
set local role anon;
select throws_ok(
  $$ select count(*) from public.tax_export_manifests $$,
  '42501',
  null,
  'anon has zero access'
);

select * from finish();
rollback;
