-- Behavioural tests for Etapa 3C.5c: synced statement_import_profiles (RLS,
-- viewer read-only, cross-household FK) + confirm_statement_allocations (atomic
-- many-to-many, over-allocation, direct-write guard). Run with:
--   supabase test db   (needs Docker). Everything is rolled back.
begin;
select plan(12);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000a5a1','a5a1@example.test'),
  ('00000000-0000-0000-0000-00000000a5b1','a5b1@example.test'),
  ('00000000-0000-0000-0000-00000000a5c1','a5c1@example.test');
alter table public.household_members disable trigger household_members_bootstrap_check;
insert into public.households (id, created_by, base_currency) values
  ('00000000-0000-0000-0000-0000000a5a00','00000000-0000-0000-0000-00000000a5a1','RON'),
  ('00000000-0000-0000-0000-0000000a5b00','00000000-0000-0000-0000-00000000a5b1','RON');
insert into public.household_members (household_id,user_id,role) values
  ('00000000-0000-0000-0000-0000000a5a00','00000000-0000-0000-0000-00000000a5a1','owner'),
  ('00000000-0000-0000-0000-0000000a5a00','00000000-0000-0000-0000-00000000a5c1','viewer'),
  ('00000000-0000-0000-0000-0000000a5b00','00000000-0000-0000-0000-00000000a5b1','owner');
insert into public.accounts (id,household_id,name,type,currency,initial_balance,is_liability) values
  ('00000000-0000-0000-0000-0000000a5a01','00000000-0000-0000-0000-0000000a5a00','A1','checking','RON',0,false),
  ('00000000-0000-0000-0000-0000000a5b01','00000000-0000-0000-0000-0000000a5b00','B1','checking','RON',0,false);
insert into public.bank_statement_imports (id,household_id,account_id,currency,format,file_hash,imported_by,client_request_id)
  values ('00000000-0000-0000-0000-0000000a5a10','00000000-0000-0000-0000-0000000a5a00','00000000-0000-0000-0000-0000000a5a01','RON','csv','hashabcd1234','00000000-0000-0000-0000-00000000a5a1',gen_random_uuid());
insert into public.bank_statement_lines (id,household_id,import_id,account_id,booking_date,description,raw_amount,balance_delta,currency,fingerprint,status)
  values ('00000000-0000-0000-0000-0000000a5a11','00000000-0000-0000-0000-0000000a5a00','00000000-0000-0000-0000-0000000a5a10','00000000-0000-0000-0000-0000000a5a01',current_date,'Bundle',100,100,'RON','fp-bundle-001','unmatched');
insert into public.transactions (id,household_id,type,status,source,account_id,currency,amount,occurred_at) values
  ('00000000-0000-0000-0000-0000000a5a13','00000000-0000-0000-0000-0000000a5a00','income','cleared','manual','00000000-0000-0000-0000-0000000a5a01','RON',60,current_date),
  ('00000000-0000-0000-0000-0000000a5a14','00000000-0000-0000-0000-0000000a5a00','income','cleared','manual','00000000-0000-0000-0000-0000000a5a01','RON',40,current_date);
alter table public.household_members enable trigger household_members_bootstrap_check;

set local role authenticated;

-- ===== profiles: A acts =====
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000a5a1","role":"authenticated"}', true);

-- 1. A creates a profile in household A.
select lives_ok(
  $$ insert into public.statement_import_profiles (id,household_id,name,delimiter,date_format,decimal_separator,sign_convention,column_mapping)
     values ('00000000-0000-0000-0000-0000000a5a20','00000000-0000-0000-0000-0000000a5a00','BankA',',','YYYY-MM-DD','.','signed','{"amount":"Amount"}') $$,
  'A can create a profile in their household');

-- 2. A cannot reference an account from household B (cross-household FK).
select throws_ok(
  $$ insert into public.statement_import_profiles (household_id,account_id,name,delimiter,date_format,decimal_separator,sign_convention,column_mapping)
     values ('00000000-0000-0000-0000-0000000a5a00','00000000-0000-0000-0000-0000000a5b01','CrossFK',',','YYYY-MM-DD','.','signed','{}') $$,
  null, 'a profile cannot use an account from another household');

-- ===== profiles: B acts =====
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000a5b1","role":"authenticated"}', true);

-- 3. B cannot see A's profile (isolation).
select is((select count(*)::int from public.statement_import_profiles where household_id='00000000-0000-0000-0000-0000000a5a00'),
  0, 'B cannot read household A profiles');

-- 4. B cannot insert a profile into household A (RLS).
select throws_ok(
  $$ insert into public.statement_import_profiles (household_id,name,delimiter,date_format,decimal_separator,sign_convention,column_mapping)
     values ('00000000-0000-0000-0000-0000000a5a00','BinA',',','YYYY-MM-DD','.','signed','{}') $$,
  '42501', null, 'B cannot insert a profile into household A');

-- ===== profiles: viewer acts =====
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000a5c1","role":"authenticated"}', true);

-- 5. A viewer can read the profile.
select is((select count(*)::int from public.statement_import_profiles where household_id='00000000-0000-0000-0000-0000000a5a00'),
  1, 'a viewer can read household profiles');

-- 6. A viewer cannot insert a profile.
select throws_ok(
  $$ insert into public.statement_import_profiles (household_id,name,delimiter,date_format,decimal_separator,sign_convention,column_mapping)
     values ('00000000-0000-0000-0000-0000000a5a00','ViewerTry',',','YYYY-MM-DD','.','signed','{}') $$,
  '42501', null, 'a viewer cannot insert a profile');

-- 7. A viewer cannot update a profile (0 rows affected — invisible to update).
with updated as (
  update public.statement_import_profiles set name='hacked'
  where id='00000000-0000-0000-0000-0000000a5a20' returning 1)
select is((select count(*)::int from updated), 0, 'a viewer cannot update a profile');

-- ===== allocations: A acts =====
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000a5a1","role":"authenticated"}', true);

-- 8. A direct confirmed match write is blocked (guard).
select throws_ok(
  $$ insert into public.statement_transaction_matches (household_id,statement_line_id,transaction_id,account_id,allocated_amount,status)
     values ('00000000-0000-0000-0000-0000000a5a00','00000000-0000-0000-0000-0000000a5a11','00000000-0000-0000-0000-0000000a5a13','00000000-0000-0000-0000-0000000a5a01',60,'confirmed') $$,
  null, 'a direct confirmed allocation is rejected');

-- 9. A batch allocation across two transactions (60 + 40 = 100) succeeds.
select lives_ok(
  $$ select public.confirm_statement_allocations('00000000-0000-0000-0000-0000000a5a11',
       jsonb_build_array(
         jsonb_build_object('transaction_id','00000000-0000-0000-0000-0000000a5a13','allocated_amount',60),
         jsonb_build_object('transaction_id','00000000-0000-0000-0000-0000000a5a14','allocated_amount',40)),
       gen_random_uuid()) $$,
  'a balanced many-to-many allocation is confirmed');

-- 10. The fully-allocated line becomes matched with two confirmed allocations.
select is((select status from public.bank_statement_lines where id='00000000-0000-0000-0000-0000000a5a11'),
  'matched', 'a fully-allocated line is matched');
select is((select count(*)::int from public.statement_transaction_matches
     where statement_line_id='00000000-0000-0000-0000-0000000a5a11' and status='confirmed'),
  2, 'both allocations are confirmed');

-- 11. Over-allocation (60 + 50 = 110 > 100) is rejected atomically.
select throws_ok(
  $$ select public.confirm_statement_allocations('00000000-0000-0000-0000-0000000a5a11',
       jsonb_build_array(
         jsonb_build_object('transaction_id','00000000-0000-0000-0000-0000000a5a13','allocated_amount',60),
         jsonb_build_object('transaction_id','00000000-0000-0000-0000-0000000a5a14','allocated_amount',50)),
       gen_random_uuid()) $$,
  null, 'an over-allocation beyond the line amount is rejected');

select * from finish();
rollback;
