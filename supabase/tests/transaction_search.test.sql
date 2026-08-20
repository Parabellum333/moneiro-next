-- Premium 1.0 Gate 9b-e-g — server-side transaction search, in real
-- PostgreSQL.
--
-- The client-side filter this replaces could be proved with a unit test over
-- an array. A database search cannot: whether a term crosses a household
-- boundary, whether `%` typed by a user becomes wildcard syntax, whether the
-- folded comparison agrees with the TypeScript, and whether search still
-- composes with a keyset cursor are all properties of the SQL, so they are
-- asserted here against the real function under real RLS.

begin;
select plan(92);

-- ---------------------------------------------------------------------------
-- Shape, volatility and security.
-- ---------------------------------------------------------------------------
select has_function('public', 'list_transactions_page',
  array['uuid','integer','date','timestamptz','uuid','uuid','uuid','boolean','text','text','date','date','text'],
  'list_transactions_page now takes p_search as its 13th argument');

select is((select count(*)::integer from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'list_transactions_page'), 1,
  'exactly ONE list_transactions_page exists — the 12-arg overload was replaced, not shadowed');

select has_function('public', 'transaction_search_key', array['text'],
  'the folding function exists');

select is((select p.provolatile from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname='public' and p.proname='transaction_search_key'), 'i',
  'transaction_search_key is IMMUTABLE — required for a generated column');

select is((select p.proisstrict from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname='public' and p.proname='transaction_search_key'), true,
  'transaction_search_key is STRICT, so null text never folds to the empty string');

select is((select p.prosecdef from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname='public' and p.proname='list_transactions_page'), false,
  'list_transactions_page is still SECURITY INVOKER');
select is((select p.prosecdef from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname='public' and p.proname='transaction_search_key'), false,
  'transaction_search_key is SECURITY INVOKER');

select is((select p.proconfig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname='public' and p.proname='list_transactions_page'), array['search_path=""'],
  'list_transactions_page still pins search_path');
select is((select p.proconfig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname='public' and p.proname='transaction_search_key'), array['search_path=""'],
  'transaction_search_key pins search_path');

select ok(not has_function_privilege('public',
  'public.list_transactions_page(uuid,integer,date,timestamptz,uuid,uuid,uuid,boolean,text,text,date,date,text)', 'EXECUTE'),
  'PUBLIC has no EXECUTE on the searching page function');
select ok(not has_function_privilege('anon',
  'public.list_transactions_page(uuid,integer,date,timestamptz,uuid,uuid,uuid,boolean,text,text,date,date,text)', 'EXECUTE'),
  'anon has no EXECUTE on the searching page function');
select ok(has_function_privilege('authenticated',
  'public.list_transactions_page(uuid,integer,date,timestamptz,uuid,uuid,uuid,boolean,text,text,date,date,text)', 'EXECUTE'),
  'authenticated has EXECUTE on the searching page function');

select ok((select relrowsecurity from pg_class where oid = 'public.transactions'::regclass),
  'RLS is still enabled on transactions');

-- The two indexes earlier gates measured must survive this one.
select ok((select count(*) from pg_indexes
   where tablename='transactions' and indexname='transactions_household_keyset_idx') = 1,
  'the keyset index was NOT dropped');
select ok((select count(*) from pg_indexes
   where tablename='transactions' and indexname='transactions_household_date_idx') = 1,
  'the household/date index was NOT dropped');

-- No index or extension was added: the stored column made both unnecessary,
-- and this pins that finding so a later change has to argue with a test.
select is((select count(*)::integer from pg_extension where extname in ('pg_trgm','btree_gin','unaccent')), 0,
  'no search extension was installed — the stored column removed the need');

select is((select a.attgenerated from pg_attribute a
  where a.attrelid='public.transactions'::regclass and a.attname='merchant_search'), 's',
  'merchant_search is a STORED generated column');
select is((select a.attgenerated from pg_attribute a
  where a.attrelid='public.transactions'::regclass and a.attname='description_search'), 's',
  'description_search is a STORED generated column');

-- ---------------------------------------------------------------------------
-- The folding contract. These exact strings are also asserted from the
-- TypeScript side in `transactionSearchParity.test.ts`; if either
-- implementation drifts, one of the two suites fails.
-- ---------------------------------------------------------------------------
select is(public.transaction_search_key('Alimentație'), 'alimentatie',
  'Romanian comma-below folds and lowercases');
select is(public.transaction_search_key('ALIMENTAŢIE'), 'alimentatie',
  'the cedilla variant folds to the same key as the comma-below one');
select is(public.transaction_search_key('Kaufland'), 'kaufland', 'case folds');
select is(public.transaction_search_key('București'), 'bucuresti', 's-comma folds');
select is(public.transaction_search_key('Târgu Mureș'), 'targu mures', 'a-circumflex folds');
select is(public.transaction_search_key('Café Ürünler ñandú'), 'cafe urunler nandu',
  'non-Romanian Latin diacritics fold too');
select is(public.transaction_search_key('Straße Ø đ'), 'straße ø đ',
  'characters that do NOT decompose are left alone, exactly as the client does');
select is(public.transaction_search_key(''), '', 'the empty string folds to the empty string');
select is(public.transaction_search_key(null), null, 'null folds to null, never to the empty string');

-- ---------------------------------------------------------------------------
-- Two households, one shared vocabulary.
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000f001', 'search-a@example.test'),
  ('00000000-0000-0000-0000-00000000f002', 'search-b@example.test');

insert into public.profiles
  (id, country_code, fiscal_residence_country_code, locale, base_currency, timezone, onboarding_completed)
values
  ('00000000-0000-0000-0000-00000000f001', 'RO','RO','ro-RO','RON','Europe/Bucharest', true),
  ('00000000-0000-0000-0000-00000000f002', 'RO','RO','ro-RO','RON','Europe/Bucharest', true);

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-00000000f001","role":"authenticated"}', true);
select public.ensure_personal_setup();

create temporary table ctx (
  hh_a uuid, hh_b uuid,
  acc_ron uuid, acc_eur uuid, acc_save uuid,
  cat_food uuid, cat_fun uuid
) on commit drop;
insert into ctx (hh_a) select id from public.households
  where created_by = '00000000-0000-0000-0000-00000000f001';

insert into public.accounts (household_id, name, type, currency, initial_balance)
select hh_a, 'SRCH RON', 'checking', 'RON', 0 from ctx returning id \gset ron_
update ctx set acc_ron = :'ron_id';
insert into public.accounts (household_id, name, type, currency, initial_balance)
select hh_a, 'SRCH EUR', 'checking', 'EUR', 0 from ctx returning id \gset eur_
update ctx set acc_eur = :'eur_id';
insert into public.accounts (household_id, name, type, currency, initial_balance)
select hh_a, 'SRCH Save', 'savings', 'RON', 0 from ctx returning id \gset sav_
update ctx set acc_save = :'sav_id';

insert into public.categories (household_id, name, kind)
select hh_a, 'SRCH food', 'expense' from ctx returning id \gset food_
update ctx set cat_food = :'food_id';
insert into public.categories (household_id, name, kind)
select hh_a, 'SRCH fun', 'expense' from ctx returning id \gset fun_
update ctx set cat_fun = :'fun_id';

-- 90 filler rows, three per (occurred_at, created_at) tie group — the exact
-- tie shape `record_debt_payment` writes — none of which mention the probes.
insert into public.transactions
  (household_id, type, status, source, account_id, category_id, amount, currency,
   base_amount, base_currency, occurred_at, merchant, description, created_at)
select hh_a, 'expense', 'cleared', 'manual', acc_ron, cat_food,
       10 + (g % 50), 'RON', 10 + (g % 50), 'RON',
       date '2026-01-01' + (g / 3), 'Filler ' || (g % 9), 'Row ' || g,
       timestamptz '2026-01-01 08:00:00+00' + ((g / 3) * interval '1 day')
from ctx, generate_series(1, 90) g;

-- The probes. Each isolates one property of the search.
-- The expense probes all carry the same expense category, so "search +
-- category" and "search + without-category" partition them cleanly.
insert into public.transactions
  (household_id, type, status, source, account_id, category_id, amount, currency,
   base_amount, base_currency, occurred_at, merchant, description, created_at)
select hh_a, 'expense', 'cleared', 'manual', acc_ron, cat_fun, v.amt, 'RON', v.amt, 'RON',
       v.day, v.merch, v.descr, v.made
from ctx, (values
  (111::numeric, date '2026-03-01', 'Alimentație Piața', null::text, timestamptz '2026-03-01 09:00:00+00'),
  (112,          date '2026-03-02', 'KAUFLAND SRL',      null,        timestamptz '2026-03-02 09:00:00+00'),
  (113,          date '2026-03-03', null,                'Cumpărături la Târgu Mureș', timestamptz '2026-03-03 09:00:00+00'),
  (114,          date '2026-03-04', 'Reducere 50% acum', null,        timestamptz '2026-03-04 09:00:00+00'),
  (115,          date '2026-03-05', 'Cod_secret AB',     null,        timestamptz '2026-03-05 09:00:00+00'),
  (116,          date '2026-03-06', 'Back\slash Ltd',    null,        timestamptz '2026-03-06 09:00:00+00'),
  (117,          date '2026-03-07', 'O''Neill Sport',    null,        timestamptz '2026-03-07 09:00:00+00'),
  (118,          date '2026-03-08', null,                null,        timestamptz '2026-03-08 09:00:00+00')
) as v(amt, day, merch, descr, made);

-- Income carries NO category: `guard_transaction_category_kind` refuses an
-- expense category on an income row, and inventing an income category here
-- would be fixture noise. It is one of the three uncategorised matches below.
insert into public.transactions
  (household_id, type, status, source, account_id, amount, currency,
   base_amount, base_currency, occurred_at, merchant, description, created_at)
select hh_a, 'income', 'cleared', 'manual', acc_ron, 119, 'RON', 119, 'RON',
       date '2026-03-09', 'Salariu Kaufland', 'venit',
       timestamptz '2026-03-09 09:00:00+00' from ctx;

-- A same-currency and a cross-currency transfer, both mentioning the probe
-- word, so "a transfer matches once" is testable from both legs.
insert into public.transactions
  (household_id, type, status, source, account_id, currency, amount,
   to_account_id, to_currency, to_amount, base_amount, base_currency,
   occurred_at, merchant, description, created_at)
select hh_a, 'transfer', 'cleared', 'manual', acc_ron, 'RON', 500,
       acc_save, 'RON', 500, 500, 'RON',
       date '2026-03-10', 'Transfer Kaufland card', null,
       timestamptz '2026-03-10 09:00:00+00' from ctx;

insert into public.transactions
  (household_id, type, status, source, account_id, currency, amount,
   to_account_id, to_currency, to_amount, base_amount, base_currency,
   occurred_at, merchant, description, created_at)
select hh_a, 'transfer', 'cleared', 'manual', acc_ron, 'RON', 1000,
       acc_eur, 'EUR', 200, 1000, 'RON',
       date '2026-03-11', 'Transfer Kaufland euro', null,
       timestamptz '2026-03-11 09:00:00+00' from ctx;

-- Archived rows are invisible to the list, search or no search.
insert into public.transactions
  (household_id, type, status, source, account_id, category_id, amount, currency,
   base_amount, base_currency, occurred_at, merchant, is_archived, created_at)
select hh_a, 'expense', 'cleared', 'manual', acc_ron, cat_food, 999, 'RON', 999, 'RON',
       date '2026-03-12', 'Kaufland arhivat', true, timestamptz '2026-03-12 09:00:00+00' from ctx;

-- ---------------------------------------------------------------------------
-- The generated columns are maintained by the database, not by the caller.
-- ---------------------------------------------------------------------------
select is(
  (select t.merchant_search from public.transactions t, ctx
   where t.household_id = ctx.hh_a and t.merchant = 'Alimentație Piața'),
  'alimentatie piata',
  'merchant_search is folded on insert');

update public.transactions t set merchant = 'Alimentație Piața Nouă'
from ctx where t.household_id = ctx.hh_a and t.merchant = 'Alimentație Piața';
select is(
  (select t.merchant_search from public.transactions t, ctx
   where t.household_id = ctx.hh_a and t.merchant = 'Alimentație Piața Nouă'),
  'alimentatie piata noua',
  'merchant_search is re-folded on update — it cannot go stale');
update public.transactions t set merchant = 'Alimentație Piața'
from ctx where t.household_id = ctx.hh_a and t.merchant = 'Alimentație Piața Nouă';

-- ---------------------------------------------------------------------------
-- No search: unchanged behaviour.
-- ---------------------------------------------------------------------------
select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_a, 100)),
  101,
  'a page of 100 still returns 101 rows — the sentinel survives this gate');

select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_a, 100, p_search => null)),
  101,
  'a null search is not a search');

select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_a, 100, p_search => '')),
  101,
  'an empty search is not a search');

select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_a, 100, p_search => '     ')),
  101,
  'a whitespace-only search is not a search');

select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_a, 100, p_search => E'\t\n  ')),
  101,
  'tabs and newlines are whitespace too');

-- ---------------------------------------------------------------------------
-- Matching: the two searchable fields, case, diacritics.
-- ---------------------------------------------------------------------------
select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_a, 100, p_search => 'kaufland')),
  4,
  'lowercase term finds the uppercase merchant, the income, and both transfers');

select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_a, 100, p_search => 'KAUFLAND')),
  4,
  'search is case-insensitive in the other direction too');

select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_a, 100, p_search => 'KaUfLaNd')),
  4,
  'mixed case is the same search');

select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_a, 100, p_search => 'alimentatie')),
  1,
  'an unaccented term finds the accented merchant');

select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_a, 100, p_search => 'Alimentație')),
  1,
  'the accented term finds it as well');

select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_a, 100, p_search => 'ALIMENTAŢIE')),
  1,
  'the cedilla spelling finds the comma-below merchant');

select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_a, 100, p_search => 'targu mures')),
  1,
  'DESCRIPTION is searched, not only merchant, and folds the same way');

select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_a, 100, p_search => 'venit')),
  1,
  'a term matching only the description still finds the row');

select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_a, 100, p_search => 'piaț')),
  1,
  'a partial word matches — this is a substring search, as it always was');

select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_a, 100, p_search => 'nu-exista-nicaieri')),
  0,
  'a term nothing matches returns nothing, not everything');

-- ---------------------------------------------------------------------------
-- Fields that must NOT be searchable.
-- ---------------------------------------------------------------------------
select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_a, 100, p_search => 'SRCH RON')),
  0,
  'the ACCOUNT NAME is not searchable');
select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_a, 100, p_search => 'SRCH fun')),
  0,
  'the CATEGORY NAME is not searchable');
select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_a, 100, p_search => '111')),
  0,
  'the AMOUNT is not searchable');
select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_a, 100, p_search => 'RON')),
  0,
  'the CURRENCY CODE is not searchable');
select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_a, 100, p_search => 'expense')),
  0,
  'the TYPE is not searchable');
select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_a, 100, p_search => 'cleared')),
  0,
  'the STATUS is not searchable');
select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_a, 100, p_search => '2026-03-01')),
  0,
  'the DATE is not searchable as text');

-- ---------------------------------------------------------------------------
-- LIKE metacharacters are user text, never syntax.
-- ---------------------------------------------------------------------------
select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_a, 100, p_search => '%')),
  1,
  'a bare percent finds only the row containing a literal percent...');

select ok(
  (select count(*) from ctx, public.list_transactions_page(hh_a, 100)) >
  (select count(*) from ctx, public.list_transactions_page(hh_a, 100, p_search => '%')),
  '...and not the whole household, which is what an unescaped wildcard would return');

select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_a, 100, p_search => '50%')),
  1,
  'searching for a literal "50%" finds exactly the merchant containing it');

select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_a, 100, p_search => '%%%')),
  0,
  'several percent signs are still literal');

select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_a, 100, p_search => '_')),
  1,
  'an underscore matches the literal underscore, not any character');

select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_a, 100, p_search => 'cod_secret')),
  1,
  'an underscore inside a term is literal');

select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_a, 100, p_search => 'codXsecret')),
  0,
  'the underscore really was literal — a wildcard would have matched this');

select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_a, 100, p_search => E'back\\slash')),
  1,
  'a backslash in the term is literal');

select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_a, 100, p_search => E'\\')),
  1,
  'a lone backslash is a literal search, not a dangling escape');

select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_a, 100, p_search => 'o''neill')),
  1,
  'a single quote is data, not syntax');

select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_a, 100, p_search => '''; drop table public.transactions; --')),
  0,
  'an injection attempt is just a string that matches nothing');

select ok(
  (select count(*) from public.transactions) > 0,
  'and the table is still there afterwards');

-- ---------------------------------------------------------------------------
-- Rows with no text at all.
-- ---------------------------------------------------------------------------
select ok(
  not exists (
    select 1 from ctx, public.list_transactions_page(hh_a, 100, p_search => 'kaufland') r
    where r.merchant is null and r.description is null),
  'a row with neither merchant nor description never matches a search');

select ok(
  exists (
    select 1 from ctx, public.list_transactions_page(hh_a, 100) r
    where r.merchant is null and r.description is null),
  '...but it is still listed when there is no search');

-- ---------------------------------------------------------------------------
-- Archived rows stay out.
-- ---------------------------------------------------------------------------
select ok(
  not exists (
    select 1 from ctx, public.list_transactions_page(hh_a, 100, p_search => 'kaufland') r
    where r.is_archived),
  'an archived row is never returned, even when it matches the search');

select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_a, 100, p_search => 'arhivat')),
  0,
  'the archived row cannot be reached by searching its own text');

-- ---------------------------------------------------------------------------
-- Transfers: matched once, from either leg.
-- ---------------------------------------------------------------------------
select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_a, 100, p_search => 'transfer kaufland')),
  2,
  'the two transfers match once each, never once per leg');

select is(
  (select count(*)::integer from ctx, public.list_transactions_page(
     hh_a, 100, p_account_id => (select acc_save from ctx), p_search => 'kaufland')),
  1,
  'search plus the DESTINATION account still finds the transfer exactly once');

select is(
  (select count(*)::integer from ctx, public.list_transactions_page(
     hh_a, 100, p_currency => 'EUR', p_search => 'kaufland')),
  1,
  'search plus a currency held only by the destination leg finds it once');

-- ---------------------------------------------------------------------------
-- Search composes with every structural filter.
-- ---------------------------------------------------------------------------
select is(
  (select count(*)::integer from ctx, public.list_transactions_page(
     hh_a, 100, p_account_id => (select acc_ron from ctx), p_search => 'kaufland')),
  4, 'search + account');

select is(
  (select count(*)::integer from ctx, public.list_transactions_page(
     hh_a, 100, p_category_id => (select cat_fun from ctx), p_search => 'kaufland')),
  1, 'search + category — only the categorised KAUFLAND expense');

select is(
  (select count(*)::integer from ctx, public.list_transactions_page(
     hh_a, 100, p_without_category => true, p_search => 'kaufland')),
  3, 'search + without-category — the income and both transfers');

select is(
  (select count(*)::integer from ctx, public.list_transactions_page(
     hh_a, 100, p_type => 'income', p_search => 'kaufland')),
  1, 'search + type');

select is(
  (select count(*)::integer from ctx, public.list_transactions_page(
     hh_a, 100, p_currency => 'RON', p_search => 'kaufland')),
  4, 'search + currency');

select is(
  (select count(*)::integer from ctx, public.list_transactions_page(
     hh_a, 100, p_date_from => date '2026-03-09', p_date_to => date '2026-03-11',
     p_search => 'kaufland')),
  3, 'search + an inclusive date range');

select is(
  (select count(*)::integer from ctx, public.list_transactions_page(
     hh_a, 100, p_type => 'transfer', p_date_from => date '2026-03-11',
     p_search => 'kaufland')),
  1, 'search + three filters at once');

-- The refusals still fire when a search is also present.
select throws_ok(
  $$ select * from public.list_transactions_page(
       (select hh_a from ctx), 100, date '2026-03-01', null, null, p_search => 'kaufland') $$,
  '22023', null, 'a partial cursor is still refused when searching');

select throws_ok(
  $$ select * from public.list_transactions_page(
       (select hh_a from ctx), 100,
       p_date_from => date '2026-12-31', p_date_to => date '2026-01-01', p_search => 'x') $$,
  '22023', null, 'an inverted date range is still refused when searching');

-- ---------------------------------------------------------------------------
-- Search plus the keyset cursor: no duplicates, nothing lost.
-- ---------------------------------------------------------------------------
create temporary table s1 as
select r.* from ctx, public.list_transactions_page(hh_a, 2, p_search => 'kaufland') r;
select is((select count(*)::integer from s1), 3,
  'a search page of 2 returns 3 — the sentinel works with a search too');

create temporary table scur as
select r.occurred_at, r.created_at, r.id
from (select * from s1 order by occurred_at desc, created_at desc, id desc limit 2) r
order by r.occurred_at asc, r.created_at asc, r.id asc limit 1;

create temporary table s2 as
select r.* from ctx, scur, public.list_transactions_page(
  hh_a, 2, scur.occurred_at, scur.created_at, scur.id, p_search => 'kaufland') r;

select is(
  (select count(*)::integer from
     (select id from s1 order by occurred_at desc, created_at desc, id desc limit 2) a
   join s2 b on a.id = b.id),
  0, 'searched page 1 and page 2 do not intersect');

select is(
  (select count(distinct id)::integer from (
     select id from (select id from s1 order by occurred_at desc, created_at desc, id desc limit 2) x
     union all select id from s2) u),
  4, 'the two searched pages cover all four matches, with no id lost or repeated');

select is(
  (select count(*)::integer from (
     select id from (select id from s1 order by occurred_at desc, created_at desc, id desc limit 2) x
     union all select id from s2) u),
  4, 'and no id appears twice across the two pages');

-- ---------------------------------------------------------------------------
-- Ordering stays total under a search, including across a deliberate tie.
-- ---------------------------------------------------------------------------
insert into public.transactions
  (household_id, type, status, source, account_id, category_id, amount, currency,
   base_amount, base_currency, occurred_at, merchant, created_at)
select hh_a, 'expense', 'cleared', 'manual', acc_ron, cat_food, 200 + g, 'RON', 200 + g, 'RON',
       date '2026-04-01', 'Tiebreak Kaufland ' || g, timestamptz '2026-04-01 10:00:00+00'
from ctx, generate_series(1, 3) g;

select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_a, 100, p_search => 'tiebreak')),
  3, 'all three tied rows are returned by the search');

select is(
  (select array_agg(r.id order by r.occurred_at desc, r.created_at desc, r.id desc)
   from ctx, public.list_transactions_page(hh_a, 100, p_search => 'tiebreak') r),
  (select array_agg(t.id order by t.occurred_at desc, t.created_at desc, t.id desc)
   from public.transactions t, ctx
   where t.household_id = ctx.hh_a and t.merchant like 'Tiebreak%'),
  'rows sharing occurred_at AND created_at are ordered by id, not by luck');

select ok(
  (select count(distinct r.id) = count(r.id)
   from ctx, public.list_transactions_page(hh_a, 100, p_search => 'kaufland') r),
  'a searched page contains no duplicate id');

-- ---------------------------------------------------------------------------
-- Household isolation, non-members and anon.
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-00000000f002","role":"authenticated"}', true);
select public.ensure_personal_setup();
update ctx set hh_b = (select id from public.households
  where created_by = '00000000-0000-0000-0000-00000000f002');

insert into public.accounts (household_id, name, type, currency, initial_balance)
select hh_b, 'B RON', 'checking', 'RON', 0 from ctx returning id \gset bacc_

insert into public.transactions
  (household_id, type, status, source, account_id, amount, currency,
   base_amount, base_currency, occurred_at, merchant, created_at)
select hh_b, 'expense', 'cleared', 'manual', :'bacc_id', 42, 'RON', 42, 'RON',
       date '2026-03-01', 'Kaufland al lui B', timestamptz '2026-03-01 09:00:00+00' from ctx;

select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_b, 100, p_search => 'kaufland')),
  1,
  'B searching B''s household sees only B''s matching row');

select throws_ok(
  $$ select * from public.list_transactions_page(
       (select hh_a from ctx), 100, p_search => 'kaufland') $$,
  '42501', null,
  'B cannot search A''s household, even with a term that matches there');

-- Back to A: B's row must not be reachable.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-00000000f001","role":"authenticated"}', true);

select ok(
  not exists (
    select 1 from ctx, public.list_transactions_page(hh_a, 100, p_search => 'kaufland') r
    where r.merchant = 'Kaufland al lui B'),
  'A''s search never reaches B''s row, though both contain the term');

select is(
  (select count(*)::integer from ctx, public.list_transactions_page(hh_a, 100, p_search => 'al lui B')),
  0,
  'a term unique to B''s row finds nothing in A''s household');

-- The household id must be a literal before the role changes: `anon` has no
-- privilege on this session's temporary table, and a permission error there
-- would mask the authentication error we are actually asserting.
select hh_a as anon_probe_hh from ctx \gset

-- An authenticated ROLE with no subject claim: this is the path the
-- function's own `authentication required` guard exists for, and it fires
-- before any search predicate is built.
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok(
  format($$ select * from public.list_transactions_page(%L::uuid, 100, p_search => 'kaufland') $$,
         :'anon_probe_hh'),
  '28000', null,
  'a caller with no subject claim is refused before any search happens');

-- `anon` never even reaches that guard: EXECUTE was revoked, so the refusal
-- comes from the grant. That is a stronger denial than the in-body check, and
-- asserting the weaker code here would have quietly hidden a lost REVOKE.
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok(
  format($$ select * from public.list_transactions_page(%L::uuid, 100, p_search => 'kaufland') $$,
         :'anon_probe_hh'),
  '42501', null,
  'anon is refused by the missing EXECUTE grant, before the function body runs');

select * from finish();
rollback;
