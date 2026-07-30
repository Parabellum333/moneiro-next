-- Behavioural tests for Etapa 3C.2 debt-payment engine (split, atomicity,
-- idempotency, overpay, cross-currency, card charge, schedule, archive, guard,
-- isolation). Run with: supabase test db (needs Docker). Rolled back at the end.

begin;
select plan(15);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'a32@example.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'b32@example.test');

set local role authenticated;

-- User B: household + card (for the cross-household check).
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
insert into public.households (id, created_by, base_currency)
  values ('00000000-0000-0000-0000-00000000b100','00000000-0000-0000-0000-0000000000b1','RON');
insert into public.household_members (household_id,user_id,role)
  values ('00000000-0000-0000-0000-00000000b100','00000000-0000-0000-0000-0000000000b1','owner');
insert into public.accounts (id,household_id,name,type,currency,initial_balance)
  values ('00000000-0000-0000-0000-0000000b3000','00000000-0000-0000-0000-00000000b100','BCard','card','RON',-500);
insert into public.debt_details (household_id,account_id,apr)
  values ('00000000-0000-0000-0000-00000000b100','00000000-0000-0000-0000-0000000b3000',18);

-- User A: household + accounts + debts.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
insert into public.households (id, created_by, base_currency)
  values ('00000000-0000-0000-0000-00000000a100','00000000-0000-0000-0000-0000000000a1','RON');
insert into public.household_members (household_id,user_id,role)
  values ('00000000-0000-0000-0000-00000000a100','00000000-0000-0000-0000-0000000000a1','owner');
-- This fixture needs 5 active accounts for household A to exercise distinct
-- debt-payment scenarios (unrelated to Etapa 6A.3a entitlements) — give it
-- Pro so the new accounts-active-limit trigger does not interfere.
reset role;
insert into public.billing_customers (household_id, ls_customer_id)
  values ('00000000-0000-0000-0000-00000000a100', 'test-pro-debtpay-a');
insert into public.subscriptions (household_id, ls_customer_id, ls_subscription_id, variant_id, status, provider_updated_at)
  values ('00000000-0000-0000-0000-00000000a100', 'test-pro-debtpay-a', 'test-pro-debtpay-a-sub', 'variant-monthly', 'active', now());
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
insert into public.accounts (id,household_id,name,type,currency,initial_balance) values
  ('00000000-0000-0000-0000-0000000a2000','00000000-0000-0000-0000-00000000a100','Cash','cash','RON',100000),
  ('00000000-0000-0000-0000-0000000a3000','00000000-0000-0000-0000-00000000a100','Card','card','RON',-1000),
  ('00000000-0000-0000-0000-0000000a4000','00000000-0000-0000-0000-00000000a100','Loan','loan','RON',-3000),
  ('00000000-0000-0000-0000-0000000a5000','00000000-0000-0000-0000-00000000a100','EurCard','card','EUR',-1000),
  ('00000000-0000-0000-0000-0000000a6000','00000000-0000-0000-0000-00000000a100','Loan2','loan','RON',-1200);
insert into public.debt_details (household_id,account_id,apr,due_day) values
  ('00000000-0000-0000-0000-00000000a100','00000000-0000-0000-0000-0000000a3000',24,15);
insert into public.debt_details (household_id,account_id,apr,payment_frequency,next_payment_date,scheduled_payment) values
  ('00000000-0000-0000-0000-00000000a100','00000000-0000-0000-0000-0000000a4000',12,'monthly','2026-08-15',540),
  ('00000000-0000-0000-0000-00000000a100','00000000-0000-0000-0000-0000000a6000',0,'monthly','2026-08-15',400);
insert into public.debt_details (household_id,account_id,apr) values
  ('00000000-0000-0000-0000-00000000a100','00000000-0000-0000-0000-0000000a5000',20);

-- 1. Setup lives.
select ok(true, 'setup complete');

-- 2. A split payment (principal + interest + fee) on the loan.
select lives_ok(
  $$ select public.record_debt_payment('10000000-0000-0000-0000-000000000001',
       '00000000-0000-0000-0000-0000000a4000','00000000-0000-0000-0000-0000000a2000',
       'scheduled','2026-07-22','540','500','30','10','500',null,true,null) $$,
  'records a split payment atomically');

-- 3. Only the principal reduced the debt.
select is((select balance from public.account_balances where account_id='00000000-0000-0000-0000-0000000a4000')::numeric,
  (-2500)::numeric, 'principal (500) reduced the debt; interest/fee did not');

-- 4. The schedule advanced.
select is((select next_payment_date from public.debt_details where account_id='00000000-0000-0000-0000-0000000a4000'),
  '2026-09-15'::date, 'a fulfilled scheduled payment advances the due date');

-- 5. Idempotent retry returns the same payment.
select is(
  public.record_debt_payment('10000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-0000000a4000','00000000-0000-0000-0000-0000000a2000',
    'scheduled','2026-07-22','540','500','30','10','500',null,true,null),
  (select id from public.debt_payments where client_request_id='10000000-0000-0000-0000-000000000001'),
  'the same client_request_id returns the same payment (no duplicate)');

-- 6. Overpay blocked.
select throws_ok(
  $$ select public.record_debt_payment('10000000-0000-0000-0000-000000000006',
       '00000000-0000-0000-0000-0000000a3000','00000000-0000-0000-0000-0000000a2000',
       'card_payment','2026-07-22','99999','99999','0','0','99999',null,false,null) $$,
  null, 'principal above the outstanding debt is rejected');

-- 7. A total that does not equal the split is rejected.
select throws_ok(
  $$ select public.record_debt_payment('10000000-0000-0000-0000-000000000007',
       '00000000-0000-0000-0000-0000000a4000','00000000-0000-0000-0000-0000000a2000',
       'extra','2026-07-22','500','400','30','10','400',null,false,null) $$,
  null, 'a mismatched total is rejected');

-- 8. A card payment with interest/fee is rejected (principal-only).
select throws_ok(
  $$ select public.record_debt_payment('10000000-0000-0000-0000-000000000008',
       '00000000-0000-0000-0000-0000000a3000','00000000-0000-0000-0000-0000000a2000',
       'card_payment','2026-07-22','110','100','10','0','100',null,false,null) $$,
  null, 'a card payment must be principal-only');

-- 9/10. Card charge increases the debt.
select lives_ok(
  $$ select public.record_card_charge('20000000-0000-0000-0000-000000000001',
       '00000000-0000-0000-0000-0000000a3000','interest','25','2026-07-22',null) $$,
  'records a card interest charge');
select is((select balance from public.account_balances where account_id='00000000-0000-0000-0000-0000000a3000')::numeric,
  (-1025)::numeric, 'the card charge increased the debt');

-- 11. Cross-currency without a rate is rejected.
select throws_ok(
  $$ select public.record_debt_payment('10000000-0000-0000-0000-000000000011',
       '00000000-0000-0000-0000-0000000a5000','00000000-0000-0000-0000-0000000a2000',
       'card_payment','2026-07-22','100','100','0','0','20',null,false,null) $$,
  null, 'a cross-currency payment needs an exchange rate');

-- 12. Direct writes to debt_payments are blocked (guard). Reset the marker first
--     (an earlier RPC set it transaction-locally in this test transaction).
select set_config('app.debt_payment_ctx', 'off', true);
select throws_ok(
  $$ insert into public.debt_payments (household_id,debt_detail_id,debt_account_id,source_account_id,payment_kind,payment_date,source_currency,total_source_amount,principal_source_amount,debt_currency,principal_debt_amount,principal_transaction_id,client_request_id)
     select '00000000-0000-0000-0000-00000000a100', d.id,'00000000-0000-0000-0000-0000000a4000','00000000-0000-0000-0000-0000000a2000','extra','2026-07-22','RON',1,1,'RON',1,
       (select principal_transaction_id from public.debt_payments where client_request_id='10000000-0000-0000-0000-000000000001'),
       '30000000-0000-0000-0000-000000000001'
     from public.debt_details d where d.account_id='00000000-0000-0000-0000-0000000a4000' $$,
  null, 'a direct debt_payments write is blocked by the guard');

-- 13. Cross-household payment is blocked (A cannot pay into B's debt).
select throws_ok(
  $$ select public.record_debt_payment('10000000-0000-0000-0000-000000000013',
       '00000000-0000-0000-0000-0000000b3000','00000000-0000-0000-0000-0000000a2000',
       'card_payment','2026-07-22','50','50','0','0','50',null,false,null) $$,
  null, 'A cannot record a payment on another household''s debt');

-- 14/15. Archive in reverse order restores the schedule and balance.
do $$ declare v_p1 uuid; v_p2 uuid; v_refused boolean := false;
begin
  v_p1 := public.record_debt_payment('10000000-0000-0000-0000-0000000006a1','00000000-0000-0000-0000-0000000a6000','00000000-0000-0000-0000-0000000a2000','scheduled','2026-07-20','400','400','0','0','400',null,true,null);
  v_p2 := public.record_debt_payment('10000000-0000-0000-0000-0000000006a2','00000000-0000-0000-0000-0000000a6000','00000000-0000-0000-0000-0000000a2000','extra','2026-07-22','100','100','0','0','100',null,false,null);
  create temp table _ap(refused boolean);
  begin perform public.archive_debt_payment(v_p1); exception when others then v_refused := true; end;
  insert into _ap values (v_refused);
  perform public.archive_debt_payment(v_p2);
  perform public.archive_debt_payment(v_p1);
end $$;
select ok((select refused from _ap), 'archiving an earlier payment before a later one is refused');
select is((select balance from public.account_balances where account_id='00000000-0000-0000-0000-0000000a6000')::numeric,
  (-1200)::numeric, 'reverse-order archive restores the debt balance');

select * from finish();
rollback;
