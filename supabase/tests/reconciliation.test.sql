-- Behavioural tests for Etapa 3C.5a reconciliation (confirm, complete, lock,
-- reopen, difference, adjustment, isolation, guards). Run with:
--   supabase test db   (needs Docker). Everything is rolled back.
begin;
select plan(15);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a5','a5@example.test'),
  ('00000000-0000-0000-0000-0000000000c5','c5@example.test');
alter table public.household_members disable trigger household_members_bootstrap_check;
insert into public.households (id, created_by, base_currency)
  values ('00000000-0000-0000-0000-00000000a500','00000000-0000-0000-0000-0000000000a5','RON');
insert into public.household_members (household_id,user_id,role) values
  ('00000000-0000-0000-0000-00000000a500','00000000-0000-0000-0000-0000000000a5','owner'),
  ('00000000-0000-0000-0000-00000000a500','00000000-0000-0000-0000-0000000000c5','viewer');
insert into public.accounts (id,household_id,name,type,currency,initial_balance,is_liability)
  values ('00000000-0000-0000-0000-0000000a5001','00000000-0000-0000-0000-00000000a500','A1','checking','RON',1000,false);
insert into public.bank_statement_imports (id,household_id,account_id,currency,format,file_hash,imported_by,client_request_id)
  values ('00000000-0000-0000-0000-0000000a5010','00000000-0000-0000-0000-00000000a500','00000000-0000-0000-0000-0000000a5001','RON','csv','hashabcd1234','00000000-0000-0000-0000-0000000000a5',gen_random_uuid());
insert into public.bank_statement_lines (id,household_id,import_id,account_id,booking_date,description,raw_amount,balance_delta,currency,fingerprint,status)
  values ('00000000-0000-0000-0000-0000000a5011','00000000-0000-0000-0000-00000000a500','00000000-0000-0000-0000-0000000a5010','00000000-0000-0000-0000-0000000a5001',current_date,'Salary',200,200,'RON','fp-income-001','suggested');
insert into public.transactions (id,household_id,type,status,source,account_id,currency,amount,occurred_at)
  values ('00000000-0000-0000-0000-0000000a5013','00000000-0000-0000-0000-00000000a500','income','pending','manual','00000000-0000-0000-0000-0000000a5001','RON',200,current_date);
insert into public.statement_transaction_matches (id,household_id,statement_line_id,transaction_id,account_id,allocated_amount,status)
  values ('00000000-0000-0000-0000-0000000a5015','00000000-0000-0000-0000-00000000a500','00000000-0000-0000-0000-0000000a5011','00000000-0000-0000-0000-0000000a5013','00000000-0000-0000-0000-0000000a5001',200,'proposed');
alter table public.household_members enable trigger household_members_bootstrap_check;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}', true);

-- 1. Direct confirmed-status write is blocked (guard).
select throws_ok(
  $$ insert into public.statement_transaction_matches (household_id,statement_line_id,transaction_id,account_id,allocated_amount,status)
     values ('00000000-0000-0000-0000-00000000a500','00000000-0000-0000-0000-0000000a5011','00000000-0000-0000-0000-0000000a5013','00000000-0000-0000-0000-0000000a5001',1,'confirmed') $$,
  null, 'a direct confirmed match is rejected');

-- 2. Direct audit write is blocked (append-only guard).
select throws_ok(
  $$ insert into public.reconciliation_audit_events (household_id,action) values ('00000000-0000-0000-0000-00000000a500','completed') $$,
  null, 'a direct audit write is rejected');

-- 3. Confirm the match via the RPC.
select lives_ok(
  $$ select public.confirm_statement_match('00000000-0000-0000-0000-0000000a5015') $$, 'the match is confirmed');
select is((select status from public.bank_statement_lines where id='00000000-0000-0000-0000-0000000a5011'),
  'matched', 'the line becomes matched');

-- 4. Complete a balanced reconciliation.
select lives_ok(
  $$ select public.complete_account_reconciliation(public.create_account_reconciliation(
       gen_random_uuid(),'00000000-0000-0000-0000-0000000a5001','1000','1200',null,null,'00000000-0000-0000-0000-0000000a5010',null)) $$,
  'a balanced reconciliation completes');
select is((select status from public.transactions where id='00000000-0000-0000-0000-0000000a5013'),
  'cleared', 'the reconciled transaction is cleared');

-- 5. The reconciled transaction is locked.
select throws_ok(
  $$ update public.transactions set amount=999 where id='00000000-0000-0000-0000-0000000a5013' $$,
  null, 'a reconciled transaction cannot change its amount');
select lives_ok(
  $$ update public.transactions set description='ok' where id='00000000-0000-0000-0000-0000000a5013' $$,
  'a non-effect field can still change');

-- 6. A non-balancing reconciliation cannot complete.
select throws_ok(
  $$ select public.complete_account_reconciliation(public.create_account_reconciliation(
       gen_random_uuid(),'00000000-0000-0000-0000-0000000a5001','1000','9999',null,null,null,null)) $$,
  null, 'an unbalanced reconciliation is rejected');

-- 7. A viewer cannot confirm.
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000000c5","role":"authenticated"}', true);
select throws_ok(
  $$ select public.confirm_statement_match('00000000-0000-0000-0000-0000000a5015') $$,
  null, 'a viewer cannot confirm a match');

-- 8. The audit recorded the completion.
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000000a5","role":"authenticated"}', true);
select ok(
  (select count(*) from public.reconciliation_audit_events where action='completed') >= 1,
  'a completion audit event exists');

-- --- F-06: the composite FK covering index -----------------------------------
-- reconciliation_items_txn_same_household (transaction_id, household_id) was
-- flagged by the Database Advisor as an unindexed foreign key. These checks run
-- as plain catalog lookups (no fixture dependency) — schema facts, not behavior.
select is(
  (select indexdef from pg_indexes
     where schemaname = 'public' and tablename = 'reconciliation_items'
       and indexname = 'reconciliation_items_txn_household_idx'),
  'CREATE INDEX reconciliation_items_txn_household_idx ON public.reconciliation_items USING btree (transaction_id, household_id)',
  'F-06: the composite index exists with transaction_id, household_id as its exact leading columns, in that order');

select is(
  (select pg_get_constraintdef(oid) from pg_constraint
     where conname = 'reconciliation_items_txn_same_household'
       and conrelid = 'public.reconciliation_items'::regclass),
  'FOREIGN KEY (transaction_id, household_id) REFERENCES transactions(id, household_id)',
  'F-06: the original composite FK constraint is unchanged');

select ok(
  (select relrowsecurity from pg_class where oid = 'public.reconciliation_items'::regclass),
  'F-06: RLS remains enabled on reconciliation_items');

select is(
  (select string_agg(privilege_type, ',' order by privilege_type) from information_schema.role_table_grants
     where table_schema = 'public' and table_name = 'reconciliation_items' and grantee = 'authenticated'),
  'INSERT,SELECT,UPDATE',
  'F-06: authenticated grants on reconciliation_items are unchanged (still no DELETE)');

select * from finish();
rollback;
