-- HOTFIX 3C.5d — behavioural tests for the import lifecycle (F3). The import
-- status is driven only by the reconciliation RPCs, atomically:
--   staging → reviewed → committed → reviewed, and a manual reconciliation
--   (import_id NULL) never changes any import. Run with:
--     supabase test db   (needs Docker). Everything is rolled back.
begin;
select plan(7);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1','e1@example.test');
alter table public.household_members disable trigger household_members_bootstrap_check;
insert into public.households (id, created_by, base_currency)
  values ('00000000-0000-0000-0000-00000000e100','00000000-0000-0000-0000-0000000000e1','RON');
insert into public.household_members (household_id,user_id,role) values
  ('00000000-0000-0000-0000-00000000e100','00000000-0000-0000-0000-0000000000e1','owner');

-- Account A1 + import I1 drive the full linked lifecycle.
insert into public.accounts (id,household_id,name,type,currency,initial_balance,is_liability)
  values ('00000000-0000-0000-0000-0000000e1001','00000000-0000-0000-0000-00000000e100','A1','checking','RON',1000,false);
insert into public.bank_statement_imports (id,household_id,account_id,currency,format,file_hash,imported_by,client_request_id,status)
  values ('00000000-0000-0000-0000-0000000e1010','00000000-0000-0000-0000-00000000e100','00000000-0000-0000-0000-0000000e1001','RON','csv','hashe1000000','00000000-0000-0000-0000-0000000000e1',gen_random_uuid(),'staging');
insert into public.bank_statement_lines (id,household_id,import_id,account_id,booking_date,description,raw_amount,balance_delta,currency,fingerprint,status)
  values ('00000000-0000-0000-0000-0000000e1011','00000000-0000-0000-0000-00000000e100','00000000-0000-0000-0000-0000000e1010','00000000-0000-0000-0000-0000000e1001',current_date,'Salary',200,200,'RON','fp-e1-001','suggested');
insert into public.transactions (id,household_id,type,status,source,account_id,currency,amount,occurred_at)
  values ('00000000-0000-0000-0000-0000000e1013','00000000-0000-0000-0000-00000000e100','income','pending','manual','00000000-0000-0000-0000-0000000e1001','RON',200,current_date);
insert into public.statement_transaction_matches (id,household_id,statement_line_id,transaction_id,account_id,allocated_amount,status)
  values ('00000000-0000-0000-0000-0000000e1015','00000000-0000-0000-0000-00000000e100','00000000-0000-0000-0000-0000000e1011','00000000-0000-0000-0000-0000000e1013','00000000-0000-0000-0000-0000000e1001',200,'proposed');

-- Account A2 + import I2 verify a MANUAL reconciliation never touches an import.
insert into public.accounts (id,household_id,name,type,currency,initial_balance,is_liability)
  values ('00000000-0000-0000-0000-0000000e2001','00000000-0000-0000-0000-00000000e100','A2','checking','RON',1000,false);
insert into public.bank_statement_imports (id,household_id,account_id,currency,format,file_hash,imported_by,client_request_id,status)
  values ('00000000-0000-0000-0000-0000000e2010','00000000-0000-0000-0000-00000000e100','00000000-0000-0000-0000-0000000e2001','RON','csv','hashe2000000','00000000-0000-0000-0000-0000000000e1',gen_random_uuid(),'staging');

alter table public.household_members enable trigger household_members_bootstrap_check;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}', true);

-- Resolve the line so the linked reconciliation can complete.
select lives_ok(
  $$ select public.confirm_statement_match('00000000-0000-0000-0000-0000000e1015') $$,
  'the line is matched');

-- Linked lifecycle: create → reviewed, complete → committed, reopen → reviewed.
select public.create_account_reconciliation(
  '11111111-1111-1111-1111-111111111111','00000000-0000-0000-0000-0000000e1001','1000','1200',null,null,'00000000-0000-0000-0000-0000000e1010',null);
select is((select status from public.bank_statement_imports where id='00000000-0000-0000-0000-0000000e1010'),
  'reviewed', 'creating a linked reconciliation moves the import to reviewed');

select public.complete_account_reconciliation(
  (select id from public.account_reconciliations where client_request_id='11111111-1111-1111-1111-111111111111'));
select is((select status from public.bank_statement_imports where id='00000000-0000-0000-0000-0000000e1010'),
  'committed', 'completing the linked reconciliation moves the import to committed');

select public.reopen_account_reconciliation(
  (select id from public.account_reconciliations where client_request_id='11111111-1111-1111-1111-111111111111'));
select is((select status from public.bank_statement_imports where id='00000000-0000-0000-0000-0000000e1010'),
  'reviewed', 'reopening the linked reconciliation returns the import to reviewed');

-- Manual reconciliation (import_id NULL, balanced) must not touch any import.
select public.create_account_reconciliation(
  '22222222-2222-2222-2222-222222222222','00000000-0000-0000-0000-0000000e2001','1000','1000',null,null,null,'manual');
select is((select status from public.bank_statement_imports where id='00000000-0000-0000-0000-0000000e2010'),
  'staging', 'a manual reconciliation does not change an import on create');

select public.complete_account_reconciliation(
  (select id from public.account_reconciliations where client_request_id='22222222-2222-2222-2222-222222222222'));
select is((select status from public.bank_statement_imports where id='00000000-0000-0000-0000-0000000e2010'),
  'staging', 'a manual reconciliation does not change an import on complete');

select public.reopen_account_reconciliation(
  (select id from public.account_reconciliations where client_request_id='22222222-2222-2222-2222-222222222222'));
select is((select status from public.bank_statement_imports where id='00000000-0000-0000-0000-0000000e2010'),
  'staging', 'a manual reconciliation does not change an import on reopen');

select * from finish();
rollback;
