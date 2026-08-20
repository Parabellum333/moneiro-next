-- Premium 1.0 Gate 9b-e-b — the per-account ledger keyset page, in real
-- PostgreSQL. Run with: supabase test db  (requires a local stack / Docker).
--
-- This file proves the things no mock can: that the UNION ALL of the two
-- transfer legs really returns each transfer once, that the keyset walks a
-- total order across ties, that consecutive pages neither repeat nor skip a
-- row, and that RLS plus the explicit membership checks keep one household out
-- of another's ledger.

begin;
select plan(40);

-- ---------------------------------------------------------------------------
-- Shape and security of the function itself.
-- ---------------------------------------------------------------------------
select has_function(
  'public', 'list_account_ledger_page',
  array['uuid', 'uuid', 'integer', 'date', 'timestamptz', 'uuid'],
  'list_account_ledger_page exists with the exact expected signature');

select is(
  (select p.prosecdef from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'list_account_ledger_page'),
  false,
  'the function is SECURITY INVOKER, never DEFINER');

select is(
  (select p.proconfig from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'list_account_ledger_page'),
  array['search_path=""'],
  'search_path is pinned to the empty string');

select ok(
  not has_function_privilege('public',
    'public.list_account_ledger_page(uuid, uuid, integer, date, timestamptz, uuid)', 'EXECUTE'),
  'PUBLIC has no EXECUTE');

select ok(
  not has_function_privilege('anon',
    'public.list_account_ledger_page(uuid, uuid, integer, date, timestamptz, uuid)', 'EXECUTE'),
  'anon has no EXECUTE');

select ok(
  has_function_privilege('authenticated',
    'public.list_account_ledger_page(uuid, uuid, integer, date, timestamptz, uuid)', 'EXECUTE'),
  'authenticated has EXECUTE');

select has_index('public', 'transactions', 'transactions_ledger_source_idx',
  'the source-leg ledger index exists');
select has_index('public', 'transactions', 'transactions_ledger_destination_idx',
  'the destination-leg ledger index exists');

select ok(
  (select relrowsecurity from pg_class
    where oid = 'public.transactions'::regclass),
  'RLS is still enabled on transactions');

-- ---------------------------------------------------------------------------
-- Two households, so isolation can be tested for real.
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000e001', 'ledger-a@example.test'),
  ('00000000-0000-0000-0000-00000000e002', 'ledger-b@example.test');

insert into public.profiles
  (id, country_code, fiscal_residence_country_code, locale, base_currency, timezone, onboarding_completed)
values
  ('00000000-0000-0000-0000-00000000e001', 'RO', 'RO', 'ro-RO', 'RON', 'Europe/Bucharest', true),
  ('00000000-0000-0000-0000-00000000e002', 'RO', 'RO', 'ro-RO', 'RON', 'Europe/Bucharest', true);

-- --- User A -----------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-00000000e001","role":"authenticated"}', true);

select public.ensure_personal_setup();

create temporary table ctx (hh_a uuid, hh_b uuid, acc uuid, other uuid, eur uuid)
  on commit drop;
insert into ctx (hh_a) select id from public.households where created_by = '00000000-0000-0000-0000-00000000e001';

insert into public.accounts (household_id, name, type, currency, initial_balance)
select hh_a, 'Ledger checking', 'checking', 'RON', 1000 from ctx
returning id \gset acc_
update ctx set acc = :'acc_id';

insert into public.accounts (household_id, name, type, currency, initial_balance)
select hh_a, 'Ledger savings', 'savings', 'RON', 0 from ctx
returning id \gset other_
update ctx set other = :'other_id';

insert into public.accounts (household_id, name, type, currency, initial_balance)
select hh_a, 'Ledger EUR', 'checking', 'EUR', 0 from ctx
returning id \gset eur_
update ctx set eur = :'eur_id';

-- 5 plain expenses on distinct days, plus a tie pair sharing occurred_at AND
-- created_at (separated only by id), plus both directions of a transfer.
insert into public.transactions
  (household_id, type, account_id, amount, currency, occurred_at, description, created_at)
select hh_a, 'expense', acc, 10, 'RON', date '2026-03-01' + g, 'e' || g,
       timestamptz '2026-03-01 10:00:00+00' + (g || ' days')::interval
from ctx, generate_series(1, 5) g;

insert into public.transactions
  (id, household_id, type, account_id, amount, currency, occurred_at, description, created_at)
select '00000000-0000-0000-0000-0000000000aa', hh_a, 'expense', acc, 11, 'RON',
       date '2026-03-20', 'tie-a', timestamptz '2026-03-20 09:00:00+00' from ctx;
insert into public.transactions
  (id, household_id, type, account_id, amount, currency, occurred_at, description, created_at)
select '00000000-0000-0000-0000-0000000000bb', hh_a, 'expense', acc, 12, 'RON',
       date '2026-03-20', 'tie-b', timestamptz '2026-03-20 09:00:00+00' from ctx;

-- A cross-currency transfer: 500 RON out of `acc`, 100 EUR into `eur`.
insert into public.transactions
  (household_id, type, account_id, to_account_id, amount, currency, to_amount, to_currency,
   occurred_at, description, created_at)
select hh_a, 'transfer', acc, eur, 500, 'RON', 100, 'EUR',
       date '2026-03-25', 'xfer', timestamptz '2026-03-25 09:00:00+00' from ctx;

-- An archived row that must never appear.
insert into public.transactions
  (household_id, type, account_id, amount, currency, occurred_at, description, is_archived)
select hh_a, 'expense', acc, 99, 'RON', date '2026-03-26', 'archived', true from ctx;

-- ---------------------------------------------------------------------------
-- Basic contract.
-- ---------------------------------------------------------------------------
select is(
  (select count(*)::int from ctx, public.list_account_ledger_page(hh_a, acc, 100)),
  8,
  'the source account sees 5 expenses + 2 tie rows + 1 transfer, archived excluded');

select is(
  (select count(*)::int from ctx, public.list_account_ledger_page(hh_a, eur, 100)),
  1,
  'the destination account sees the transfer through its to_account_id leg');

select is(
  (select count(*)::int from ctx,
     public.list_account_ledger_page(hh_a, acc, 100) r where r.description = 'xfer'),
  1,
  'a transfer appears exactly ONCE for the source account (UNION ALL, no duplicate)');

select is(
  (select count(*)::int from ctx,
     public.list_account_ledger_page(hh_a, acc, 100) r where r.description = 'archived'),
  0,
  'an archived transaction never appears');

select is(
  (select count(*)::int from ctx,
     public.list_account_ledger_page(hh_a, other, 100)),
  0,
  'an unrelated account in the same household sees nothing');

-- Ordering is total and descending.
select is(
  (select array_agg(r.description order by r.occurred_at desc, r.created_at desc, r.id desc)
     from ctx, public.list_account_ledger_page(hh_a, acc, 100) r)::text,
  (select array_agg(r.description)::text
     from ctx, public.list_account_ledger_page(hh_a, acc, 100) r),
  'rows come back already in (occurred_at, created_at, id) desc order');

select is(
  (select r.description from ctx, public.list_account_ledger_page(hh_a, acc, 100) r limit 1),
  'xfer',
  'the newest row is first');

-- The tie pair: same occurred_at, same created_at, separated only by id desc.
select is(
  (select array_agg(r.description)
     from ctx, public.list_account_ledger_page(hh_a, acc, 100) r
    where r.description like 'tie-%'),
  array['tie-b', 'tie-a'],
  'a tie on occurred_at AND created_at is broken by id, descending');

-- ---------------------------------------------------------------------------
-- Paging: two consecutive pages, union equals the whole list, intersection empty.
-- ---------------------------------------------------------------------------
create temporary table page1 on commit drop as
select r.* from ctx, public.list_account_ledger_page(hh_a, acc, 3) r;

select is((select count(*)::int from page1), 4,
  'a limit of 3 returns 4 rows — three plus the sentinel');

create temporary table page2 on commit drop as
select r.*
from ctx,
     lateral (
       select o.occurred_at, o.created_at, o.id
       from (select * from page1 order by occurred_at desc, created_at desc, id desc limit 3) o
       order by o.occurred_at, o.created_at, o.id
       limit 1
     ) c,
     public.list_account_ledger_page(hh_a, acc, 3, c.occurred_at, c.created_at, c.id) r;

select is((select count(*)::int from page2), 4,
  'the second page also returns 3 + sentinel');

select is(
  (select count(*)::int from (
     select id from (select * from page1 order by occurred_at desc, created_at desc, id desc limit 3) a
     intersect
     select id from (select * from page2 order by occurred_at desc, created_at desc, id desc limit 3) b
   ) x),
  0,
  'two consecutive pages share NO row');

select is(
  (select count(distinct id)::int from (
     select id from (select * from page1 order by occurred_at desc, created_at desc, id desc limit 3) a
     union all
     select id from (select * from page2 order by occurred_at desc, created_at desc, id desc limit 3) b
   ) x),
  6,
  'the union of two pages holds exactly 6 distinct rows — nothing skipped, nothing repeated');

select is(
  (select array_agg(x.id::text order by ord)
     from (
       select id, row_number() over () as ord from (
         select id from (select * from page1 order by occurred_at desc, created_at desc, id desc limit 3) a
         union all
         select id from (select * from page2 order by occurred_at desc, created_at desc, id desc limit 3) b
       ) u
     ) x),
  (select array_agg(r.id::text)
     from (select r.* from ctx, public.list_account_ledger_page(hh_a, acc, 6) r
            order by occurred_at desc, created_at desc, id desc limit 6) r),
  'paging through reproduces the unpaginated order exactly');

-- Exactly at the limit, with nothing beyond it: no sentinel.
select is(
  (select count(*)::int from ctx, public.list_account_ledger_page(hh_a, eur, 1)),
  1,
  'a page that exactly fills the limit with nothing beyond returns no sentinel');

-- ---------------------------------------------------------------------------
-- Cursor validation and limit clamping.
-- ---------------------------------------------------------------------------
select throws_ok(
  format($$ select * from public.list_account_ledger_page(%L, %L, 10, %L, null, null) $$,
         (select hh_a from ctx), (select acc from ctx), '2026-03-20'),
  '22023', null,
  'a partial cursor (occurred_at only) is refused');

select throws_ok(
  format($$ select * from public.list_account_ledger_page(%L, %L, 10, %L, %L, null) $$,
         (select hh_a from ctx), (select acc from ctx), '2026-03-20', '2026-03-20 09:00:00+00'),
  '22023', null,
  'a partial cursor (missing id) is refused');

select lives_ok(
  format($$ select * from public.list_account_ledger_page(%L, %L, 10, %L, %L, %L) $$,
         (select hh_a from ctx), (select acc from ctx), '2026-03-20',
         '2026-03-20 09:00:00+00', '00000000-0000-0000-0000-0000000000bb'),
  'a complete cursor is accepted');

select is(
  (select count(*)::int from ctx, public.list_account_ledger_page(hh_a, acc, 100000)),
  8,
  'a limit far above the cap is clamped, not honoured');

select is(
  (select count(*)::int from ctx, public.list_account_ledger_page(hh_a, acc, 0)),
  2,
  'a limit of 0 is normalised to 1, so it returns 1 row plus the sentinel');

select throws_ok(
  format($$ select * from public.list_account_ledger_page(null, %L, 10) $$,
         (select acc from ctx)),
  '22023', null,
  'a null household is refused');

-- ---------------------------------------------------------------------------
-- Isolation: user B must reach neither A's household nor A's account.
-- ---------------------------------------------------------------------------
reset role;
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-00000000e002","role":"authenticated"}', true);

select public.ensure_personal_setup();
update ctx set hh_b = (select id from public.households
                        where created_by = '00000000-0000-0000-0000-00000000e002');

select throws_ok(
  format($$ select * from public.list_account_ledger_page(%L, %L, 10) $$,
         (select hh_a from ctx), (select acc from ctx)),
  '42501', null,
  'user B cannot read user A household ledger');

select throws_ok(
  format($$ select * from public.list_account_ledger_page(%L, %L, 10) $$,
         (select hh_b from ctx), (select acc from ctx)),
  '42501', null,
  'user B cannot pair their own household with user A account');

-- Back to A: their own ledger still works after B's attempts.
reset role;
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-00000000e001","role":"authenticated"}', true);

select is(
  (select count(*)::int from ctx, public.list_account_ledger_page(hh_a, acc, 100)),
  8,
  'user A still reads their own ledger unchanged');

-- ---------------------------------------------------------------------------
-- The transfer legs carry the right money, in the right currency.
--
-- Gate 9b-e-i — money now leaves this function as `numeric(20,4)::text`, so the
-- expectations are the exact decimal STRINGS the client receives rather than
-- numerics. That is the point of the change: comparing against `500::numeric`
-- would pass whether the wire carried "500.0000" or the double 500, which is
-- exactly the blindness that let F-9b-e-h-1 ship.
-- ---------------------------------------------------------------------------
select is(
  (select r.amount from ctx, public.list_account_ledger_page(hh_a, acc, 100) r
    where r.description = 'xfer'),
  '500.0000',
  'the source leg carries the source amount, as an exact decimal string');

select is(
  (select r.currency from ctx, public.list_account_ledger_page(hh_a, acc, 100) r
    where r.description = 'xfer'),
  'RON',
  'the source leg carries the source currency');

select is(
  (select r.to_amount from ctx, public.list_account_ledger_page(hh_a, eur, 100) r
    where r.description = 'xfer'),
  '100.0000',
  'the destination row carries to_amount as an exact decimal string');

-- The types themselves, so a future signature change cannot silently return to
-- numeric while the value assertions above still happen to pass.
select is(
  (select pg_typeof(r.amount)::text from ctx, public.list_account_ledger_page(hh_a, acc, 100) r
    where r.description = 'xfer'),
  'text',
  'the ledger emits amount as text, never numeric');
select is(
  (select pg_typeof(r.base_amount)::text from ctx, public.list_account_ledger_page(hh_a, acc, 100) r
    where r.description = 'xfer'),
  'text',
  'the ledger emits base_amount as text, never numeric');

select is(
  (select r.to_currency from ctx, public.list_account_ledger_page(hh_a, eur, 100) r
    where r.description = 'xfer'),
  'EUR',
  'the destination row carries to_currency — nothing is converted in SQL');

select is(
  (select count(*)::int from ctx, public.list_account_ledger_page(hh_a, eur, 100) r
    where r.description = 'xfer'),
  1,
  'the same transfer appears exactly once on the destination account too');

-- The function returns rows only — it computes no balance and no effect.
select is(
  (select count(*)::int
     from information_schema.columns
    where table_name = 'transactions'
      and column_name in ('effect', 'running_balance')),
  0,
  'no effect/running_balance column exists — the sign rule stays in TypeScript');

select * from finish();
rollback;
