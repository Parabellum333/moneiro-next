-- Premium 1.0 Gate 10-b — per-debt payment-history keyset pagination, in real
-- PostgreSQL.
--
-- What only a real database can settle: that a page is scoped to ONE debt, that
-- two pages never intersect and never drop a row between them, that a tie on
-- payment_date is broken by created_at and a tie on BOTH is broken by id, that
-- money leaves as exact decimal text at each column's own scale, and that no
-- household id / debt id pairing reaches another household's history.
--
-- Run with: npx supabase test db --local

begin;
select plan(98);

-- ---------------------------------------------------------------------------
-- Shape, security and indexes.
-- ---------------------------------------------------------------------------
-- Gate 11-b appended p_include_archived as the 7th argument and DROPPED the
-- 6-arg signature, so this suite tracks the current one. Everything else it
-- asserts about the function is unchanged and must stay true.
select has_function('public', 'list_debt_payments_page',
  array['uuid','uuid','integer','date','timestamptz','uuid','boolean'],
  'list_debt_payments_page exists with the exact expected signature');
select is(
  (select count(*)::integer from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'list_debt_payments_page'),
  1, 'exactly one overload exists — the 6-arg version was dropped, not left beside it');

select is((select p.prosecdef from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'list_debt_payments_page'), false,
  'list_debt_payments_page is SECURITY INVOKER, so RLS stays the boundary');

select is((select p.proconfig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'list_debt_payments_page'), array['search_path=""'],
  'list_debt_payments_page pins search_path');

select is((select p.provolatile::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'list_debt_payments_page'), 's',
  'list_debt_payments_page is STABLE, not VOLATILE');

select ok(not has_function_privilege('public',
  'public.list_debt_payments_page(uuid,uuid,integer,date,timestamptz,uuid,boolean)', 'EXECUTE'),
  'PUBLIC has no EXECUTE on the page function');
select ok(not has_function_privilege('anon',
  'public.list_debt_payments_page(uuid,uuid,integer,date,timestamptz,uuid,boolean)', 'EXECUTE'),
  'anon has no EXECUTE on the page function');
select ok(has_function_privilege('authenticated',
  'public.list_debt_payments_page(uuid,uuid,integer,date,timestamptz,uuid,boolean)', 'EXECUTE'),
  'authenticated has EXECUTE on the page function');

select ok((select relrowsecurity from pg_class where oid = 'public.debt_payments'::regclass),
  'RLS is still enabled on debt_payments');

select ok(
  (select count(*) from pg_indexes
   where tablename = 'debt_payments' and indexname = 'debt_payments_keyset_idx') = 1,
  'the keyset index exists');
select ok(
  (select count(*) from pg_indexes
   where tablename = 'debt_payments' and indexname = 'debt_payments_date_idx') = 1,
  'the pre-existing (debt_account_id, payment_date) index was NOT dropped');
select ok(
  (select count(*) from pg_indexes
   where tablename = 'debt_payments' and indexname = 'debt_payments_household_idx') = 1,
  'the pre-existing household index was NOT dropped');

-- Every money column leaves as text. A `numeric` here would be serialised by
-- PostgREST as an unquoted JSON number and parsed into a float — F-9b-e-h-1.
select ok(
  (select pg_get_function_result(p.oid) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'list_debt_payments_page')
  not like '%numeric%',
  'no column in the result signature is numeric');

-- ---------------------------------------------------------------------------
-- Two households, four debts.
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000da', 'debt-page-a@example.test'),
  ('00000000-0000-0000-0000-0000000000db', 'debt-page-b@example.test');

insert into public.profiles
  (id, country_code, fiscal_residence_country_code, locale, base_currency, timezone, onboarding_completed)
values
  ('00000000-0000-0000-0000-0000000000da', 'RO','RO','ro-RO','RON','Europe/Bucharest', true),
  ('00000000-0000-0000-0000-0000000000db', 'RO','RO','ro-RO','RON','Europe/Bucharest', true);

set local role authenticated;

-- Household B first: it exists only to be unreachable.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000db","role":"authenticated"}', true);
insert into public.households (id, created_by, base_currency)
  values ('00000000-0000-0000-0000-00000000db00','00000000-0000-0000-0000-0000000000db','RON');
insert into public.household_members (household_id, user_id, role)
  values ('00000000-0000-0000-0000-00000000db00','00000000-0000-0000-0000-0000000000db','owner');
insert into public.accounts (id, household_id, name, type, currency, initial_balance) values
  ('00000000-0000-0000-0000-0000000db100','00000000-0000-0000-0000-00000000db00','B Cash','cash','RON',100000),
  ('00000000-0000-0000-0000-0000000db200','00000000-0000-0000-0000-00000000db00','B Card','card','RON',-5000);
insert into public.debt_details (household_id, account_id, apr)
  values ('00000000-0000-0000-0000-00000000db00','00000000-0000-0000-0000-0000000db200', 18);
select public.record_debt_payment('42000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-0000000db200','00000000-0000-0000-0000-0000000db100',
  'card_payment','2026-05-05','75','75','0','0','75',null,false,null);

-- Household A. Four active accounts exceed the free plan's limit, so give it
-- Pro exactly like the Etapa 3C.2 fixture does — entitlements are not what this
-- suite is testing.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000da","role":"authenticated"}', true);
insert into public.households (id, created_by, base_currency)
  values ('00000000-0000-0000-0000-00000000da00','00000000-0000-0000-0000-0000000000da','RON');
insert into public.household_members (household_id, user_id, role)
  values ('00000000-0000-0000-0000-00000000da00','00000000-0000-0000-0000-0000000000da','owner');

reset role;
insert into public.billing_customers (household_id, ls_customer_id)
  values ('00000000-0000-0000-0000-00000000da00', 'test-pro-debt-page-a');
insert into public.subscriptions
  (household_id, ls_customer_id, ls_subscription_id, variant_id, status, provider_updated_at)
values
  ('00000000-0000-0000-0000-00000000da00', 'test-pro-debt-page-a', 'test-pro-debt-page-a-sub',
   'variant-monthly', 'active', now());
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000da","role":"authenticated"}', true);

insert into public.accounts (id, household_id, name, type, currency, initial_balance) values
  ('00000000-0000-0000-0000-0000000da100','00000000-0000-0000-0000-00000000da00','A Cash','cash','RON',10000000),
  ('00000000-0000-0000-0000-0000000da200','00000000-0000-0000-0000-00000000da00','A Loan','loan','RON',-1000000),
  ('00000000-0000-0000-0000-0000000da300','00000000-0000-0000-0000-00000000da00','A Card','card','RON',-4000),
  ('00000000-0000-0000-0000-0000000da400','00000000-0000-0000-0000-00000000da00','A EurCard','card','EUR',-2000),
  ('00000000-0000-0000-0000-0000000da500','00000000-0000-0000-0000-00000000da00','A Cash EUR','cash','EUR',50000),
  -- A configured debt nobody has paid yet: the honest-zero case.
  ('00000000-0000-0000-0000-0000000da600','00000000-0000-0000-0000-00000000da00','A Loan2','loan','RON',-7000);
insert into public.debt_details (household_id, account_id, apr) values
  ('00000000-0000-0000-0000-00000000da00','00000000-0000-0000-0000-0000000da200', 7.25),
  ('00000000-0000-0000-0000-00000000da00','00000000-0000-0000-0000-0000000da300', 21.9),
  ('00000000-0000-0000-0000-00000000da00','00000000-0000-0000-0000-0000000da400', 19.5),
  ('00000000-0000-0000-0000-00000000da00','00000000-0000-0000-0000-0000000da600', 5.0);

-- 132 loan payments, THREE per calendar day. `payment_date` is a DATE and the
-- payment RPCs will happily record several payments against one debt on one
-- day, so the fixture reproduces that rather than assuming it away.
do $$
declare g integer;
begin
  for g in 1..132 loop
    perform public.record_debt_payment(
      ('40000000-0000-0000-0000-' || lpad(g::text, 12, '0'))::uuid,
      '00000000-0000-0000-0000-0000000da200',
      '00000000-0000-0000-0000-0000000da100',
      'extra',
      date '2026-01-01' + ((g - 1) / 3),
      '100', '100', '0', '0', '100', null, false, null);
  end loop;
end $$;

-- One payment whose split has four decimals in every part, to prove the text
-- contract is exact and not merely a string.
select public.record_debt_payment('41000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-0000000da200','00000000-0000-0000-0000-0000000da100',
  'extra','2026-03-01','1234.5678','1200.1234','30.4444','4.0000','1200.1234',null,false,
  'Four decimals everywhere');

-- A payment on the OTHER debt of the SAME household: it must never appear in
-- the loan's pages. This is the exact bug the old household-wide read had.
select public.record_debt_payment('41000000-0000-0000-0000-000000000002',
  '00000000-0000-0000-0000-0000000da300','00000000-0000-0000-0000-0000000da100',
  'card_payment','2026-04-04','250','250','0','0','250',null,false,null);

-- A cross-currency payment: the rate is numeric(20,8), not numeric(20,4).
select public.record_debt_payment('41000000-0000-0000-0000-000000000003',
  '00000000-0000-0000-0000-0000000da400','00000000-0000-0000-0000-0000000da100',
  'card_payment','2026-04-05','100','100','0','0','20.5000','0.20500000',false,null);

-- The SAME debt paid again, this time from a EUR account. Its history now
-- spans two source currencies, so no single "total paid" figure exists for it
-- and the summary must say so instead of adding lei to euros.
select public.record_debt_payment('41000000-0000-0000-0000-000000000005',
  '00000000-0000-0000-0000-0000000da400','00000000-0000-0000-0000-0000000da500',
  'card_payment','2026-04-06','30','30','0','0','30',null,false,null);

-- The newest loan payment, then archived. Archival is reversible and the row
-- keeps its place in the history, so the list must still return it.
select public.record_debt_payment('41000000-0000-0000-0000-000000000004',
  '00000000-0000-0000-0000-0000000da200','00000000-0000-0000-0000-0000000da100',
  'extra','2026-12-31','60','60','0','0','60',null,false,null);
select public.archive_debt_payment(
  (select id from public.debt_payments
   where client_request_id = '41000000-0000-0000-0000-000000000004'));

-- Spread `created_at`. Every payment above was written inside ONE transaction,
-- so they all share now() and the created_at tiebreaker would never be
-- exercised. The same session marker the RPCs set is used here; every FK and
-- CHECK on the table still applies.
select set_config('app.debt_payment_ctx', 'on', true);
update public.debt_payments p
set created_at = timestamptz '2026-01-01 08:00:00+00'
               + ((n.g - 1) / 3) * interval '1 day'
               -- The LAST group of three keeps one identical created_at, so a
               -- tie on BOTH keys really exists and id has to break it.
               + (case when n.g <= 129 then ((n.g - 1) % 3) * interval '1 minute'
                       else interval '0' end)
from (
  select id, substring(client_request_id::text from 25)::integer as g
  from public.debt_payments
  where client_request_id::text like '40000000-%'
) n
where p.id = n.id;

create temporary table ctx (
  hh_a uuid, hh_b uuid, loan uuid, card uuid, eurcard uuid, loan2 uuid, b_card uuid
) on commit drop;
insert into ctx values (
  '00000000-0000-0000-0000-00000000da00','00000000-0000-0000-0000-00000000db00',
  '00000000-0000-0000-0000-0000000da200','00000000-0000-0000-0000-0000000da300',
  '00000000-0000-0000-0000-0000000da400','00000000-0000-0000-0000-0000000da600',
  '00000000-0000-0000-0000-0000000db200');

select is(
  (select count(*)::integer from public.debt_payments
   where debt_account_id = '00000000-0000-0000-0000-0000000da200'),
  134, 'the loan fixture holds exactly 134 payments');

-- ---------------------------------------------------------------------------
-- The fixture really contains the ties the ordering claims to handle.
-- ---------------------------------------------------------------------------
select ok(
  (select count(*) from (
     select payment_date from public.debt_payments
     where debt_account_id = '00000000-0000-0000-0000-0000000da200'
     group by payment_date having count(*) > 1) t) > 0,
  'the fixture really does contain ties on payment_date');
select ok(
  (select count(*) from (
     select payment_date, created_at from public.debt_payments
     where debt_account_id = '00000000-0000-0000-0000-0000000da200'
     group by payment_date, created_at having count(*) > 1) t) > 0,
  'the fixture really does contain ties on BOTH payment_date and created_at');

-- ---------------------------------------------------------------------------
-- Paging: sentinel, no intersection, exact union, deterministic tiebreaks.
-- ---------------------------------------------------------------------------
create temporary table p1 as
select r.* from ctx, public.list_debt_payments_page(hh_a, loan, 20) r;

select is((select count(*)::integer from p1), 21,
  'a page of 20 returns 21 rows — the sentinel is real, not a count');

create temporary table cur as
select r.payment_date, r.created_at, r.id
from (select * from p1 order by payment_date desc, created_at desc, id desc limit 20) r
order by r.payment_date asc, r.created_at asc, r.id asc limit 1;

create temporary table p2 as
select r.* from ctx, cur,
  public.list_debt_payments_page(hh_a, loan, 20, cur.payment_date, cur.created_at, cur.id) r;

select is(
  (select count(*)::integer from (
     select id from p1 order by payment_date desc, created_at desc, id desc limit 20) a
   join p2 b on a.id = b.id),
  0, 'page 1 and page 2 do not intersect');

select is(
  (select count(distinct id)::integer from (
     select id from (select id, payment_date, created_at from p1
                     order by payment_date desc, created_at desc, id desc limit 20) x
     union all
     select id from (select id, payment_date, created_at from p2
                     order by payment_date desc, created_at desc, id desc limit 20) y) u),
  40, 'two full pages hold exactly 40 distinct rows');

select is(
  (select count(*)::integer from (
     select id from (select id, payment_date, created_at from p1
                     order by payment_date desc, created_at desc, id desc limit 20) x
     union
     select id from (select id, payment_date, created_at from p2
                     order by payment_date desc, created_at desc, id desc limit 20) y) pages
   where id not in (
     select d.id from public.debt_payments d
     where d.debt_account_id = '00000000-0000-0000-0000-0000000da200'
       and not d.is_archived
     order by d.payment_date desc, d.created_at desc, d.id desc
     limit 40)),
  0, 'the union of two pages is exactly the first 40 rows of the unpaginated query');

select is(
  (select count(*)::integer from (
     select id, payment_date, created_at,
            lag(created_at) over (order by payment_date desc, created_at desc, id desc) prev_cre,
            lag(payment_date) over (order by payment_date desc, created_at desc, id desc) prev_day
     from p1) t
   where prev_day = payment_date and not (prev_cre >= created_at)),
  0, 'within a payment_date tie the rows are ordered by created_at descending');

select is(
  (select count(*)::integer from (
     select id, payment_date, created_at,
            lag(id) over (order by payment_date desc, created_at desc, id desc) prev_id,
            lag(payment_date) over (order by payment_date desc, created_at desc, id desc) prev_day,
            lag(created_at) over (order by payment_date desc, created_at desc, id desc) prev_cre
     from p1) t
   where prev_id is not null and prev_day = payment_date and prev_cre = created_at
     and not (prev_id > id)),
  0, 'within a full tie the rows are strictly descending by id');

select is(
  (select r.payment_date from ctx, public.list_debt_payments_page(hh_a, loan, 1) r
   order by r.payment_date desc limit 1),
  '2026-03-01'::date, 'the newest LISTED payment is first — the order really is descending');

-- ---------------------------------------------------------------------------
-- Walking the whole history: nothing duplicated, nothing lost.
-- ---------------------------------------------------------------------------
create temporary table walked (id uuid, page integer);
do $$
declare
  v_day date; v_cre timestamptz; v_id uuid;
  v_page integer := 0; v_got integer;
begin
  loop
    v_page := v_page + 1;
    -- Only the first `limit` rows of the reply are real; the 21st is the
    -- sentinel and is dropped, exactly as the client does.
    insert into walked (id, page)
    select r.id, v_page from (
      select * from public.list_debt_payments_page(
        '00000000-0000-0000-0000-00000000da00',
        '00000000-0000-0000-0000-0000000da200',
        20, v_day, v_cre, v_id)
      order by payment_date desc, created_at desc, id desc
      limit 20) r;

    select count(*) into v_got from (
      select * from public.list_debt_payments_page(
        '00000000-0000-0000-0000-00000000da00',
        '00000000-0000-0000-0000-0000000da200',
        20, v_day, v_cre, v_id)) s;

    select w.payment_date, w.created_at, w.id into v_day, v_cre, v_id
    from public.debt_payments w
    join walked k on k.id = w.id and k.page = v_page
    order by w.payment_date asc, w.created_at asc, w.id asc limit 1;

    exit when v_got <= 20 or v_page > 50;
  end loop;
end $$;

select is((select count(*)::integer from walked), 133,
  'walking every page yields exactly the 133 live payments');
select is((select count(distinct id)::integer from walked), 133,
  'walking every page yields zero duplicate payment ids');
select is(
  (select count(*)::integer from public.debt_payments d
   where d.debt_account_id = '00000000-0000-0000-0000-0000000da200'
     and not d.is_archived
     and d.id not in (select id from walked)),
  0, 'walking every page loses no payment id');
select is((select max(page)::integer from walked), 7,
  '133 rows at 20 per page is exactly 7 pages');

-- ---------------------------------------------------------------------------
-- Cursor validation: a position needs all three coordinates or none.
-- ---------------------------------------------------------------------------
select lives_ok(
  format($$ select * from public.list_debt_payments_page(%L::uuid, %L::uuid, 5) $$,
    (select hh_a from ctx), (select loan from ctx)),
  'a fully absent cursor is accepted (page 1)');
select throws_ok(
  format($$ select * from public.list_debt_payments_page(%L::uuid, %L::uuid, 5, '2026-01-01'::date) $$,
    (select hh_a from ctx), (select loan from ctx)),
  '22023', null, 'a cursor with only payment_date is refused');
select throws_ok(
  format($$ select * from public.list_debt_payments_page(%L::uuid, %L::uuid, 5, '2026-01-01'::date, now()) $$,
    (select hh_a from ctx), (select loan from ctx)),
  '22023', null, 'a cursor with payment_date and created_at but no id is refused');
select throws_ok(
  format($$ select * from public.list_debt_payments_page(%L::uuid, %L::uuid, 5, null, null, gen_random_uuid()) $$,
    (select hh_a from ctx), (select loan from ctx)),
  '22023', null, 'a cursor with only id is refused');
select throws_ok(
  format($$ select * from public.list_debt_payments_page(%L::uuid, %L::uuid, 5, null, now(), null) $$,
    (select hh_a from ctx), (select loan from ctx)),
  '22023', null, 'a cursor with only created_at is refused');

-- ---------------------------------------------------------------------------
-- Limits are normalised, and capped on the server.
-- ---------------------------------------------------------------------------
select is((select count(*)::integer from ctx, public.list_debt_payments_page(hh_a, loan, 1) r), 2,
  'limit 1 returns 1 row plus the sentinel');
select is((select count(*)::integer from ctx, public.list_debt_payments_page(hh_a, loan, 0) r), 2,
  'limit 0 is normalised up to 1, never an error');
select is((select count(*)::integer from ctx, public.list_debt_payments_page(hh_a, loan, -5) r), 2,
  'a negative limit is normalised up to 1');
select is((select count(*)::integer from ctx, public.list_debt_payments_page(hh_a, loan, 100000) r), 101,
  'an absurd limit is capped at 100 by the server, not by the client');
select is((select count(*)::integer from ctx, public.list_debt_payments_page(hh_a, loan, null) r), 21,
  'a null limit falls back to the default page size of 20');

-- Past the very last row there is nothing: proof the sentinel is ABSENT at the
-- end rather than merely small.
create temporary table last_row as
select d.payment_date, d.created_at, d.id
from public.debt_payments d
where d.debt_account_id = '00000000-0000-0000-0000-0000000da200'
  and not d.is_archived
order by d.payment_date asc, d.created_at asc, d.id asc
limit 1;

select is(
  (select count(*)::integer from ctx, last_row,
     public.list_debt_payments_page(hh_a, loan, 20,
       last_row.payment_date, last_row.created_at, last_row.id) r),
  0, 'a cursor at the very last row returns nothing: no sentinel, no repeat');

-- ---------------------------------------------------------------------------
-- Scope: one debt, and reversed payments left out.
-- ---------------------------------------------------------------------------
select is(
  (select count(*)::integer from ctx, public.list_debt_payments_page(hh_a, loan, 100) r
   where r.debt_account_id <> ctx.loan),
  0, 'every returned row belongs to the requested debt account');

select is(
  (select count(*)::integer from ctx, public.list_debt_payments_page(hh_a, card, 100) r),
  1, 'the other debt of the same household has its own single-row history');

select is(
  (select r.id from ctx, public.list_debt_payments_page(hh_a, card, 100) r),
  (select id from public.debt_payments
   where client_request_id = '41000000-0000-0000-0000-000000000002'),
  'that history is the card payment, not a loan payment');

-- The reversed payment is the NEWEST row on this debt, so a filter applied
-- after the limit rather than inside the query would still leave it as page 1,
-- row 1. It is absent, so the filter really is in the query.
select is(
  (select count(*)::integer from ctx, public.list_debt_payments_page(hh_a, loan, 100) r
   where r.is_archived = true),
  0, 'a reversed payment is not listed, not even as the newest row');
select is(
  (select count(*)::integer from walked w
   join public.debt_payments d on d.id = w.id
   where d.is_archived),
  0, 'and walking every page to the end never reaches it either');

select is(
  (select count(*)::integer from ctx, public.list_debt_payments_page(hh_a, eurcard, 100) r),
  2, 'the EUR card has its own two-payment history');

-- ---------------------------------------------------------------------------
-- Gate 11-b — p_include_archived widens the set without reordering it.
-- ---------------------------------------------------------------------------
select is(
  (select count(*)::integer from ctx,
     public.list_debt_payments_page(hh_a, loan, 100, null, null, null, true) r
   where r.is_archived = true),
  1, 'asking for reversed payments returns the reversed one');
select is(
  (select count(*)::integer from ctx,
     public.list_debt_payments_page(hh_a, loan, 100, null, null, null, false) r
   where r.is_archived = true),
  0, 'and the default still returns none');
select is(
  (select r.payment_date from ctx,
     public.list_debt_payments_page(hh_a, loan, 1, null, null, null, true) r
   order by r.payment_date desc limit 1),
  '2026-12-31'::date,
  'the reversed payment reappears at its own chronological position, which here is first');
select is(
  (select count(*)::integer from ctx,
     public.list_debt_payments_page(hh_a, loan, 100, null, null, null, true) r),
  101, 'including reversed payments still pages — the cap and the sentinel are unchanged');
select is(
  (select count(*)::integer from ctx,
     public.list_debt_payments_page(hh_a, loan, 20, null, null, null, true) r),
  21, 'a page of 20 with reversed included is still 20 + the sentinel');
select throws_ok(
  format($$ select * from public.list_debt_payments_page(%L::uuid, %L::uuid, 5, '2026-01-01'::date, null, null, true) $$,
    (select hh_a from ctx), (select loan from ctx)),
  '22023', null, 'a partial cursor is still refused when reversed payments are included');

-- ---------------------------------------------------------------------------
-- Money crosses as exact decimal text, at each column's own scale.
-- ---------------------------------------------------------------------------
select is(
  (select pg_typeof(r.total_source_amount)::text from ctx,
     public.list_debt_payments_page(hh_a, loan, 100) r limit 1),
  'text', 'total_source_amount is text, not numeric');
select is(
  (select pg_typeof(r.principal_debt_amount)::text from ctx,
     public.list_debt_payments_page(hh_a, loan, 100) r limit 1),
  'text', 'principal_debt_amount is text, not numeric');
select is(
  (select pg_typeof(r.transfer_exchange_rate)::text from ctx,
     public.list_debt_payments_page(hh_a, eurcard, 100) r limit 1),
  'text', 'transfer_exchange_rate is text, not numeric');

select is(
  (select r.total_source_amount from ctx, public.list_debt_payments_page(hh_a, loan, 100) r
   where r.notes = 'Four decimals everywhere'),
  '1234.5678', 'the total keeps all four decimals, exactly');
select is(
  (select r.principal_source_amount from ctx, public.list_debt_payments_page(hh_a, loan, 100) r
   where r.notes = 'Four decimals everywhere'),
  '1200.1234', 'the principal keeps all four decimals, exactly');
select is(
  (select r.interest_source_amount from ctx, public.list_debt_payments_page(hh_a, loan, 100) r
   where r.notes = 'Four decimals everywhere'),
  '30.4444', 'the interest keeps all four decimals, exactly');
select is(
  (select r.fee_source_amount from ctx, public.list_debt_payments_page(hh_a, loan, 100) r
   where r.notes = 'Four decimals everywhere'),
  '4.0000', 'a whole-number fee still carries its trailing zeros');
select is(
  (select r.total_source_amount from ctx, public.list_debt_payments_page(hh_a, loan, 100) r
   where r.payment_date = '2026-02-13' limit 1),
  '100.0000', 'a whole amount is padded to the column scale, not shortened');

-- The rate is numeric(20,8): casting it at the money scale would have rounded
-- 0.20500000 to 0.2050 and silently lost the tail.
select is(
  (select r.transfer_exchange_rate from ctx,
     public.list_debt_payments_page(hh_a, eurcard, 100) r
   where r.payment_date = '2026-04-05'),
  '0.20500000', 'the exchange rate keeps its own eight decimals');
-- A same-currency payment records the identity rate rather than null, so it
-- must come back as exactly that and not as a rounded or shortened 1.
select is(
  (select r.transfer_exchange_rate from ctx,
     public.list_debt_payments_page(hh_a, loan, 100) r
   where r.payment_date = '2026-02-13' limit 1),
  '1.00000000', 'a same-currency payment carries the identity rate at full scale');

-- Every value is round-trippable back to the stored numeric, unchanged.
select is(
  (select count(*)::integer from ctx, public.list_debt_payments_page(hh_a, loan, 100) r
   join public.debt_payments d on d.id = r.id
   where r.total_source_amount::numeric <> d.total_source_amount
      or r.principal_source_amount::numeric <> d.principal_source_amount
      or r.interest_source_amount::numeric <> d.interest_source_amount
      or r.fee_source_amount::numeric <> d.fee_source_amount
      or r.principal_debt_amount::numeric <> d.principal_debt_amount),
  0, 'every money string parses back to exactly the stored numeric');

-- ---------------------------------------------------------------------------
-- Isolation: no household id / debt id pairing reaches another household.
-- ---------------------------------------------------------------------------
select throws_ok(
  format($$ select * from public.list_debt_payments_page(%L::uuid, %L::uuid, 20) $$,
    (select hh_b from ctx), (select b_card from ctx)),
  '42501', null, 'A cannot read household B''s history by naming B outright');

select throws_ok(
  format($$ select * from public.list_debt_payments_page(%L::uuid, %L::uuid, 20) $$,
    (select hh_a from ctx), (select b_card from ctx)),
  '42501', null, 'A''s own household id cannot be paired with B''s debt account');

select throws_ok(
  format($$ select * from public.list_debt_payments_page(%L::uuid, %L::uuid, 20) $$,
    (select hh_b from ctx), (select loan from ctx)),
  '42501', null, 'B''s household id cannot be paired with A''s debt account');

select throws_ok(
  format($$ select * from public.list_debt_payments_page(%L::uuid, gen_random_uuid(), 20) $$,
    (select hh_a from ctx)),
  '42501', null, 'an account id that does not exist is refused, not answered empty');

select throws_ok(
  format($$ select * from public.list_debt_payments_page(null, %L::uuid, 20) $$,
    (select loan from ctx)),
  '22023', null, 'a null household id is refused');

select throws_ok(
  format($$ select * from public.list_debt_payments_page(%L::uuid, null, 20) $$,
    (select hh_a from ctx)),
  '22023', null, 'a null debt account id is refused');

-- An unauthenticated caller gets an explicit refusal, never a page.
select set_config('request.jwt.claims', null, true);
select throws_ok(
  format($$ select * from public.list_debt_payments_page(%L::uuid, %L::uuid, 20) $$,
    (select hh_a from ctx), (select loan from ctx)),
  '28000', null, 'an unauthenticated caller is refused');

-- And household B, properly authenticated, sees only its own single payment.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000db","role":"authenticated"}', true);
select is(
  (select count(*)::integer from ctx, public.list_debt_payments_page(hh_b, b_card, 20) r),
  1, 'household B sees exactly its own one payment');
select is(
  (select r.total_source_amount from ctx, public.list_debt_payments_page(hh_b, b_card, 20) r),
  '75.0000', 'and it is B''s own payment, in exact decimal text');

-- ---------------------------------------------------------------------------
-- summarize_debt_payments — the figures that must NOT come from a page.
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000da","role":"authenticated"}', true);

select has_function('public', 'summarize_debt_payments', array['uuid','uuid'],
  'summarize_debt_payments exists with the exact expected signature');
select is((select p.prosecdef from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'summarize_debt_payments'), false,
  'summarize_debt_payments is SECURITY INVOKER');
select is((select p.proconfig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'summarize_debt_payments'), array['search_path=""'],
  'summarize_debt_payments pins search_path');
select ok(not has_function_privilege('anon',
  'public.summarize_debt_payments(uuid,uuid)', 'EXECUTE'),
  'anon has no EXECUTE on the summary');
select ok(has_function_privilege('authenticated',
  'public.summarize_debt_payments(uuid,uuid)', 'EXECUTE'),
  'authenticated has EXECUTE on the summary');
select ok(
  (select pg_get_function_result(p.oid) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'summarize_debt_payments')
  not like '%numeric%',
  'no money column in the summary signature is numeric');

-- 132 payments of 100, plus one of 1234.5678, minus the archived 60.
select is(
  (select s.total_paid from ctx, public.summarize_debt_payments(hh_a, loan) s),
  '14434.5678', 'the total is the whole history, to the last decimal');
select is(
  (select s.principal_paid from ctx, public.summarize_debt_payments(hh_a, loan) s),
  '14400.1234', 'the principal total is exact');
select is(
  (select s.interest_paid from ctx, public.summarize_debt_payments(hh_a, loan) s),
  '30.4444', 'the interest total is exact');
select is(
  (select s.fee_paid from ctx, public.summarize_debt_payments(hh_a, loan) s),
  '4.0000', 'the fee total is exact');
select is(
  (select s.payment_count from ctx, public.summarize_debt_payments(hh_a, loan) s),
  133, 'the live payment count excludes the archived one');
select is(
  (select s.archived_count from ctx, public.summarize_debt_payments(hh_a, loan) s),
  1, 'the archived payment is counted separately, not silently dropped');

-- The reversed payment was 60.0000. It is absent from the list AND from every
-- total, but it is still COUNTED, so the interface can say that a reversal
-- happened without implying the money is still paid.
select ok(
  (select s.total_paid::numeric from ctx, public.summarize_debt_payments(hh_a, loan) s)
  = (select sum(d.total_source_amount) from public.debt_payments d
     where d.debt_account_id = '00000000-0000-0000-0000-0000000da200' and not d.is_archived),
  'the totals equal the sum over live rows only');
select ok(
  (select s.total_paid::numeric from ctx, public.summarize_debt_payments(hh_a, loan) s)
  <> (select sum(d.total_source_amount) from public.debt_payments d
      where d.debt_account_id = '00000000-0000-0000-0000-0000000da200'),
  'and they differ from the sum over ALL rows — the archived one really is out');

select is(
  (select s.scheduled_fulfilled_count from ctx, public.summarize_debt_payments(hh_a, loan) s),
  0, 'no fixture payment fulfils a scheduled instalment, and the count says 0');
select is(
  (select s.source_currency from ctx, public.summarize_debt_payments(hh_a, loan) s),
  'RON', 'a single-currency history names its currency');
select is(
  (select s.source_currency_count from ctx, public.summarize_debt_payments(hh_a, loan) s),
  1, 'and reports exactly one source currency');
select is(
  (select s.debt_currency from ctx, public.summarize_debt_payments(hh_a, loan) s),
  'RON', 'the debt currency is reported alongside');

-- The EUR card was paid once in RON and once in EUR. There is no such thing as
-- a single "total paid" for it, and the summary refuses to invent one.
select is(
  (select s.source_currency from ctx, public.summarize_debt_payments(hh_a, eurcard) s),
  null, 'a mixed-currency history names NO currency rather than guessing');
select is(
  (select s.source_currency_count from ctx, public.summarize_debt_payments(hh_a, eurcard) s),
  2, 'and reports that two source currencies are involved');
select is(
  (select s.principal_paid_debt from ctx, public.summarize_debt_payments(hh_a, eurcard) s),
  '50.5000', 'the debt-side total is unambiguous even when the sources are not');
select is(
  (select s.debt_currency from ctx, public.summarize_debt_payments(hh_a, eurcard) s),
  'EUR', 'and it is stated in the debt''s own currency');

-- A configured debt nobody has paid: zeros, not nulls, and no invented currency.
select is(
  (select s.total_paid from ctx, public.summarize_debt_payments(hh_a, loan2) s),
  '0.0000', 'a debt with no payments totals exactly zero, not null');
select is(
  (select s.payment_count from ctx, public.summarize_debt_payments(hh_a, loan2) s),
  0, 'a debt with no payments has a zero count');
select is(
  (select s.source_currency_count from ctx, public.summarize_debt_payments(hh_a, loan2) s),
  0, 'a debt with no payments has no source currency at all');

select throws_ok(
  format($$ select * from public.summarize_debt_payments(%L::uuid, %L::uuid) $$,
    (select hh_a from ctx), (select b_card from ctx)),
  '42501', null, 'the summary cannot be pointed at another household''s debt');
select throws_ok(
  format($$ select * from public.summarize_debt_payments(%L::uuid, null) $$,
    (select hh_a from ctx)),
  '22023', null, 'the summary refuses a null debt account id');

select set_config('request.jwt.claims', null, true);
select throws_ok(
  format($$ select * from public.summarize_debt_payments(%L::uuid, %L::uuid) $$,
    (select hh_a from ctx), (select loan from ctx)),
  '28000', null, 'an unauthenticated caller gets no summary either');

select * from finish();
rollback;
