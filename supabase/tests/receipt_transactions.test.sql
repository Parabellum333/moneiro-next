-- Etapa 4C.1 — atomic receipt-transaction verification (card/liability, reconciled
-- lock, invalid-item rollback, two distinct FX snapshots EUR→USD→MDL). Run with:
-- `supabase test db` (needs Docker); the same assertions were also executed live
-- on moneiro-dev inside a rolled-back transaction. Rolled back at the end.

begin;
select plan(28);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1', 'e41@example.test');

-- fx_rates intentionally grants `authenticated` SELECT only (rates come solely
-- from the server-only Edge Function in production, never a client insert), so
-- this fixture is seeded with the privileged test-setup role, before the switch
-- to `authenticated` below.
insert into public.fx_rates (id, rate_date, base_currency, quote_currency, rate, source, provider_key, rate_kind, provider_effective_date) values
  ('00000000-0000-0000-0000-0000000000f1','2026-07-20','EUR','USD',1.08,'ECB','frankfurter:ECB','official_reference','2026-07-20'),
  ('00000000-0000-0000-0000-0000000000f2','2026-07-20','USD','MDL',17.60,'ECB','frankfurter:ECB','official_reference','2026-07-20');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}', true);

-- Households: RON (card scenarios) + MDL base (the two-FX scenario).
insert into public.households (id, created_by, base_currency) values
  ('00000000-0000-0000-0000-0000000c1000','00000000-0000-0000-0000-0000000000e1','RON'),
  ('00000000-0000-0000-0000-0000000c2000','00000000-0000-0000-0000-0000000000e1','MDL');
insert into public.household_members (household_id,user_id,role) values
  ('00000000-0000-0000-0000-0000000c1000','00000000-0000-0000-0000-0000000000e1','owner'),
  ('00000000-0000-0000-0000-0000000c2000','00000000-0000-0000-0000-0000000000e1','owner');
insert into public.accounts (id,household_id,name,type,currency,initial_balance) values
  ('00000000-0000-0000-0000-000000a51000','00000000-0000-0000-0000-0000000c1000','Cash','cash','RON',1000),
  ('00000000-0000-0000-0000-000000ca1000','00000000-0000-0000-0000-0000000c1000','Card','card','RON',-1000),
  ('00000000-0000-0000-0000-0000000d1000','00000000-0000-0000-0000-0000000c2000','USD acc','checking','USD',0);

select ok(true, 'setup complete');

-- ===========================================================================
-- 1. Card / liability: the expense increases the debt (no parallel accounting).
-- ===========================================================================
select lives_ok(
  $$ select public.record_receipt_expense('00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-000000ca1000',null,'cleared','n','Shop',null,'2026-07-20','RON','50.00',null,null,null,null,'50.00',2,null,null,null,null,null,null,null,null,null,null,repeat('1',64),'card|2026-07-20|RON|50.00','ro',false,'[]'::jsonb) $$,
  'records a card-paid receipt as an expense');
select is((select type||'/'||source from public.transactions where client_request_id='00000000-0000-0000-0000-0000000000c1'),
  'expense/receipt', 'the transaction is an expense with source=receipt');
select is((select r.transaction_id from public.receipts r where r.client_request_id='00000000-0000-0000-0000-0000000000c1'),
  (select id from public.transactions where client_request_id='00000000-0000-0000-0000-0000000000c1'),
  'receipt and transaction are linked 1:1');
select is((select balance from public.account_balances where account_id='00000000-0000-0000-0000-000000ca1000')::numeric,
  (-1050)::numeric, 'the card internal balance became more negative (−50)');
select is((select -balance from public.account_balances where account_id='00000000-0000-0000-0000-000000ca1000')::numeric,
  (1050)::numeric, 'the displayed (positive) debt rose by the receipt amount');
select is((select coalesce(sum(balance),0) from public.account_balances where household_id='00000000-0000-0000-0000-0000000c1000' and include_in_net_worth)::numeric,
  (-50)::numeric, 'net worth fell by the receipt amount (1000 − 1050)');
select is((select count(*) from public.transactions t join public.receipts r on r.transaction_id=t.id where r.client_request_id='00000000-0000-0000-0000-0000000000c1')::int,
  1, 'exactly one transaction backs the receipt (no parallel accounting)');
select is((select count(*) from public.debt_payments where debt_account_id='00000000-0000-0000-0000-000000ca1000')::int,
  0, 'no debt_payments row is created for a card receipt');

-- ===========================================================================
-- 2. A reconciled transaction is locked (edit + archive refused, nothing changes).
-- ===========================================================================
select lives_ok(
  $$ select public.record_receipt_expense('00000000-0000-0000-0000-0000000000c2','00000000-0000-0000-0000-000000a51000',null,'cleared','n','Shop2',null,'2026-07-20','RON','30.00',null,null,null,null,'30.00',2,null,null,null,null,null,null,null,null,null,null,repeat('2',64),'shop2|2026-07-20|RON|30.00','ro',false,'[{"description":"x","line_total":"30"}]'::jsonb) $$,
  'records a receipt to be reconciled');
-- Reach the reconciled state through the real reconciliation tables (RPC ctx flag).
do $$
declare v_txn uuid := (select transaction_id from public.receipts where client_request_id='00000000-0000-0000-0000-0000000000c2');
begin
  perform set_config('app.recon_ctx','on',true);
  insert into public.account_reconciliations (id, household_id, account_id, currency, statement_opening_balance, statement_closing_balance, status, completed_by, completed_at, client_request_id)
    values ('00000000-0000-0000-0000-0000000000d1','00000000-0000-0000-0000-0000000c1000','00000000-0000-0000-0000-000000a51000','RON',0,970,'completed','00000000-0000-0000-0000-0000000000e1',now(),'00000000-0000-0000-0000-0000000000d2');
  insert into public.reconciliation_items (household_id, reconciliation_id, transaction_id, account_id, effect_amount)
    values ('00000000-0000-0000-0000-0000000c1000','00000000-0000-0000-0000-0000000000d1',v_txn,'00000000-0000-0000-0000-000000a51000',-30);
  perform set_config('app.recon_ctx','off',true);
end $$;
select throws_ok(
  $$ select public.update_receipt_expense((select id from public.receipts where client_request_id='00000000-0000-0000-0000-0000000000c2'),null,'cleared','n2','Shop2b',null,'2026-07-19',null,null,null,null,'[]'::jsonb) $$,
  null, 'editing a reconciled receipt is refused');
select throws_ok(
  $$ select public.archive_receipt((select id from public.receipts where client_request_id='00000000-0000-0000-0000-0000000000c2')) $$,
  null, 'archiving a reconciled receipt is refused');
select is((select is_archived from public.receipts where client_request_id='00000000-0000-0000-0000-0000000000c2'), false, 'the reconciled receipt stayed active');
select is((select is_archived from public.transactions where client_request_id='00000000-0000-0000-0000-0000000000c2'), false, 'the reconciled transaction stayed active');
select is((select count(*) from public.receipt_items ri join public.receipts r on r.id=ri.receipt_id where r.client_request_id='00000000-0000-0000-0000-0000000000c2')::int, 1, 'the line items were not modified');
select is((select count(*) from public.receipt_audit_events a join public.receipts r on r.id=a.receipt_id where r.client_request_id='00000000-0000-0000-0000-0000000000c2')::int, 1, 'only the created audit event exists (no edit/archive)');

-- ===========================================================================
-- 3. An invalid line item rolls back EVERYTHING; the request id is reusable.
-- ===========================================================================
select throws_ok(
  $$ select public.record_receipt_expense('00000000-0000-0000-0000-0000000000c3','00000000-0000-0000-0000-000000a51000',null,'cleared','n','Shop3',null,'2026-07-20','RON','40.00',null,null,null,null,'40.00',2,null,null,null,null,null,null,null,null,null,null,repeat('3',64),'shop3|2026-07-20|RON|40.00','ro',false,'[{"description":"bad","quantity":"abc"}]'::jsonb) $$,
  null, 'a non-numeric item quantity aborts the whole RPC');
select is((select count(*) from public.receipts where client_request_id='00000000-0000-0000-0000-0000000000c3')::int
        + (select count(*) from public.transactions where client_request_id='00000000-0000-0000-0000-0000000000c3')::int, 0,
  'no receipt and no transaction survive the failed insert (atomic)');
select lives_ok(
  $$ select public.record_receipt_expense('00000000-0000-0000-0000-0000000000c3','00000000-0000-0000-0000-000000a51000',null,'cleared','n','Shop3',null,'2026-07-20','RON','40.00',null,null,null,null,'40.00',2,null,null,null,null,null,null,null,null,null,null,repeat('3',64),'shop3|2026-07-20|RON|40.00','ro',false,'[{"description":"good","line_total":"40"}]'::jsonb) $$,
  'the same client_request_id succeeds after fixing the payload');
select is((select count(*) from public.receipts where client_request_id='00000000-0000-0000-0000-0000000000c3')::int, 1,
  'exactly one receipt exists after the corrected retry');

-- ===========================================================================
-- 4. EUR receipt → USD account → MDL base: two DISTINCT FX snapshots.
-- ===========================================================================
select lives_ok(
  $$ select public.record_receipt_expense('00000000-0000-0000-0000-0000000000c4','00000000-0000-0000-0000-0000000d1000',null,'cleared','n','EuroShop',null,'2026-07-20','EUR','100.00',null,null,null,null,'108.00',2,'1.08','ECB','00000000-0000-0000-0000-0000000000f1','2026-07-20','frankfurter:ECB','17.60','ECB','00000000-0000-0000-0000-0000000000f2','2026-07-20','frankfurter:ECB',repeat('4',64),'euroshop|2026-07-20|EUR|100.00','ro',false,'[]'::jsonb) $$,
  'records a cross-currency receipt with two FX legs');
select is((select receipt_currency||' '||receipt_total::text from public.receipts where client_request_id='00000000-0000-0000-0000-0000000000c4'),
  'EUR 100.0000', 'the receipt keeps its original EUR total');
select is((select receipt_exchange_rate::text||'/'||receipt_exchange_rate_origin||'/'||receipt_fx_rate_id::text from public.receipts where client_request_id='00000000-0000-0000-0000-0000000000c4'),
  '1.080000000000/ECB/00000000-0000-0000-0000-0000000000f1', 'the receipt FX snapshot is EUR→USD');
select is((select amount::text||' '||currency from public.transactions where client_request_id='00000000-0000-0000-0000-0000000000c4'),
  '108.0000 USD', 'the transaction amount/currency is the USD charge');
select is((select exchange_rate::text||'/'||exchange_rate_origin||'/'||fx_rate_id::text from public.transactions where client_request_id='00000000-0000-0000-0000-0000000000c4'),
  '17.60000000/ECB/00000000-0000-0000-0000-0000000000f2', 'the transaction base FX snapshot is USD→MDL');
select is((select base_currency||' '||base_amount::text from public.transactions where client_request_id='00000000-0000-0000-0000-0000000000c4'),
  'MDL 1900.8000', 'the base amount is 108×17.60 (from USD→MDL, NOT EUR→MDL)');
select isnt((select receipt_fx_rate_id from public.receipts where client_request_id='00000000-0000-0000-0000-0000000000c4'),
  (select fx_rate_id from public.transactions where client_request_id='00000000-0000-0000-0000-0000000000c4'),
  'the two fx_rate_id snapshots are distinct (not confused)');
select is(
  public.record_receipt_expense('00000000-0000-0000-0000-0000000000c4','00000000-0000-0000-0000-0000000d1000',null,'cleared','n','EuroShop',null,'2026-07-20','EUR','100.00',null,null,null,null,'108.00',2,'1.08','ECB','00000000-0000-0000-0000-0000000000f1','2026-07-20','frankfurter:ECB','17.60','ECB','00000000-0000-0000-0000-0000000000f2','2026-07-20','frankfurter:ECB',repeat('4',64),'euroshop|2026-07-20|EUR|100.00','ro',false,'[]'::jsonb)->>'transaction_id',
  (select transaction_id::text from public.receipts where client_request_id='00000000-0000-0000-0000-0000000000c4'),
  'a retry with the same client_request_id returns the same transaction');

select * from finish();
rollback;
