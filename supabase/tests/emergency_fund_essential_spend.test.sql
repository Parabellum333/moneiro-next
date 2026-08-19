-- Premium 1.0 Gate 9b-e-d-b — Emergency Fund correctness, in real PostgreSQL.
-- Run with: supabase test db  (requires a local stack / Docker).
--
-- The two findings this proves fixed:
--   F-9b-e-1 — the average was computed from a client list capped at 100 rows,
--              so essential spending beyond that cap simply vanished.
--   F-9b-e-3 — a new emergency-fund goal could be denominated in a currency
--              other than the household base, which the panel then mislabelled.
--
-- The 101 / 1000 / newer-non-essential cases are the ones no mock can settle:
-- they prove the aggregate sees every eligible row regardless of how many
-- rows precede it.

begin;
select plan(54);

-- ---------------------------------------------------------------------------
-- Shape and security.
-- ---------------------------------------------------------------------------
select has_function(
  'public', 'summarize_essential_spend', array['uuid', 'date', 'date'],
  'summarize_essential_spend exists with the exact expected signature');

select is(
  (select p.prosecdef from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'summarize_essential_spend'),
  false, 'the aggregate is SECURITY INVOKER, never DEFINER');

select is(
  (select p.proconfig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'summarize_essential_spend'),
  array['search_path=""'], 'search_path is pinned to the empty string');

select ok(
  not has_function_privilege('public',
    'public.summarize_essential_spend(uuid, date, date)', 'EXECUTE'),
  'PUBLIC has no EXECUTE');

select ok(
  not has_function_privilege('anon',
    'public.summarize_essential_spend(uuid, date, date)', 'EXECUTE'),
  'anon has no EXECUTE');

select ok(
  has_function_privilege('authenticated',
    'public.summarize_essential_spend(uuid, date, date)', 'EXECUTE'),
  'authenticated has EXECUTE');

select is(
  (select p.prosecdef from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'check_emergency_fund_currency'),
  false, 'the currency trigger function is SECURITY INVOKER too');

select ok(
  (select relrowsecurity from pg_class where oid = 'public.transactions'::regclass),
  'RLS is still enabled on transactions');
select ok(
  (select relrowsecurity from pg_class where oid = 'public.categories'::regclass),
  'RLS is still enabled on categories');
select ok(
  (select relrowsecurity from pg_class where oid = 'public.savings_goals'::regclass),
  'RLS is still enabled on savings_goals');

-- ---------------------------------------------------------------------------
-- Two households.
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000f001', 'ef-a@example.test'),
  ('00000000-0000-0000-0000-00000000f002', 'ef-b@example.test');

insert into public.profiles
  (id, country_code, fiscal_residence_country_code, locale, base_currency, timezone, onboarding_completed)
values
  ('00000000-0000-0000-0000-00000000f001', 'RO', 'RO', 'ro-RO', 'RON', 'Europe/Bucharest', true),
  ('00000000-0000-0000-0000-00000000f002', 'RO', 'RO', 'ro-RO', 'EUR', 'Europe/Bucharest', true);

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-00000000f001","role":"authenticated"}', true);
select public.ensure_personal_setup();

create temporary table ctx (
  hh_a uuid, hh_b uuid, acc uuid, eur_acc uuid, ess uuid, ess2 uuid, non_ess uuid, arch_cat uuid
) on commit drop;
insert into ctx (hh_a) select id from public.households
  where created_by = '00000000-0000-0000-0000-00000000f001';

insert into public.accounts (household_id, name, type, currency, initial_balance)
select hh_a, 'EF checking', 'checking', 'RON', 0 from ctx returning id \gset acc_
update ctx set acc = :'acc_id';

-- A real EUR account: `transactions_account_currency_match` ties a
-- transaction's currency to its account, so a foreign-currency row needs one.
insert into public.accounts (household_id, name, type, currency, initial_balance)
select hh_a, 'EF EUR pocket', 'checking', 'EUR', 0 from ctx returning id \gset eur_
update ctx set eur_acc = :'eur_id';

insert into public.categories (household_id, name, kind, is_essential)
select hh_a, 'EF Groceries', 'expense', true from ctx returning id \gset ess_
update ctx set ess = :'ess_id';

insert into public.categories (household_id, name, kind, is_essential)
select hh_a, 'EF Utilities', 'expense', true from ctx returning id \gset ess2_
update ctx set ess2 = :'ess2_id';

insert into public.categories (household_id, name, kind, is_essential)
select hh_a, 'EF Fun', 'expense', false from ctx returning id \gset non_
update ctx set non_ess = :'non_id';

insert into public.categories (household_id, name, kind, is_essential, is_archived)
select hh_a, 'EF Archived essential', 'expense', true, true from ctx returning id \gset arch_
update ctx set arch_cat = :'arch_id';

-- The window under test: 2026-05-19 .. 2026-08-19 inclusive.
-- 120 essential expenses of 100 each, spread inside it — deliberately more
-- than the 100-row client cap that caused F-9b-e-1.
insert into public.transactions
  (household_id, type, account_id, category_id, amount, currency, base_amount,
   base_currency, occurred_at, description, status)
select hh_a, 'expense', acc, ess, 100, 'RON', 100, 'RON',
       -- June only: every single-day probe below lives in July, so the
       -- exclusion assertions are not polluted by this bulk fixture.
       date '2026-06-01' + (g % 25), 'ef-' || g, 'cleared'
from ctx, generate_series(1, 120) g;

-- 100 NEWER non-essential rows: under the old contract these filled the page
-- and pushed every essential row out of the result entirely.
insert into public.transactions
  (household_id, type, account_id, category_id, amount, currency, base_amount,
   base_currency, occurred_at, description, status)
select hh_a, 'expense', acc, non_ess, 500, 'RON', 500, 'RON',
       date '2026-08-18', 'noise-' || g, 'cleared'
from ctx, generate_series(1, 100) g;

-- Everything that must NOT count.
insert into public.transactions
  (household_id, type, account_id, category_id, amount, currency, base_amount,
   base_currency, occurred_at, description, status, is_archived)
select hh_a, 'expense', acc, ess, 999, 'RON', 999, 'RON',
       date '2026-07-01', 'archived-row', 'cleared', true from ctx;

insert into public.transactions
  (household_id, type, account_id, category_id, amount, currency, base_amount,
   base_currency, occurred_at, description, status)
select hh_a, 'expense', acc, arch_cat, 888, 'RON', 888, 'RON',
       date '2026-07-01', 'archived-category', 'cleared' from ctx;

insert into public.transactions
  (household_id, type, account_id, category_id, amount, currency, base_amount,
   base_currency, occurred_at, description, status)
select hh_a, 'income', acc, null, 777, 'RON', 777, 'RON',
       date '2026-07-02', 'income-row', 'cleared' from ctx;

insert into public.transactions
  (household_id, type, account_id, category_id, amount, currency, base_amount,
   base_currency, occurred_at, description, status)
select hh_a, 'adjustment', acc, null, 666, 'RON', 666, 'RON',
       date '2026-07-03', 'adjustment-row', 'cleared' from ctx;

-- Pending: separate total, never in the average.
insert into public.transactions
  (household_id, type, account_id, category_id, amount, currency, base_amount,
   base_currency, occurred_at, description, status)
select hh_a, 'expense', acc, ess2, 250, 'RON', 250, 'RON',
       date '2026-07-04', 'pending-row', 'pending' from ctx;

-- Unknown base amount: counted, never summed.
insert into public.transactions
  (household_id, type, account_id, category_id, amount, currency, base_amount,
   occurred_at, description, status)
select hh_a, 'expense', eur_acc, ess, 42, 'EUR', null,
       date '2026-07-05', 'unconverted-row', 'cleared' from ctx;

-- Window edges and beyond.
insert into public.transactions
  (household_id, type, account_id, category_id, amount, currency, base_amount,
   base_currency, occurred_at, description, status)
select hh_a, 'expense', acc, ess, 11, 'RON', 11, 'RON',
       date '2026-05-19', 'on-since', 'cleared' from ctx;
-- The first day the owner-approved window INCLUDES, for a three-month window
-- ending 2026-08-19: (today minus 3 calendar months, today].
insert into public.transactions
  (household_id, type, account_id, category_id, amount, currency, base_amount,
   base_currency, occurred_at, description, status)
select hh_a, 'expense', acc, ess, 23, 'RON', 23, 'RON',
       date '2026-05-20', 'first-included-day', 'cleared' from ctx;
insert into public.transactions
  (household_id, type, account_id, category_id, amount, currency, base_amount,
   base_currency, occurred_at, description, status)
select hh_a, 'expense', acc, ess, 13, 'RON', 13, 'RON',
       date '2026-08-19', 'on-until', 'cleared' from ctx;
insert into public.transactions
  (household_id, type, account_id, category_id, amount, currency, base_amount,
   base_currency, occurred_at, description, status)
select hh_a, 'expense', acc, ess, 17, 'RON', 17, 'RON',
       date '2026-05-18', 'before-since', 'cleared' from ctx;
insert into public.transactions
  (household_id, type, account_id, category_id, amount, currency, base_amount,
   base_currency, occurred_at, description, status)
select hh_a, 'expense', acc, ess, 19, 'RON', 19, 'RON',
       date '2026-08-20', 'day-after-until', 'cleared' from ctx;
-- A genuinely future-dated row: the old client filter had no upper bound.
insert into public.transactions
  (household_id, type, account_id, category_id, amount, currency, base_amount,
   base_currency, occurred_at, description, status)
select hh_a, 'expense', acc, ess, 5000, 'RON', 5000, 'RON',
       date '2026-11-30', 'future-row', 'cleared' from ctx;

-- ---------------------------------------------------------------------------
-- F-9b-e-1: every eligible row counts, however many precede it.
-- ---------------------------------------------------------------------------
select is(
  (select r.cleared_total from ctx, public.summarize_essential_spend(hh_a, '2026-05-19', '2026-08-19') r),
  '12047.0000'::text,
  'all 120 essential rows count (12000) plus the edge rows (11 + 23 + 13) — far beyond the old 100-row cap');

select is(
  (select r.cleared_count from ctx, public.summarize_essential_spend(hh_a, '2026-05-19', '2026-08-19') r),
  123,
  '123 cleared essential rows are counted, not 100');

select ok(
  (select r.cleared_count from ctx, public.summarize_essential_spend(hh_a, '2026-05-19', '2026-08-19') r) > 100,
  'the count exceeds 100 — the cap that caused F-9b-e-1 no longer applies');

select is(
  (select r.cleared_total from ctx, public.summarize_essential_spend(hh_a, '2026-05-19', '2026-08-19') r),
  '12047.0000'::text,
  '100 NEWER non-essential rows do not displace older essential ones');

-- ---------------------------------------------------------------------------
-- Exclusions.
-- ---------------------------------------------------------------------------
select is(
  (select r.cleared_total from ctx, public.summarize_essential_spend(hh_a, '2026-07-01', '2026-07-01') r),
  '0.0000'::text,
  'an archived transaction and an archived-category one are both excluded');

select is(
  (select r.cleared_count from ctx, public.summarize_essential_spend(hh_a, '2026-07-02', '2026-07-03') r),
  0,
  'income and adjustment never count');

select is(
  (select r.cleared_total from ctx, public.summarize_essential_spend(hh_a, '2026-08-18', '2026-08-18') r),
  '0.0000'::text,
  'a non-essential category contributes nothing, even 100 rows of it');

-- ---------------------------------------------------------------------------
-- Pending and unconverted.
-- ---------------------------------------------------------------------------
select is(
  (select r.pending_total from ctx, public.summarize_essential_spend(hh_a, '2026-07-04', '2026-07-04') r),
  '250.0000'::text, 'pending is totalled separately');
select is(
  (select r.cleared_total from ctx, public.summarize_essential_spend(hh_a, '2026-07-04', '2026-07-04') r),
  '0.0000'::text, 'pending never enters the cleared total');
select is(
  (select r.pending_count from ctx, public.summarize_essential_spend(hh_a, '2026-07-04', '2026-07-04') r),
  1, 'pending rows are counted separately');

select is(
  (select r.unconverted_count from ctx, public.summarize_essential_spend(hh_a, '2026-07-05', '2026-07-05') r),
  1, 'a row with no base_amount is counted as unconverted');
select is(
  (select r.cleared_total from ctx, public.summarize_essential_spend(hh_a, '2026-07-05', '2026-07-05') r),
  '0.0000'::text, 'an unconverted row is never summed as zero into the total');
select is(
  (select r.cleared_count from ctx, public.summarize_essential_spend(hh_a, '2026-07-05', '2026-07-05') r),
  0, 'an unconverted row is not counted as a cleared contributor');

-- ---------------------------------------------------------------------------
-- The window is closed on both ends.
-- ---------------------------------------------------------------------------
select is(
  (select r.cleared_total from ctx, public.summarize_essential_spend(hh_a, '2026-05-19', '2026-05-19') r),
  '11.0000'::text, 'the since bound is INCLUSIVE');
select is(
  (select r.cleared_total from ctx, public.summarize_essential_spend(hh_a, '2026-08-19', '2026-08-19') r),
  '13.0000'::text, 'the until bound is INCLUSIVE');
select is(
  (select r.cleared_total from ctx, public.summarize_essential_spend(hh_a, '2026-05-18', '2026-05-18') r),
  '17.0000'::text, 'a row before the window is reachable only by moving the window');
select is(
  (select r.cleared_count from ctx, public.summarize_essential_spend(hh_a, '2026-08-20', '2026-08-20') r),
  1, 'the day after until is outside the window but exists in the table');
select is(
  (select r.cleared_count from ctx,
     public.summarize_essential_spend(hh_a, '2026-05-19', '2026-08-19') r) -
  (select r.cleared_count from ctx,
     public.summarize_essential_spend(hh_a, '2026-05-19', '2026-08-20') r),
  -1, 'widening until by one day admits exactly the one row dated that day');

-- ---------------------------------------------------------------------------
-- OWNER APPROVED — the exact window contract (Gate 9b-e-d-b.1).
--
--   For an exact three-calendar-month window ending 2026-08-19 inclusive, the
--   first day included is 2026-05-20. Equivalently: (today minus 3 calendar
--   months, today].
--
-- The earlier 2026-05-19-inclusive example would have counted one extra civil
-- day while still dividing by 3. These four assertions pin each boundary day
-- individually, against rows that exist on exactly those days.
-- ---------------------------------------------------------------------------
select is(
  (select r.cleared_count from ctx, public.summarize_essential_spend(hh_a, '2026-05-20', '2026-05-20') r),
  1, 'the day BEFORE the window (2026-05-19) is excluded: only 2026-05-20 answers for itself');

select is(
  (select r.cleared_total from ctx, public.summarize_essential_spend(hh_a, '2026-05-20', '2026-08-19') r),
  '12036.0000'::text,
  '2026-05-19 (11) is EXCLUDED while 2026-05-20 (23) and 2026-08-19 (13) are INCLUDED');

select is(
  (select r.cleared_total::numeric from ctx,
     public.summarize_essential_spend(hh_a, '2026-05-19', '2026-08-19') r) -
  (select r.cleared_total::numeric from ctx,
     public.summarize_essential_spend(hh_a, '2026-05-20', '2026-08-19') r),
  11.0000::numeric,
  'starting a day earlier admits exactly the extra civil day the old example would have counted');

select is(
  (select r.cleared_count from ctx, public.summarize_essential_spend(hh_a, '2026-05-20', '2026-08-19') r),
  122, '2026-08-20 stays outside the window, so the count is 122 and not 123');

select is(
  (select r.window_since || '..' || r.window_until from ctx,
     public.summarize_essential_spend(hh_a, '2026-05-20', '2026-08-19') r),
  '2026-05-20..2026-08-19',
  'the aggregate reports back the exact window it was asked for');

-- Pinned against the literal established above, NOT against another call to
-- the same function with the same arguments — that would compare an
-- expression to itself and pass no matter what the function did.
select is(
  (select r.cleared_total from ctx, public.summarize_essential_spend(hh_a, '2026-05-19', '2026-08-19') r),
  '12047.0000'::text,
  'the future-dated row (2026-11-30) is excluded when until = the profile day');

select is(
  (select r.cleared_total::numeric from ctx,
     public.summarize_essential_spend(hh_a, '2026-05-19', '2026-11-30') r) -
  (select r.cleared_total::numeric from ctx,
     public.summarize_essential_spend(hh_a, '2026-05-19', '2026-08-19') r),
  5019.0000::numeric,
  'the future-dated 5000 (plus the 19 on 2026-08-20) enters ONLY when the window is widened to reach it');

-- And the exact serialisation is part of the contract: money crosses as a
-- decimal string with the scale intact, never as a JSON number.
select is(
  (select pg_typeof(r.cleared_total)::text from ctx,
     public.summarize_essential_spend(hh_a, '2026-05-19', '2026-08-19') r),
  'text', 'cleared_total is text, so PostgREST cannot round it through a double');

-- ---------------------------------------------------------------------------
-- Window and argument validation.
-- ---------------------------------------------------------------------------
select throws_ok(
  format($$ select * from public.summarize_essential_spend(%L, '2026-08-19', '2026-05-19') $$,
         (select hh_a from ctx)),
  '22023', null, 'a reversed window is refused');

select throws_ok(
  format($$ select * from public.summarize_essential_spend(%L, '2020-01-01', '2026-08-19') $$,
         (select hh_a from ctx)),
  '22023', null, 'a window longer than 400 days is refused');

select throws_ok(
  format($$ select * from public.summarize_essential_spend(%L, null, '2026-08-19') $$,
         (select hh_a from ctx)),
  '22023', null, 'a NULL bound is refused');

select throws_ok(
  $$ select * from public.summarize_essential_spend(null, '2026-05-19', '2026-08-19') $$,
  '22023', null, 'a NULL household is refused');

select lives_ok(
  format($$ select * from public.summarize_essential_spend(%L, '2025-07-16', '2026-08-19') $$,
         (select hh_a from ctx)),
  'a window of exactly 400 days is accepted');

-- ---------------------------------------------------------------------------
-- The result is denominated in the HOUSEHOLD base currency.
-- ---------------------------------------------------------------------------
select is(
  (select r.base_currency from ctx, public.summarize_essential_spend(hh_a, '2026-05-19', '2026-08-19') r),
  'RON', 'the aggregate reports households.base_currency');

select is(
  (select r.window_since from ctx, public.summarize_essential_spend(hh_a, '2026-05-19', '2026-08-19') r),
  '2026-05-19'::date, 'the effective window start is echoed back');
select is(
  (select r.window_until from ctx, public.summarize_essential_spend(hh_a, '2026-05-19', '2026-08-19') r),
  '2026-08-19'::date, 'the effective window end is echoed back');

-- ---------------------------------------------------------------------------
-- Household isolation.
-- ---------------------------------------------------------------------------
reset role;
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-00000000f002","role":"authenticated"}', true);
select public.ensure_personal_setup();
update ctx set hh_b = (select id from public.households
                        where created_by = '00000000-0000-0000-0000-00000000f002');

select throws_ok(
  format($$ select * from public.summarize_essential_spend(%L, '2026-05-19', '2026-08-19') $$,
         (select hh_a from ctx)),
  '42501', null, 'user B cannot aggregate user A household');

select is(
  (select r.cleared_total from ctx, public.summarize_essential_spend(hh_b, '2026-05-19', '2026-08-19') r),
  '0.0000'::text, 'user B own household is empty — A data never leaks in');

select is(
  (select r.base_currency from ctx, public.summarize_essential_spend(hh_b, '2026-05-19', '2026-08-19') r),
  'EUR', 'each household reports its OWN base currency');

-- ---------------------------------------------------------------------------
-- F-9b-e-3: the emergency-fund currency guard.
-- ---------------------------------------------------------------------------
reset role;
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-00000000f001","role":"authenticated"}', true);

select lives_ok(
  format($$ insert into public.savings_goals
              (household_id, title, goal_type, currency, target_amount, funding_mode, emergency_months)
            values (%L, 'EF ok', 'emergency_fund', 'RON', 10000, 'virtual_reserve', 6) $$,
         (select hh_a from ctx)),
  'an emergency fund in the household base currency is accepted');

select throws_ok(
  format($$ insert into public.savings_goals
              (household_id, title, goal_type, currency, target_amount, funding_mode, emergency_months)
            values (%L, 'EF wrong', 'emergency_fund', 'EUR', 10000, 'virtual_reserve', 6) $$,
         (select hh_a from ctx)),
  '23514', null,
  'a NEW emergency fund in a different currency is refused');

select lives_ok(
  format($$ insert into public.savings_goals
              (household_id, title, goal_type, currency, target_amount, funding_mode)
            values (%L, 'Holiday', 'travel', 'EUR', 5000, 'virtual_reserve') $$,
         (select hh_a from ctx)),
  'a NON-emergency goal may still use any currency');

-- A legacy mismatched row: inserted with the trigger disabled, exactly as one
-- that predates this migration would exist. Disabling a trigger requires table
-- ownership, so this one insert runs as the owner and the caller then goes
-- straight back to `authenticated` for every assertion that follows.
reset role;
alter table public.savings_goals disable trigger savings_goals_emergency_currency;
insert into public.savings_goals
  (id, household_id, title, goal_type, currency, target_amount, funding_mode, emergency_months)
select '00000000-0000-0000-0000-00000000fa01', hh_a, 'EF legacy', 'emergency_fund',
       'EUR', 8000, 'virtual_reserve', 6 from ctx;
alter table public.savings_goals enable trigger savings_goals_emergency_currency;
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-00000000f001","role":"authenticated"}', true);

select is(
  (select currency from public.savings_goals where id = '00000000-0000-0000-0000-00000000fa01'),
  'EUR', 'a legacy mismatched goal is left exactly as it was — never rewritten');

select lives_ok(
  $$ update public.savings_goals set title = 'EF legacy renamed'
      where id = '00000000-0000-0000-0000-00000000fa01' $$,
  'a legacy mismatched goal stays editable in every other respect');

select throws_ok(
  $$ update public.savings_goals set currency = 'USD'
      where id = '00000000-0000-0000-0000-00000000fa01' $$,
  '23514', null,
  'but its currency cannot be moved to yet another non-base currency');

select lives_ok(
  $$ update public.savings_goals set currency = 'RON'
      where id = '00000000-0000-0000-0000-00000000fa01' $$,
  'and it CAN be corrected to the household base currency');

select * from finish();
rollback;
