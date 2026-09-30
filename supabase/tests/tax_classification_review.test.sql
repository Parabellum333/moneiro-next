-- Gate 49 — organizer review workflow.
-- Proves unknown default, review, override, append-only provenance,
-- deterministic stored-state reads, and household RLS. No legal class.
begin;
select plan(22);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000049a1', 'gate49-owner@example.test'),
  ('00000000-0000-0000-0000-0000000049f1', 'gate49-viewer@example.test'),
  ('00000000-0000-0000-0000-0000000049b1', 'gate49-other@example.test');

-- The household bootstrap trigger requires auth.uid(), so households and
-- owner memberships are seeded per-user as authenticated (debt-test pattern).
set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000049b1","role":"authenticated"}',
  true
);
insert into public.households (id, created_by, base_currency) values
  ('00000000-0000-0000-0000-000000004922', '00000000-0000-0000-0000-0000000049b1', 'RON');
insert into public.household_members (household_id, user_id, role) values
  ('00000000-0000-0000-0000-000000004922', '00000000-0000-0000-0000-0000000049b1', 'owner');

select set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000049a1","role":"authenticated"}',
  true
);
insert into public.households (id, created_by, base_currency) values
  ('00000000-0000-0000-0000-000000004911', '00000000-0000-0000-0000-0000000049a1', 'MDL');
insert into public.household_members (household_id, user_id, role) values
  ('00000000-0000-0000-0000-000000004911', '00000000-0000-0000-0000-0000000049a1', 'owner');

insert into public.accounts (id, household_id, name, type, currency, initial_balance) values
  ('00000000-0000-0000-0000-0000000049c1', '00000000-0000-0000-0000-000000004911', 'Cash', 'cash', 'MDL', 0);

insert into public.transactions
  (id, household_id, type, source, account_id, amount, currency, occurred_at)
values
  ('00000000-0000-0000-0000-000000004901', '00000000-0000-0000-0000-000000004911', 'expense', 'manual', '00000000-0000-0000-0000-0000000049c1', 10, 'MDL', date '2026-09-01'),
  ('00000000-0000-0000-0000-000000004902', '00000000-0000-0000-0000-000000004911', 'expense', 'manual', '00000000-0000-0000-0000-0000000049c1', 12, 'MDL', date '2026-09-02');

-- Viewer fixture bypasses the owner-only bootstrap trigger (RLS still
-- applies to the viewer's own actions below).
reset role;
alter table public.household_members disable trigger household_members_bootstrap_check;
insert into public.household_members (household_id, user_id, role) values
  ('00000000-0000-0000-0000-000000004911', '00000000-0000-0000-0000-0000000049f1', 'viewer');
alter table public.household_members enable trigger household_members_bootstrap_check;
set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000049a1","role":"authenticated"}',
  true
);

select ok(
  exists(select 1 from pg_tables where schemaname = 'public' and tablename = 'tax_classification_reviews'),
  'review table exists'
);
select ok(
  exists(select 1 from pg_tables where schemaname = 'public' and tablename = 'tax_classification_events'),
  'event table exists'
);

select is(
  public.classify_tax_review(
    '00000000-0000-0000-0000-000000004911',
    '00000000-0000-0000-0000-000000004901',
    (select id from public.tax_packs where jurisdiction_code = 'MD' and tax_year = 2025)
  ),
  'unknown',
  'a transaction with no row reads unknown'
);

select lives_ok(
  $$ select public.open_tax_classification(
    '00000000-0000-0000-0000-000000004911',
    '00000000-0000-0000-0000-000000004901',
    (select id from public.tax_packs where jurisdiction_code = 'MD' and tax_year = 2025)
  ) $$,
  'open records an unknown review'
);

select is(
  (select state from public.tax_classification_reviews
    where transaction_id = '00000000-0000-0000-0000-000000004901'),
  'unknown',
  'opened review stays unknown'
);

select is(
  (select count(*)::int from public.tax_classification_events e
    join public.tax_classification_reviews r on r.id = e.review_id
    where r.transaction_id = '00000000-0000-0000-0000-000000004901'),
  1,
  'open writes one provenance event'
);

select is(
  public.open_tax_classification(
    '00000000-0000-0000-0000-000000004911',
    '00000000-0000-0000-0000-000000004901',
    (select id from public.tax_packs where jurisdiction_code = 'MD' and tax_year = 2025)
  ),
  (select id from public.tax_classification_reviews
    where transaction_id = '00000000-0000-0000-0000-000000004901'),
  'a second open is idempotent'
);

select is(
  (select count(*)::int from public.tax_classification_events e
    join public.tax_classification_reviews r on r.id = e.review_id
    where r.transaction_id = '00000000-0000-0000-0000-000000004901'),
  1,
  'idempotent open does not append another event'
);

select lives_ok(
  $$ select public.review_tax_classification(
    (select id from public.tax_classification_reviews
      where transaction_id = '00000000-0000-0000-0000-000000004901'),
    'personal note'
  ) $$,
  'review records a person-supplied label'
);

select is(
  (select state || '/' || label from public.tax_classification_reviews
    where transaction_id = '00000000-0000-0000-0000-000000004901'),
  'reviewed/personal note',
  'review moves unknown to reviewed'
);

select is(
  public.classify_tax_review(
    '00000000-0000-0000-0000-000000004911',
    '00000000-0000-0000-0000-000000004901',
    (select id from public.tax_packs where jurisdiction_code = 'MD' and tax_year = 2025)
  ),
  public.classify_tax_review(
    '00000000-0000-0000-0000-000000004911',
    '00000000-0000-0000-0000-000000004901',
    (select id from public.tax_packs where jurisdiction_code = 'MD' and tax_year = 2025)
  ),
  'two reads of the same inputs return the same stored state'
);

select lives_ok(
  $$ select public.override_tax_classification(
    (select id from public.tax_classification_reviews
      where transaction_id = '00000000-0000-0000-0000-000000004901'),
    'corrected note',
    'person corrected the label'
  ) $$,
  'override replaces a reviewed label'
);

select is(
  (select detail->>'reason' from public.tax_classification_events
    where event_type = 'overridden'),
  'person corrected the label',
  'override keeps a reason in the append-only trail'
);

select is(
  (select count(*)::int from public.tax_classification_events e
    join public.tax_classification_reviews r on r.id = e.review_id
    where r.transaction_id = '00000000-0000-0000-0000-000000004901'),
  3,
  'open, review, and override are three provenance events'
);

select throws_ok(
  $$ select public.review_tax_classification(
    (select id from public.tax_classification_reviews
      where transaction_id = '00000000-0000-0000-0000-000000004901'),
    'again'
  ) $$,
  null,
  'review is only allowed from unknown',
  'a labeled review cannot be re-labeled without an override'
);

select lives_ok(
  $$ select public.open_tax_classification(
    '00000000-0000-0000-0000-000000004911',
    '00000000-0000-0000-0000-000000004902',
    (select id from public.tax_packs where jurisdiction_code = 'MD' and tax_year = 2025)
  ) $$,
  'a second transaction can be opened'
);

select throws_ok(
  $$ select public.override_tax_classification(
    (select id from public.tax_classification_reviews
      where transaction_id = '00000000-0000-0000-0000-000000004902'),
    'skip',
    'no prior review'
  ) $$,
  null,
  'override is only allowed from reviewed or overridden',
  'unknown cannot be overridden'
);

select throws_ok(
  $$ select public.review_tax_classification(
    (select id from public.tax_classification_reviews
      where transaction_id = '00000000-0000-0000-0000-000000004902'),
    '   '
  ) $$,
  null,
  'label must be 1 to 80 characters',
  'a blank label is refused'
);

select throws_ok(
  $$ insert into public.tax_classification_reviews (household_id, transaction_id, pack_id)
     values (
       '00000000-0000-0000-0000-000000004911',
       '00000000-0000-0000-0000-000000004902',
       (select id from public.tax_packs where jurisdiction_code = 'RO' and tax_year = 2025)
     ) $$,
  null,
  'tax review tables are written only through tax review RPCs',
  'direct inserts are refused'
);

select set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000049f1","role":"authenticated"}',
  true
);
select throws_ok(
  $$ select public.open_tax_classification(
    '00000000-0000-0000-0000-000000004911',
    '00000000-0000-0000-0000-000000004902',
    (select id from public.tax_packs where jurisdiction_code = 'MD' and tax_year = 2025)
  ) $$,
  '42501',
  'not a writable member of this household',
  'a viewer cannot open a review'
);

select set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000049b1","role":"authenticated"}',
  true
);
select is(
  (select count(*)::int from public.tax_classification_reviews),
  0,
  'another household cannot read these reviews'
);

reset role;
set local role anon;
select throws_ok(
  $$ select count(*) from public.tax_classification_reviews $$,
  '42501',
  null,
  'anon has zero access'
);

select * from finish();
rollback;
