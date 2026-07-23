-- Behavioural tests for Etapa 3C.3 debt contracts (save, rate history,
-- uniqueness, isolation, viewer, deterministic advance). Run with:
-- supabase test db (needs Docker). Everything is rolled back.

begin;
select plan(10);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'a33@example.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'b33@example.test'),
  ('00000000-0000-0000-0000-0000000000c1', 'c33@example.test');

set local role authenticated;

-- User B: household + loan (for the cross-household check).
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
insert into public.households (id, created_by, base_currency)
  values ('00000000-0000-0000-0000-00000000b100','00000000-0000-0000-0000-0000000000b1','RON');
insert into public.household_members (household_id,user_id,role)
  values ('00000000-0000-0000-0000-00000000b100','00000000-0000-0000-0000-0000000000b1','owner');
insert into public.accounts (id,household_id,name,type,currency,initial_balance)
  values ('00000000-0000-0000-0000-0000000b4000','00000000-0000-0000-0000-00000000b100','BLoan','loan','RON',-5000);

-- User A: household + loan.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
insert into public.households (id, created_by, base_currency)
  values ('00000000-0000-0000-0000-00000000a100','00000000-0000-0000-0000-0000000000a1','RON');
insert into public.household_members (household_id,user_id,role)
  values ('00000000-0000-0000-0000-00000000a100','00000000-0000-0000-0000-0000000000a1','owner');
insert into public.accounts (id,household_id,name,type,currency,initial_balance)
  values ('00000000-0000-0000-0000-0000000a4000','00000000-0000-0000-0000-00000000a100','Loan','loan','RON',-10000);

-- Add user C as a viewer of A's household (bypass the owner-only bootstrap
-- trigger just for this fixture; RLS still applies to C's own actions).
reset role;
alter table public.household_members disable trigger household_members_bootstrap_check;
insert into public.household_members (household_id,user_id,role)
  values ('00000000-0000-0000-0000-00000000a100','00000000-0000-0000-0000-0000000000c1','viewer');
alter table public.household_members enable trigger household_members_bootstrap_check;
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);

-- 1. Save a contract (annuity, monthly, 60 instalments).
select lives_ok(
  $$ select public.save_debt_contract(
       p_account_id => '00000000-0000-0000-0000-0000000a4000',
       p_original_principal => '12000', p_current_apr => '9.5', p_rate_type => 'fixed',
       p_amortization_method => 'annuity', p_payment_frequency => 'monthly',
       p_original_term_installments => 60, p_contract_start_date => '2026-01-15',
       p_first_payment_date => '2026-02-15', p_contract_status => 'complete') $$,
  'A saves a contract');

-- 2. The term is stored on debt_details.
select is(
  (select original_term_installments from public.debt_details where account_id='00000000-0000-0000-0000-0000000a4000'),
  60, 'the term is stored');

-- 3. The initial (contract) rate period was created.
select is(
  (select count(*) from public.debt_rate_periods r
     join public.debt_details d on d.id = r.debt_detail_id
     where d.account_id='00000000-0000-0000-0000-0000000a4000')::int,
  1, 'the contract rate period is created');

-- 4. A later variable-rate period can be added.
select lives_ok(
  $$ insert into public.debt_rate_periods (household_id, debt_detail_id, effective_from, annual_rate, source)
     select '00000000-0000-0000-0000-00000000a100', d.id, '2026-07-01', 10.25, 'lender_notice'
     from public.debt_details d where d.account_id='00000000-0000-0000-0000-0000000a4000' $$,
  'a variable rate period is added');

-- 5. A duplicate effective_from is rejected.
select throws_ok(
  $$ insert into public.debt_rate_periods (household_id, debt_detail_id, effective_from, annual_rate, source)
     select '00000000-0000-0000-0000-00000000a100', d.id, '2026-07-01', 11, 'manual'
     from public.debt_details d where d.account_id='00000000-0000-0000-0000-0000000a4000' $$,
  null, 'two rates with the same effective_from are rejected');

-- 6. A cannot save a contract on another household's loan.
select throws_ok(
  $$ select public.save_debt_contract(p_account_id => '00000000-0000-0000-0000-0000000b4000', p_current_apr => '5') $$,
  null, 'A cannot save a contract in another household');

-- 7. The new enums are accepted.
select lives_ok(
  $$ select public.save_debt_contract(p_account_id => '00000000-0000-0000-0000-0000000a4000',
       p_payment_frequency => 'quarterly', p_rate_type => 'zero_interest',
       p_amortization_method => 'equal_principal') $$,
  'quarterly frequency and zero_interest rate type are accepted');

-- 8. A viewer cannot save a contract.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select throws_ok(
  $$ select public.save_debt_contract(p_account_id => '00000000-0000-0000-0000-0000000a4000', p_current_apr => '7') $$,
  null, 'a viewer cannot save a contract');

-- 9/10. Deterministic advance for the new frequencies.
select is(public.advance_debt_due('2026-01-31','quarterly'), '2026-04-30'::date, 'quarterly advance clamps the day');
select is(public.advance_debt_due('2024-02-29','annually'), '2025-02-28'::date, 'annual advance clamps a leap day');

select * from finish();
rollback;
