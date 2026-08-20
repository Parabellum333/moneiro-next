-- Premium 1.0 Gate 9b-e-e-b — Money transactions keyset pagination, in real
-- PostgreSQL.
--
-- The properties no mock can settle are here: that two pages never intersect,
-- that their union equals the unpaginated query exactly, that a tie on BOTH
-- sort keys is broken by id rather than by luck, that a transfer appears once,
-- and that no cursor or filter can reach another household's rows.

begin;
select plan(83);

-- ---------------------------------------------------------------------------
-- Shape and security.
-- ---------------------------------------------------------------------------
-- Gate 9b-e-g appended p_search as the 13th argument and dropped the 12-arg
-- signature, so this suite tracks the current one. Everything else it asserts
-- about the function is unchanged and must stay true.
select has_function('public', 'list_transactions_page',
  array['uuid','integer','date','timestamptz','uuid','uuid','uuid','boolean','text','text','date','date','text'],
  'list_transactions_page exists with the exact expected signature');
select has_function('public', 'list_transaction_currencies', array['uuid'],
  'list_transaction_currencies exists');
select has_function('public', 'get_transactions_by_ids', array['uuid','uuid[]'],
  'get_transactions_by_ids exists');

select is((select p.prosecdef from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname='public' and p.proname='list_transactions_page'), false,
  'list_transactions_page is SECURITY INVOKER');
select is((select p.prosecdef from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname='public' and p.proname='list_transaction_currencies'), false,
  'list_transaction_currencies is SECURITY INVOKER');
select is((select p.prosecdef from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname='public' and p.proname='get_transactions_by_ids'), false,
  'get_transactions_by_ids is SECURITY INVOKER');

select is((select p.proconfig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname='public' and p.proname='list_transactions_page'), array['search_path=""'],
  'list_transactions_page pins search_path');
select is((select p.proconfig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname='public' and p.proname='list_transaction_currencies'), array['search_path=""'],
  'list_transaction_currencies pins search_path');
select is((select p.proconfig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname='public' and p.proname='get_transactions_by_ids'), array['search_path=""'],
  'get_transactions_by_ids pins search_path');

select ok(not has_function_privilege('public',
  'public.list_transactions_page(uuid,integer,date,timestamptz,uuid,uuid,uuid,boolean,text,text,date,date,text)', 'EXECUTE'),
  'PUBLIC has no EXECUTE on the page function');
select ok(not has_function_privilege('anon',
  'public.list_transactions_page(uuid,integer,date,timestamptz,uuid,uuid,uuid,boolean,text,text,date,date,text)', 'EXECUTE'),
  'anon has no EXECUTE on the page function');
select ok(has_function_privilege('authenticated',
  'public.list_transactions_page(uuid,integer,date,timestamptz,uuid,uuid,uuid,boolean,text,text,date,date,text)', 'EXECUTE'),
  'authenticated has EXECUTE on the page function');
select ok(not has_function_privilege('anon', 'public.list_transaction_currencies(uuid)', 'EXECUTE'),
  'anon has no EXECUTE on the currency list');
select ok(has_function_privilege('authenticated', 'public.list_transaction_currencies(uuid)', 'EXECUTE'),
  'authenticated has EXECUTE on the currency list');
select ok(not has_function_privilege('anon', 'public.get_transactions_by_ids(uuid,uuid[])', 'EXECUTE'),
  'anon has no EXECUTE on the id lookup');
select ok(has_function_privilege('authenticated', 'public.get_transactions_by_ids(uuid,uuid[])', 'EXECUTE'),
  'authenticated has EXECUTE on the id lookup');

select ok((select relrowsecurity from pg_class where oid='public.transactions'::regclass),
  'RLS is still enabled on transactions');

select ok(
  (select count(*) from pg_indexes
   where tablename='transactions' and indexname='transactions_household_keyset_idx') = 1,
  'the keyset index exists');
select ok(
  (select count(*) from pg_indexes
   where tablename='transactions' and indexname='transactions_household_date_idx') = 1,
  'the pre-existing (household_id, occurred_at) index was NOT dropped');

-- ---------------------------------------------------------------------------
-- Two households.
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000e001', 'txn-a@example.test'),
  ('00000000-0000-0000-0000-00000000e002', 'txn-b@example.test');

insert into public.profiles
  (id, country_code, fiscal_residence_country_code, locale, base_currency, timezone, onboarding_completed)
values
  ('00000000-0000-0000-0000-00000000e001', 'RO','RO','ro-RO','RON','Europe/Bucharest', true),
  ('00000000-0000-0000-0000-00000000e002', 'RO','RO','ro-RO','RON','Europe/Bucharest', true);

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-00000000e001","role":"authenticated"}', true);
select public.ensure_personal_setup();

create temporary table ctx (
  hh_a uuid, hh_b uuid,
  acc_ron uuid, acc_eur uuid, acc_save uuid, acc_b uuid,
  cat_food uuid, cat_fun uuid
) on commit drop;
insert into ctx (hh_a) select id from public.households
  where created_by = '00000000-0000-0000-0000-00000000e001';

insert into public.accounts (household_id, name, type, currency, initial_balance)
select hh_a, 'TXN RON', 'checking', 'RON', 0 from ctx returning id \gset ron_
update ctx set acc_ron = :'ron_id';
insert into public.accounts (household_id, name, type, currency, initial_balance)
select hh_a, 'TXN EUR', 'checking', 'EUR', 0 from ctx returning id \gset eur_
update ctx set acc_eur = :'eur_id';
insert into public.accounts (household_id, name, type, currency, initial_balance)
select hh_a, 'TXN Save', 'savings', 'RON', 0 from ctx returning id \gset sav_
update ctx set acc_save = :'sav_id';

insert into public.categories (household_id, name, kind)
select hh_a, 'TXN food', 'expense' from ctx returning id \gset food_
update ctx set cat_food = :'food_id';
insert into public.categories (household_id, name, kind)
select hh_a, 'TXN fun', 'expense' from ctx returning id \gset fun_
update ctx set cat_fun = :'fun_id';

-- 250 expenses, THREE per (occurred_at, created_at) pair — the exact tie shape
-- `record_debt_payment` produces when it writes three rows in one transaction.
insert into public.transactions
  (household_id, type, status, source, account_id, category_id, amount, currency,
   base_amount, base_currency, occurred_at, merchant, description, created_at)
select
  hh_a, 'expense',
  case when g % 7 = 0 then 'pending' else 'cleared' end,
  'manual', acc_ron,
  case when g % 4 = 0 then null else cat_food end,
  10 + (g % 90), 'RON', 10 + (g % 90), 'RON',
  date '2026-01-01' + (g / 3),
  'Merchant ' || (g % 20),
  'Row ' || g,
  timestamptz '2026-01-01 08:00:00+00' + ((g / 3) * interval '1 day')
from ctx, generate_series(1, 250) g;

-- One EUR expense and one same-currency transfer and one cross-currency one.
insert into public.transactions
  (household_id, type, status, source, account_id, category_id, amount, currency,
   base_amount, base_currency, occurred_at, description, created_at)
select hh_a, 'expense', 'cleared', 'manual', acc_eur, cat_fun, 45, 'EUR', 220, 'RON',
       date '2026-06-01', 'EUR expense', timestamptz '2026-06-01 08:00:00+00' from ctx;

insert into public.transactions
  (household_id, type, status, source, account_id, currency, amount,
   to_account_id, to_currency, to_amount, base_amount, base_currency,
   occurred_at, description, created_at)
select hh_a, 'transfer', 'cleared', 'manual', acc_ron, 'RON', 500,
       acc_save, 'RON', 500, 500, 'RON',
       date '2026-06-02', 'Same currency transfer', timestamptz '2026-06-02 08:00:00+00' from ctx;

insert into public.transactions
  (household_id, type, status, source, account_id, currency, amount,
   to_account_id, to_currency, to_amount, base_amount, base_currency,
   occurred_at, description, created_at)
select hh_a, 'transfer', 'cleared', 'manual', acc_ron, 'RON', 1000,
       acc_eur, 'EUR', 200, 1000, 'RON',
       date '2026-06-03', 'Cross currency transfer', timestamptz '2026-06-03 08:00:00+00' from ctx;

-- Archived (never listed) and future-dated (a ledger of record shows it).
insert into public.transactions
  (household_id, type, status, source, account_id, category_id, amount, currency,
   base_amount, base_currency, occurred_at, description, is_archived, created_at)
select hh_a, 'expense', 'cleared', 'manual', acc_ron, cat_food, 999, 'RON', 999, 'RON',
       date '2026-06-04', 'Archived row', true, timestamptz '2026-06-04 08:00:00+00' from ctx;

insert into public.transactions
  (household_id, type, status, source, account_id, category_id, amount, currency,
   base_amount, base_currency, occurred_at, description, created_at)
select hh_a, 'expense', 'cleared', 'manual', acc_ron, cat_food, 777, 'RON', 777, 'RON',
       date '2099-12-31', 'Future row', timestamptz '2026-06-05 08:00:00+00' from ctx;

-- ---------------------------------------------------------------------------
-- Paging: no intersection, exact union, ties broken by id.
-- ---------------------------------------------------------------------------
create temporary table p1 as
select r.* from ctx, public.list_transactions_page(hh_a, 100) r;
select is((select count(*)::integer from p1), 101,
  'a page of 100 returns 101 rows — the sentinel is real, not a count');

create temporary table cur as
select r.occurred_at, r.created_at, r.id
from (select * from p1 order by occurred_at desc, created_at desc, id desc limit 100) r
order by r.occurred_at asc, r.created_at asc, r.id asc limit 1;

create temporary table p2 as
select r.* from ctx, cur, public.list_transactions_page(
  hh_a, 100, cur.occurred_at, cur.created_at, cur.id) r;

select is(
  (select count(*)::integer from (
     select id from p1 order by occurred_at desc, created_at desc, id desc limit 100
   ) a join p2 b on a.id = b.id),
  0, 'page 1 and page 2 do not intersect');

select is(
  (select count(distinct id)::integer from (
     select id from (select id, occurred_at, created_at from p1
                     order by occurred_at desc, created_at desc, id desc limit 100) x
     union all
     select id from (select id, occurred_at, created_at from p2
                     order by occurred_at desc, created_at desc, id desc limit 100) y
   ) u),
  200, 'two full pages hold exactly 200 distinct rows');

-- The union of the pages equals the unpaginated query, row for row.
select is(
  (select count(*)::integer from (
     select id from (select id, occurred_at, created_at from p1
                     order by occurred_at desc, created_at desc, id desc limit 100) x
     union
     select id from (select id, occurred_at, created_at from p2
                     order by occurred_at desc, created_at desc, id desc limit 100) y
   ) pages
   where id not in (
     select t.id from ctx, public.transactions t
     where t.household_id = ctx.hh_a and t.is_archived = false
     order by t.occurred_at desc, t.created_at desc, t.id desc
     limit 200
   )),
  0, 'the union of two pages is exactly the first 200 rows of the unpaginated query');

select ok(
  (select count(*) from (
     select occurred_at, created_at, count(*) c
     from p1 group by occurred_at, created_at having count(*) > 1
   ) t) > 0,
  'the fixture really does contain ties on BOTH sort keys');

select is(
  (select count(*)::integer from (
     select id, occurred_at, created_at,
            lag(id) over (order by occurred_at desc, created_at desc, id desc) prev_id,
            lag(occurred_at) over (order by occurred_at desc, created_at desc, id desc) prev_occ,
            lag(created_at) over (order by occurred_at desc, created_at desc, id desc) prev_cre
     from p1
   ) t
   where prev_id is not null and prev_occ = occurred_at and prev_cre = created_at
     and not (prev_id > id)),
  0, 'within a tie the rows are strictly descending by id');

-- ---------------------------------------------------------------------------
-- Cursor validation.
-- ---------------------------------------------------------------------------
select lives_ok(
  format($$ select * from public.list_transactions_page(%L::uuid, 5) $$, (select hh_a from ctx)),
  'a fully absent cursor is accepted (page 1)');
select throws_ok(
  format($$ select * from public.list_transactions_page(%L::uuid, 5, '2026-01-01'::date) $$, (select hh_a from ctx)),
  '22023', null, 'a cursor with only occurred_at is refused');
select throws_ok(
  format($$ select * from public.list_transactions_page(%L::uuid, 5, '2026-01-01'::date, now()) $$, (select hh_a from ctx)),
  '22023', null, 'a cursor with only two parts is refused');
select throws_ok(
  format($$ select * from public.list_transactions_page(%L::uuid, 5, null, null, gen_random_uuid()) $$, (select hh_a from ctx)),
  '22023', null, 'a cursor with only id is refused');

-- ---------------------------------------------------------------------------
-- Limits.
-- ---------------------------------------------------------------------------
select is((select count(*)::integer from ctx, public.list_transactions_page(hh_a, 1) r), 2,
  'limit 1 returns 1 row plus the sentinel');
select is((select count(*)::integer from ctx, public.list_transactions_page(hh_a, 0) r), 2,
  'limit 0 is normalised up to 1, never an error');
select is((select count(*)::integer from ctx, public.list_transactions_page(hh_a, 100000) r), 101,
  'an absurd limit is capped at 100');
select is((select count(*)::integer from ctx, public.list_transactions_page(hh_a, null) r), 101,
  'a null limit falls back to the default');

-- Past the very last row there is nothing at all — the definitive proof that
-- the sentinel is absent at the end rather than merely small.
create temporary table last_row as
select t.occurred_at, t.created_at, t.id
from ctx, public.transactions t
where t.household_id = ctx.hh_a and t.is_archived = false
order by t.occurred_at asc, t.created_at asc, t.id asc
limit 1;

select is(
  (select count(*)::integer from ctx, last_row,
     public.list_transactions_page(hh_a, 100, last_row.occurred_at, last_row.created_at, last_row.id) r),
  0, 'a cursor at the very last row returns nothing: no sentinel, no repeat');

-- ---------------------------------------------------------------------------
-- What the list includes and excludes.
-- ---------------------------------------------------------------------------
select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_a, 100) r
   where r.is_archived = true),
  0, 'archived rows are never returned');
select ok(
  (select count(*) from ctx, public.list_transactions_page(hh_a, 100) r
   where r.status = 'pending') > 0,
  'pending rows ARE returned');
select ok(
  (select count(*) from ctx, public.list_transactions_page(hh_a, 100) r
   where r.status = 'cleared') > 0,
  'cleared rows are returned too');
select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_a, 5) r
   where r.description = 'Future row'),
  1, 'a future-dated row IS listed — this is a ledger of record');
select ok(
  (select r.created_at is not null from ctx, public.list_transactions_page(hh_a, 1) r limit 1),
  'created_at is returned, without which no cursor could be built');

-- ---------------------------------------------------------------------------
-- The six structural filters.
-- ---------------------------------------------------------------------------
select is(
  (select count(*)::integer from ctx, public.list_transactions_page(
     hh_a, 100, null, null, null, ctx.acc_eur) r),
  2, 'account filter: the EUR expense and the cross-currency transfer''s destination leg');
select is(
  (select count(*)::integer from ctx, public.list_transactions_page(
     hh_a, 100, null, null, null, ctx.acc_save) r),
  1, 'account filter finds a transfer by its DESTINATION leg');
select is(
  (select count(*)::integer from ctx, public.list_transactions_page(
     hh_a, 100, null, null, null, ctx.acc_save) r where r.id in (
       select t.id from public.transactions t where t.description = 'Same currency transfer')),
  1, 'the destination-leg transfer is exactly the one expected');

select is(
  (select count(*)::integer from ctx, public.list_transactions_page(
     hh_a, 100, null, null, null, null, ctx.cat_fun) r),
  1, 'category filter returns only that category');
select is(
  (select count(*)::integer from ctx, public.list_transactions_page(
     hh_a, 100, null, null, null, null, null, true) r
   where r.category_id is not null),
  0, 'without-category returns only rows with no category');
select ok(
  (select count(*) from ctx, public.list_transactions_page(
     hh_a, 100, null, null, null, null, null, true) r) > 0,
  'without-category returns something');
select throws_ok(
  format($$ select * from public.list_transactions_page(%L::uuid, 5, null, null, null, null, %L::uuid, true) $$,
         (select hh_a from ctx), (select cat_fun from ctx)),
  '22023', null, 'category and without-category cannot both be requested');

select is(
  (select count(*)::integer from ctx, public.list_transactions_page(
     hh_a, 100, null, null, null, null, null, false, 'transfer') r),
  2, 'type filter returns both transfers');
select is(
  (select count(*)::integer from ctx, public.list_transactions_page(
     hh_a, 100, null, null, null, null, null, false, 'transfer') r
   where r.type <> 'transfer'),
  0, 'type filter returns nothing else');

select is(
  (select count(*)::integer from ctx, public.list_transactions_page(
     hh_a, 100, null, null, null, null, null, false, null, 'EUR') r),
  2, 'currency filter matches EITHER leg: the EUR expense and the cross-currency transfer');
select is(
  (select count(*)::integer from ctx, public.list_transactions_page(
     hh_a, 100, null, null, null, null, null, false, null, 'EUR') r
   where r.description = 'Cross currency transfer'),
  1, 'the cross-currency transfer is found by its DESTINATION currency');

select is(
  (select count(*)::integer from ctx, public.list_transactions_page(
     hh_a, 100, null, null, null, null, null, false, null, null,
     '2026-06-01'::date, '2026-06-03'::date) r),
  3, 'the date range is inclusive at both ends');
select is(
  (select count(*)::integer from ctx, public.list_transactions_page(
     hh_a, 100, null, null, null, null, null, false, null, null,
     '2026-06-02'::date, '2026-06-02'::date) r),
  1, 'a single-day range returns exactly that day');
select throws_ok(
  format($$ select * from public.list_transactions_page(%L::uuid, 5, null, null, null, null, null, false, null, null, '2026-06-05'::date, '2026-06-01'::date) $$,
         (select hh_a from ctx)),
  '22023', null, 'an inverted date range is refused, never silently empty');

-- ---------------------------------------------------------------------------
-- Transfers appear exactly once.
-- ---------------------------------------------------------------------------
select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_a, 100) r
   where r.description = 'Cross currency transfer'),
  1, 'a transfer appears exactly once in the unfiltered list');
select is(
  (select count(*)::integer from ctx, public.list_transactions_page(
     hh_a, 100, null, null, null, ctx.acc_ron) r
   where r.description = 'Cross currency transfer'),
  1, 'a transfer filtered by its source account appears once, not twice');
select is(
  (select count(*)::integer from ctx, public.list_transactions_page(
     hh_a, 100, null, null, null, null, null, false, null, 'RON') r
   where r.description = 'Cross currency transfer'),
  1, 'a transfer whose SOURCE currency matches appears once');

-- The documented cross-leg behaviour: account RON + currency EUR is satisfied
-- by DIFFERENT legs of one transfer, and still yields exactly one row.
select is(
  (select count(*)::integer from ctx, public.list_transactions_page(
     hh_a, 100, null, null, null, ctx.acc_ron, null, false, null, 'EUR') r),
  1, 'account+currency may be satisfied by different legs — carried over unchanged');
select is(
  (select r.description from ctx, public.list_transactions_page(
     hh_a, 100, null, null, null, ctx.acc_ron, null, false, null, 'EUR') r),
  'Cross currency transfer', 'and it is the cross-currency transfer');

-- ---------------------------------------------------------------------------
-- Filters compose with the cursor.
-- ---------------------------------------------------------------------------
select is(
  (select count(*)::integer from ctx, public.list_transactions_page(
     hh_a, 2, null, null, null, null, null, false, 'expense') r),
  3, 'a filtered page still returns limit + 1');
select is(
  (select count(*)::integer from ctx, public.list_transactions_page(
     hh_a, 100, '2026-06-03'::date, timestamptz '2026-06-03 08:00:00+00',
     '00000000-0000-0000-0000-000000000000'::uuid, null, null, false, 'transfer') r),
  1, 'a cursor narrows a filtered result exactly as it narrows an unfiltered one');

-- ---------------------------------------------------------------------------
-- Currency options.
-- ---------------------------------------------------------------------------
select is(
  (select array_agg(c.currency order by c.currency)
   from ctx, public.list_transaction_currencies(hh_a) c),
  array['EUR','RON'], 'the currency list is the distinct union of both legs, sorted');
select is(
  (select count(*)::integer from ctx, public.list_transaction_currencies(hh_a) c
   where c.currency is null),
  0, 'no null currency is returned');
select is(
  (select count(*)::integer from (
     select c.currency, count(*) n from ctx, public.list_transaction_currencies(hh_a) c
     group by c.currency having count(*) > 1) d),
  0, 'each currency appears exactly once');

-- ---------------------------------------------------------------------------
-- The id lookup (F-9b-e-e-2).
-- ---------------------------------------------------------------------------
create temporary table oldest as
select t.id, t.merchant, t.description
from ctx, public.transactions t
where t.household_id = ctx.hh_a and t.is_archived = false
order by t.occurred_at asc, t.created_at asc, t.id asc
limit 1;

select is(
  (select count(*)::integer from ctx, oldest,
     public.get_transactions_by_ids(hh_a, array[oldest.id]) r),
  1, 'a transaction far older than the newest 100 is returned by id');
select is(
  (select r.merchant from ctx, oldest, public.get_transactions_by_ids(hh_a, array[oldest.id]) r),
  (select merchant from oldest),
  'and it carries its merchant — the field the capped list silently dropped');
select is(
  (select r.description from ctx, oldest, public.get_transactions_by_ids(hh_a, array[oldest.id]) r),
  (select description from oldest),
  'and its description');

select is(
  (select count(*)::integer from ctx, oldest,
     public.get_transactions_by_ids(hh_a, array[oldest.id, oldest.id, oldest.id]) r),
  1, 'repeated ids are deduplicated, not returned repeatedly');
select is(
  (select count(*)::integer from ctx,
     public.get_transactions_by_ids(hh_a, array[]::uuid[]) r),
  0, 'an empty array returns nothing and raises nothing');
select is(
  (select count(*)::integer from ctx,
     public.get_transactions_by_ids(hh_a, array[gen_random_uuid()]) r),
  0, 'an unknown id simply is not returned');
select is(
  (select count(*)::integer from ctx,
     public.get_transactions_by_ids(hh_a, array[null]::uuid[]) r),
  0, 'a null id is stripped rather than poisoning the query');
select is(
  (select count(*)::integer from ctx, public.get_transactions_by_ids(hh_a, (
     select array_agg(t.id) from public.transactions t
     where t.household_id = ctx.hh_a and t.is_archived = true)) r),
  0, 'an archived transaction is NOT returned, for parity with the list it replaces');
select throws_ok(
  format($$ select * from public.get_transactions_by_ids(%L::uuid, (select array_agg(gen_random_uuid()) from generate_series(1, 1501))) $$,
         (select hh_a from ctx)),
  '22023', null, 'more than 1500 ids is refused');
select lives_ok(
  format($$ select * from public.get_transactions_by_ids(%L::uuid, (select array_agg(gen_random_uuid()) from generate_series(1, 1500))) $$,
         (select hh_a from ctx)),
  'exactly 1500 ids is accepted');
select throws_ok(
  format($$ select * from public.get_transactions_by_ids(%L::uuid, null) $$, (select hh_a from ctx)),
  '22023', null, 'a null array is refused');

-- ---------------------------------------------------------------------------
-- Household isolation: user B.
-- ---------------------------------------------------------------------------
reset role;
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-00000000e002","role":"authenticated"}', true);
select public.ensure_personal_setup();
update ctx set hh_b = (select id from public.households
  where created_by = '00000000-0000-0000-0000-00000000e002');

insert into public.accounts (household_id, name, type, currency, initial_balance)
select hh_b, 'B account', 'checking', 'RON', 0 from ctx returning id \gset b_
update ctx set acc_b = :'b_id';

insert into public.transactions
  (household_id, type, status, source, account_id, amount, currency,
   base_amount, base_currency, occurred_at, description, created_at)
select hh_b, 'expense', 'cleared', 'manual', acc_b, 5, 'RON', 5, 'RON',
       date '2026-05-05', 'B row', timestamptz '2026-05-05 08:00:00+00' from ctx;

select is((select count(*)::integer from ctx, public.list_transactions_page(hh_b, 100) r), 1,
  'user B sees exactly their own single row');
select throws_ok(
  format($$ select * from public.list_transactions_page(%L::uuid, 5) $$, (select hh_a from ctx)),
  '42501', null, 'user B cannot page user A''s household');
select throws_ok(
  format($$ select * from public.list_transaction_currencies(%L::uuid) $$, (select hh_a from ctx)),
  '42501', null, 'user B cannot list user A''s currencies');
select throws_ok(
  format($$ select * from public.get_transactions_by_ids(%L::uuid, array[gen_random_uuid()]) $$, (select hh_a from ctx)),
  '42501', null, 'user B cannot look up ids in user A''s household');

-- B's OWN household with A's account id: a valid household paired with a
-- foreign resource must be refused, not answered with silence.
select throws_ok(
  format($$ select * from public.list_transactions_page(%L::uuid, 5, null, null, null, %L::uuid) $$,
         (select hh_b from ctx), (select acc_ron from ctx)),
  '42501', null, 'own household + foreign account id is refused');
select throws_ok(
  format($$ select * from public.list_transactions_page(%L::uuid, 5, null, null, null, null, %L::uuid) $$,
         (select hh_b from ctx), (select cat_food from ctx)),
  '42501', null, 'own household + foreign category id is refused');

-- A cursor taken from A's data, replayed in B's household, leaks nothing.
select is(
  (select count(*)::integer from ctx, public.list_transactions_page(
     hh_b, 100, '2026-06-03'::date, timestamptz '2026-06-03 08:00:00+00',
     '00000000-0000-0000-0000-000000000000'::uuid) r
   where r.description <> 'B row'),
  0, 'a cursor cannot be used to exfiltrate another household''s rows');

-- B asking for A's transaction ids gets nothing back.
select is(
  (select count(*)::integer from ctx, oldest,
     public.get_transactions_by_ids(hh_b, array[oldest.id]) r),
  0, 'B asking for A''s transaction id receives no row');

-- ---------------------------------------------------------------------------
-- A member of neither household, and no authentication at all.
-- ---------------------------------------------------------------------------
-- No role AND no JWT claim: `auth.uid()` is null, which is a different and
-- earlier refusal than "not a member".
reset role;
select set_config('request.jwt.claims', '', true);
select throws_ok(
  format($$ select * from public.list_transactions_page(%L::uuid, 5) $$, (select hh_a from ctx)),
  '28000', null, 'an unauthenticated caller is refused outright');

select * from finish();
rollback;
