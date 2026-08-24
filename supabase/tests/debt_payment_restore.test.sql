-- Premium 1.0 Gate 11-b — reversing a debt payment, and putting it back.
--
-- Reversal already existed and was already careful. What only a real database
-- can settle is the way BACK: that the archived payments really do form a
-- suffix so restore has an order, that restoring cannot overpay a debt whose
-- headroom was consumed while it was reversed, that exactly three legs move,
-- that no stored amount is touched, and that a reversed payment still owns its
-- transactions so nobody can un-archive one by hand.
--
-- Run with: npx supabase test db --local

begin;
select plan(78);

-- ---------------------------------------------------------------------------
-- Shape and security.
-- ---------------------------------------------------------------------------
select has_function('public', 'restore_debt_payment', array['uuid'],
  'restore_debt_payment exists');
select has_function('public', 'archive_debt_payment', array['uuid'],
  'archive_debt_payment still exists with its original signature');

select is((select p.prosecdef from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'restore_debt_payment'), false,
  'restore_debt_payment is SECURITY INVOKER');
select is((select p.prosecdef from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'archive_debt_payment'), false,
  'archive_debt_payment is still SECURITY INVOKER');
select is((select p.proconfig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'restore_debt_payment'), array['search_path=""'],
  'restore_debt_payment pins search_path');
select is((select p.proconfig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'archive_debt_payment'), array['search_path=""'],
  'archive_debt_payment still pins search_path');

select ok(not has_function_privilege('public', 'public.restore_debt_payment(uuid)', 'EXECUTE'),
  'PUBLIC has no EXECUTE on restore');
select ok(not has_function_privilege('anon', 'public.restore_debt_payment(uuid)', 'EXECUTE'),
  'anon has no EXECUTE on restore');
select ok(has_function_privilege('authenticated', 'public.restore_debt_payment(uuid)', 'EXECUTE'),
  'authenticated has EXECUTE on restore');

-- `record_debt_payment` is out of scope for this gate and must be untouched.
select has_function('public', 'record_debt_payment',
  array['uuid','uuid','uuid','text','date','text','text','text','text','text','text','boolean','text'],
  'record_debt_payment is unchanged');

-- ---------------------------------------------------------------------------
-- One household, one loan, three payments.
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c1', 'restore-owner@example.test'),
  ('00000000-0000-0000-0000-0000000000c2', 'restore-outsider@example.test'),
  ('00000000-0000-0000-0000-0000000000c3', 'restore-viewer@example.test');

insert into public.profiles
  (id, country_code, fiscal_residence_country_code, locale, base_currency, timezone, onboarding_completed)
values
  ('00000000-0000-0000-0000-0000000000c1','RO','RO','ro-RO','RON','Europe/Bucharest', true),
  ('00000000-0000-0000-0000-0000000000c2','RO','RO','ro-RO','RON','Europe/Bucharest', true),
  ('00000000-0000-0000-0000-0000000000c3','RO','RO','ro-RO','RON','Europe/Bucharest', true);

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
insert into public.households (id, created_by, base_currency)
  values ('00000000-0000-0000-0000-00000000c100','00000000-0000-0000-0000-0000000000c1','RON');
insert into public.household_members (household_id, user_id, role)
  values ('00000000-0000-0000-0000-00000000c100','00000000-0000-0000-0000-0000000000c1','owner');

-- A VIEWER of the same household. `check_household_member_bootstrap` only lets
-- a browser add ITSELF, as owner — there is no invite flow yet — so the one
-- trigger that models that browser rule is disabled for this insert. Every FK,
-- CHECK and RLS policy still applies, and it is switched back on immediately.
reset role;
alter table public.household_members disable trigger household_members_bootstrap_check;
insert into public.household_members (household_id, user_id, role)
  values ('00000000-0000-0000-0000-00000000c100','00000000-0000-0000-0000-0000000000c3','viewer');
alter table public.household_members enable trigger household_members_bootstrap_check;
set local role authenticated;

-- Household B, so "not a member" is a real household and not a missing row.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000c2","role":"authenticated"}', true);
insert into public.households (id, created_by, base_currency)
  values ('00000000-0000-0000-0000-00000000c200','00000000-0000-0000-0000-0000000000c2','RON');
insert into public.household_members (household_id, user_id, role)
  values ('00000000-0000-0000-0000-00000000c200','00000000-0000-0000-0000-0000000000c2','owner');

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
insert into public.accounts (id, household_id, name, type, currency, initial_balance) values
  ('00000000-0000-0000-0000-0000000c1100','00000000-0000-0000-0000-00000000c100','Cash','cash','RON',10000000),
  ('00000000-0000-0000-0000-0000000c1200','00000000-0000-0000-0000-00000000c100','Loan','loan','RON',-100000);
insert into public.debt_details
  (id, household_id, account_id, apr, min_payment, payment_frequency, next_payment_date, scheduled_payment)
values
  ('00000000-0000-0000-0000-0000000dc200','00000000-0000-0000-0000-00000000c100',
   '00000000-0000-0000-0000-0000000c1200', 7.25, 900, 'monthly', '2026-03-15', 900);

-- Three scheduled payments, oldest first. Each advances the schedule, so the
-- rewind/re-advance chain is exercised for real rather than asserted about.
select public.record_debt_payment('51000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-0000000c1200','00000000-0000-0000-0000-0000000c1100',
  'scheduled','2026-03-15','900','800','80','20','800',null,true,'P1');
select public.record_debt_payment('51000000-0000-0000-0000-000000000002',
  '00000000-0000-0000-0000-0000000c1200','00000000-0000-0000-0000-0000000c1100',
  'scheduled','2026-04-15','900','800','80','20','800',null,true,'P2');
select public.record_debt_payment('51000000-0000-0000-0000-000000000003',
  '00000000-0000-0000-0000-0000000c1200','00000000-0000-0000-0000-0000000c1100',
  'scheduled','2026-05-15','900','800','80','20','800',null,true,'P3');

create temporary table ids as
select
  (select id from public.debt_payments where client_request_id = '51000000-0000-0000-0000-000000000001') as p1,
  (select id from public.debt_payments where client_request_id = '51000000-0000-0000-0000-000000000002') as p2,
  (select id from public.debt_payments where client_request_id = '51000000-0000-0000-0000-000000000003') as p3;

select is((select count(*)::integer from public.debt_payments
           where debt_account_id = '00000000-0000-0000-0000-0000000c1200'), 3,
  'the fixture holds three payments');
select is((select balance from public.account_balances
           where account_id = '00000000-0000-0000-0000-0000000c1200')::numeric,
  (-97600)::numeric, 'three payments of 800 principal reduced the debt to 97 600');
select is((select next_payment_date from public.debt_details
           where id = '00000000-0000-0000-0000-0000000dc200'), '2026-06-15'::date,
  'the schedule advanced three times');

-- ---------------------------------------------------------------------------
-- Authorization — every door, on the restore path.
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000c2","role":"authenticated"}', true);
-- A non-member never sees the row: RLS filters it before any check runs, so
-- the answer is "not found" rather than "not a member". That is deliberate —
-- naming the household would confirm the payment exists.
select throws_ok(
  format($$ select public.restore_debt_payment(%L::uuid) $$, (select p3 from ids)),
  '22023', 'payment not found', 'a non-member cannot restore, and is not told why');
select throws_ok(
  format($$ select public.archive_debt_payment(%L::uuid) $$, (select p3 from ids)),
  '22023', 'payment not found', 'a non-member cannot reverse, and is not told why');

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000c3","role":"authenticated"}', true);
-- A viewer CAN read the payment, so they get the real reason rather than a
-- misleading "not found". This is what the identify-then-lock order buys.
select throws_ok(
  format($$ select public.restore_debt_payment(%L::uuid) $$, (select p3 from ids)),
  '42501', 'not a writable member of this household',
  'a VIEWER of the same household cannot restore');
select throws_ok(
  format($$ select public.archive_debt_payment(%L::uuid) $$, (select p3 from ids)),
  '42501', 'not a writable member of this household',
  'a VIEWER of the same household cannot reverse');

select set_config('request.jwt.claims', null, true);
select throws_ok(
  format($$ select public.restore_debt_payment(%L::uuid) $$, (select p3 from ids)),
  '28000', null, 'an unauthenticated caller cannot restore');
select throws_ok(
  format($$ select public.archive_debt_payment(%L::uuid) $$, (select p3 from ids)),
  '28000', null, 'an unauthenticated caller cannot reverse');

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select throws_ok(
  $$ select public.restore_debt_payment(null) $$,
  '22023', null, 'a null payment id is refused');
select throws_ok(
  format($$ select public.restore_debt_payment(%L::uuid) $$, '00000000-0000-0000-0000-00000000dead'),
  '22023', null, 'an unknown payment id is refused, not answered silently');

-- ---------------------------------------------------------------------------
-- Reverse: order, idempotency, and what actually moves.
-- ---------------------------------------------------------------------------
select throws_ok(
  format($$ select public.archive_debt_payment(%L::uuid) $$, (select p1 from ids)),
  '55000', 'reverse the later payments first',
  'reversing the OLDEST payment first is refused, with a stable message');

select lives_ok(
  format($$ select public.archive_debt_payment(%L::uuid) $$, (select p3 from ids)),
  'the newest payment reverses');
select is((select is_archived from public.debt_payments where id = (select p3 from ids)), true,
  'P3 is reversed');
select is((select balance from public.account_balances
           where account_id = '00000000-0000-0000-0000-0000000c1200')::numeric,
  (-98400)::numeric, 'the debt grew back by exactly the principal');
select is((select next_payment_date from public.debt_details
           where id = '00000000-0000-0000-0000-0000000dc200'), '2026-05-15'::date,
  'the schedule rewound one step');
select is(
  (select count(*)::integer from public.transactions t
   join public.debt_payments p on t.id in (p.principal_transaction_id, p.interest_transaction_id, p.fee_transaction_id)
   where p.id = (select p3 from ids) and t.is_archived = true),
  3, 'exactly three transaction legs were archived');

select lives_ok(
  format($$ select public.archive_debt_payment(%L::uuid) $$, (select p3 from ids)),
  'reversing twice is idempotent, not an error');
select is((select balance from public.account_balances
           where account_id = '00000000-0000-0000-0000-0000000c1200')::numeric,
  (-98400)::numeric, 'and the second reverse changed nothing — no double counting');

-- ---------------------------------------------------------------------------
-- F-11-5 — a reversed payment still owns its transactions.
-- ---------------------------------------------------------------------------
-- `archive_debt_payment` set `app.debt_payment_ctx` transaction-locally, and
-- this whole file is one transaction — so the marker is still on. In production
-- each RPC call is its own transaction and it is not. Reset it, exactly as the
-- Etapa 3C.2 suite does, so the guard is tested and not the marker.
select set_config('app.debt_payment_ctx', 'off', true);
select throws_ok(
  format($$ update public.transactions set is_archived = false
            where id = (select principal_transaction_id from public.debt_payments where id = %L::uuid) $$,
    (select p3 from ids)),
  null, 'transaction archive state must change through its lifecycle function',
  'a REVERSED payment''s leg cannot be un-archived by a direct flag write');
select throws_ok(
  format($$ update public.transactions set amount = 1
            where id = (select principal_transaction_id from public.debt_payments where id = %L::uuid) $$,
    (select p3 from ids)),
  null, 'this transaction belongs to a debt payment',
  'nor can its amount be edited while the payment is reversed');

-- ---------------------------------------------------------------------------
-- Restore: order, idempotency, symmetry.
-- ---------------------------------------------------------------------------
select lives_ok(
  format($$ select public.restore_debt_payment(%L::uuid) $$, (select p1 from ids)),
  'restoring an ACTIVE payment is idempotent, not an error');
select is((select is_archived from public.debt_payments where id = (select p1 from ids)), false,
  'and P1 is still active');

select lives_ok(
  format($$ select public.restore_debt_payment(%L::uuid) $$, (select p3 from ids)),
  'the reversed payment restores');
select is((select is_archived from public.debt_payments where id = (select p3 from ids)), false,
  'P3 is active again');
select is((select balance from public.account_balances
           where account_id = '00000000-0000-0000-0000-0000000c1200')::numeric,
  (-97600)::numeric, 'the balance returned to exactly what it was — restored once, not twice');
select is((select next_payment_date from public.debt_details
           where id = '00000000-0000-0000-0000-0000000dc200'), '2026-06-15'::date,
  'the schedule advanced again, symmetrically');
select is(
  (select count(*)::integer from public.transactions t
   join public.debt_payments p on t.id in (p.principal_transaction_id, p.interest_transaction_id, p.fee_transaction_id)
   where p.id = (select p3 from ids) and t.is_archived = false),
  3, 'exactly three legs came back');

select lives_ok(
  format($$ select public.restore_debt_payment(%L::uuid) $$, (select p3 from ids)),
  'restoring twice is idempotent');
select is((select balance from public.account_balances
           where account_id = '00000000-0000-0000-0000-0000000c1200')::numeric,
  (-97600)::numeric, 'and the second restore changed nothing — no double counting');

-- The amounts are never rewritten by either direction.
select is((select total_source_amount from public.debt_payments where id = (select p3 from ids))::text,
  '900.0000', 'the total is byte-for-byte what was recorded');
select is((select principal_source_amount from public.debt_payments where id = (select p3 from ids))::text,
  '800.0000', 'the principal is unchanged');
select is((select interest_source_amount from public.debt_payments where id = (select p3 from ids))::text,
  '80.0000', 'the interest is unchanged');
select is((select fee_source_amount from public.debt_payments where id = (select p3 from ids))::text,
  '20.0000', 'the fee is unchanged');

-- ---------------------------------------------------------------------------
-- Restore ORDER — the archived set is a suffix, so it comes back oldest first.
-- ---------------------------------------------------------------------------
select lives_ok(
  format($$ select public.archive_debt_payment(%L::uuid) $$, (select p3 from ids)),
  'reverse P3');
select lives_ok(
  format($$ select public.archive_debt_payment(%L::uuid) $$, (select p2 from ids)),
  'then reverse P2 — reverse order, as archive requires');
select is(
  (select count(*)::integer from public.debt_payments
   where debt_account_id = '00000000-0000-0000-0000-0000000c1200' and is_archived),
  2, 'two payments are now reversed');

select throws_ok(
  format($$ select public.restore_debt_payment(%L::uuid) $$, (select p3 from ids)),
  '55000', 'restore the earlier payments first',
  'restoring the NEWER of two reversed payments is refused, with a stable message');
select lives_ok(
  format($$ select public.restore_debt_payment(%L::uuid) $$, (select p2 from ids)),
  'the OLDEST reversed payment restores');
select lives_ok(
  format($$ select public.restore_debt_payment(%L::uuid) $$, (select p3 from ids)),
  'and then the newer one does too');
select is((select balance from public.account_balances
           where account_id = '00000000-0000-0000-0000-0000000c1200')::numeric,
  (-97600)::numeric, 'the debt is exactly where it started');
select is((select next_payment_date from public.debt_details
           where id = '00000000-0000-0000-0000-0000000dc200'), '2026-06-15'::date,
  'and so is the schedule');

-- ---------------------------------------------------------------------------
-- Restore OVERPAY — the headroom a reversal frees can be taken by someone else.
-- ---------------------------------------------------------------------------
select lives_ok(
  format($$ select public.archive_debt_payment(%L::uuid) $$, (select p3 from ids)),
  'reverse P3 again, freeing 800 of headroom');

-- A new payment consumes the whole remaining debt.
select lives_ok(
  $$ select public.record_debt_payment('51000000-0000-0000-0000-000000000009',
       '00000000-0000-0000-0000-0000000c1200','00000000-0000-0000-0000-0000000c1100',
       'extra','2026-06-01','98400','98400','0','0','98400',null,false,'wipeout') $$,
  'a new payment clears the debt entirely');
select is((select balance from public.account_balances
           where account_id = '00000000-0000-0000-0000-0000000c1200')::numeric,
  (0)::numeric, 'the debt is now zero');

select throws_ok(
  format($$ select public.restore_debt_payment(%L::uuid) $$, (select p3 from ids)),
  '55000', 'restoring this payment would overpay the debt',
  'restoring the reversed payment now would drive the balance positive, and is refused');
select is((select balance from public.account_balances
           where account_id = '00000000-0000-0000-0000-0000000c1200')::numeric,
  (0)::numeric, 'and nothing moved');

-- Undo the wipeout so the reconciliation case below starts from a sane debt.
select lives_ok(
  $$ select public.archive_debt_payment(
       (select id from public.debt_payments where client_request_id = '51000000-0000-0000-0000-000000000009')) $$,
  'the wipeout payment reverses');
select lives_ok(
  format($$ select public.restore_debt_payment(%L::uuid) $$, (select p3 from ids)),
  'and now P3 restores, because the headroom is back');

-- ---------------------------------------------------------------------------
-- A leg frozen by a completed reconciliation stops both directions.
-- ---------------------------------------------------------------------------
insert into public.account_reconciliations
  (id, household_id, account_id, currency, statement_opening_balance,
   statement_closing_balance, status, client_request_id, completed_at)
values
  ('00000000-0000-0000-0000-0000000ecc01','00000000-0000-0000-0000-00000000c100',
   '00000000-0000-0000-0000-0000000c1200','RON', 0, 0, 'completed',
   '52000000-0000-0000-0000-000000000001', now());

-- `reconciliation_items` is RPC-only; the same marker those RPCs set is used
-- here so every FK and CHECK still applies.
select set_config('app.recon_ctx', 'on', true);
insert into public.reconciliation_items
  (household_id, reconciliation_id, transaction_id, account_id, effect_amount)
select '00000000-0000-0000-0000-00000000c100','00000000-0000-0000-0000-0000000ecc01',
       p.principal_transaction_id,'00000000-0000-0000-0000-0000000c1200', 800
from public.debt_payments p where p.id = (select p3 from ids);
select set_config('app.recon_ctx', 'off', true);

select throws_ok(
  format($$ select public.archive_debt_payment(%L::uuid) $$, (select p3 from ids)),
  '55000', 'this payment is part of a completed reconciliation',
  'a payment whose leg is reconciled cannot be reversed');

select set_config('app.recon_ctx', 'on', true);
update public.reconciliation_items set is_archived = true
  where reconciliation_id = '00000000-0000-0000-0000-0000000ecc01';
select set_config('app.recon_ctx', 'off', true);
select lives_ok(
  format($$ select public.archive_debt_payment(%L::uuid) $$, (select p3 from ids)),
  'and once the reconciliation is reopened (its items archived) it reverses again');

select set_config('app.recon_ctx', 'on', true);
update public.reconciliation_items set is_archived = false
  where reconciliation_id = '00000000-0000-0000-0000-0000000ecc01';
select set_config('app.recon_ctx', 'off', true);
select throws_ok(
  format($$ select public.restore_debt_payment(%L::uuid) $$, (select p3 from ids)),
  '55000', 'this payment is part of a completed reconciliation',
  'and a reconciled leg blocks the restore too');

select set_config('app.recon_ctx', 'on', true);
update public.reconciliation_items set is_archived = true
  where reconciliation_id = '00000000-0000-0000-0000-0000000ecc01';
select set_config('app.recon_ctx', 'off', true);
select lives_ok(
  format($$ select public.restore_debt_payment(%L::uuid) $$, (select p3 from ids)),
  'with the lock gone, restore succeeds');

-- ---------------------------------------------------------------------------
-- The summary follows both directions exactly.
-- ---------------------------------------------------------------------------
select is(
  (select s.payment_count from public.summarize_debt_payments(
     '00000000-0000-0000-0000-00000000c100','00000000-0000-0000-0000-0000000c1200') s),
  3, 'three live payments (the wipeout stays reversed)');
select is(
  (select s.archived_count from public.summarize_debt_payments(
     '00000000-0000-0000-0000-00000000c100','00000000-0000-0000-0000-0000000c1200') s),
  1, 'and one reversed');
select is(
  (select s.total_paid from public.summarize_debt_payments(
     '00000000-0000-0000-0000-00000000c100','00000000-0000-0000-0000-0000000c1200') s),
  '2700.0000', 'the total counts the three live payments only');
select is(
  (select s.scheduled_fulfilled_count from public.summarize_debt_payments(
     '00000000-0000-0000-0000-00000000c100','00000000-0000-0000-0000-0000000c1200') s),
  3, 'and so does the fulfilled-instalment count');

select lives_ok(
  format($$ select public.archive_debt_payment(%L::uuid) $$, (select p3 from ids)),
  'reverse P3 once more');
select is(
  (select s.total_paid from public.summarize_debt_payments(
     '00000000-0000-0000-0000-00000000c100','00000000-0000-0000-0000-0000000c1200') s),
  '1800.0000', 'the total drops by exactly that payment');
select is(
  (select s.archived_count from public.summarize_debt_payments(
     '00000000-0000-0000-0000-00000000c100','00000000-0000-0000-0000-0000000c1200') s),
  2, 'and the reversed count rises');
select is(
  (select s.scheduled_fulfilled_count from public.summarize_debt_payments(
     '00000000-0000-0000-0000-00000000c100','00000000-0000-0000-0000-0000000c1200') s),
  2, 'the amortization schedule will mark one instalment fewer as paid');

select lives_ok(
  format($$ select public.restore_debt_payment(%L::uuid) $$, (select p3 from ids)),
  'restore it');
select is(
  (select s.total_paid from public.summarize_debt_payments(
     '00000000-0000-0000-0000-00000000c100','00000000-0000-0000-0000-0000000c1200') s),
  '2700.0000', 'and the total returns to exactly its previous value');
select is(
  (select s.scheduled_fulfilled_count from public.summarize_debt_payments(
     '00000000-0000-0000-0000-00000000c100','00000000-0000-0000-0000-0000000c1200') s),
  3, 'as does the fulfilled count');

-- ---------------------------------------------------------------------------
-- The list follows too.
-- ---------------------------------------------------------------------------
select is(
  (select count(*)::integer from public.list_debt_payments_page(
     '00000000-0000-0000-0000-00000000c100','00000000-0000-0000-0000-0000000c1200', 50) r),
  3, 'the default list shows the three live payments');
select is(
  (select count(*)::integer from public.list_debt_payments_page(
     '00000000-0000-0000-0000-00000000c100','00000000-0000-0000-0000-0000000c1200',
     50, null, null, null, true) r),
  4, 'and including reversed shows the wipeout as well');
select is(
  (select count(*)::integer from public.list_debt_payments_page(
     '00000000-0000-0000-0000-00000000c100','00000000-0000-0000-0000-0000000c1200',
     50, null, null, null, true) r
   where r.is_archived),
  1, 'exactly one of them is flagged reversed');
select is(
  (select count(distinct r.id)::integer from public.list_debt_payments_page(
     '00000000-0000-0000-0000-00000000c100','00000000-0000-0000-0000-0000000c1200',
     50, null, null, null, true) r),
  4, 'and every row appears exactly once');

select * from finish();
rollback;
