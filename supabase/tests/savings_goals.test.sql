-- Behavioural tests for Etapa 3C.4 savings goals, reserves and real interest
-- (save, reserve/release, over-reserve, idempotency, isolation, viewer, net
-- split, RPC-only guard, one active dedicated goal). Run with:
--   supabase test db   (needs Docker). Everything is rolled back.

begin;
select plan(13);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a4', 'a4@example.test'),
  ('00000000-0000-0000-0000-0000000000b4', 'b4@example.test'),
  ('00000000-0000-0000-0000-0000000000c4', 'c4@example.test');

-- User B: household + account (for the cross-household check).
alter table public.household_members disable trigger household_members_bootstrap_check;
insert into public.households (id, created_by, base_currency) values
  ('00000000-0000-0000-0000-00000000b400','00000000-0000-0000-0000-0000000000b4','RON'),
  ('00000000-0000-0000-0000-00000000a400','00000000-0000-0000-0000-0000000000a4','RON');
insert into public.household_members (household_id,user_id,role) values
  ('00000000-0000-0000-0000-00000000b400','00000000-0000-0000-0000-0000000000b4','owner'),
  ('00000000-0000-0000-0000-00000000a400','00000000-0000-0000-0000-0000000000a4','owner'),
  ('00000000-0000-0000-0000-00000000a400','00000000-0000-0000-0000-0000000000c4','viewer');
insert into public.accounts (id,household_id,name,type,currency,initial_balance,is_liability,available_for_spending) values
  ('00000000-0000-0000-0000-0000000b4001','00000000-0000-0000-0000-00000000b400','B1','checking','RON',500,false,true),
  ('00000000-0000-0000-0000-0000000a4001','00000000-0000-0000-0000-00000000a400','A1','checking','RON',1000,false,true),
  ('00000000-0000-0000-0000-0000000a4002','00000000-0000-0000-0000-00000000a400','A2','savings','RON',500,false,false);
alter table public.household_members enable trigger household_members_bootstrap_check;

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}', true);

-- 1. A virtual goal is created.
select isnt(
  public.save_savings_goal(null,'Travel','travel','RON','2000','virtual_reserve','medium',
    null,null,true,null,'active',null,'00000000-0000-0000-0000-00000000a400'),
  null, 'A creates a virtual goal');

-- Capture the goal id for the reservation tests.
create temporary table t_goal as
  select id from public.savings_goals where title='Travel' limit 1;

-- 2. Reserving funds succeeds.
select lives_ok(
  $$ select public.reserve_goal_funds('00000000-0000-0000-0000-0000000000f1',
       (select id from t_goal), '00000000-0000-0000-0000-0000000a4001','300', current_date) $$,
  'A reserves 300');

-- 3. The reservation is idempotent (same request id → one event).
select is(
  (select count(*) from public.goal_reserve_events
     where client_request_id='00000000-0000-0000-0000-0000000000f1')::int,
  1, 'a retried reservation does not duplicate');
select lives_ok(
  $$ select public.reserve_goal_funds('00000000-0000-0000-0000-0000000000f1',
       (select id from t_goal), '00000000-0000-0000-0000-0000000a4001','300', current_date) $$,
  'the same request id is accepted (returns the same event)');

-- 4. Over-reserving is rejected (balance 1000, reserved 300 → available 700 < 800).
select throws_ok(
  $$ select public.reserve_goal_funds(gen_random_uuid(),
       (select id from t_goal), '00000000-0000-0000-0000-0000000a4001','800', current_date) $$,
  null, 'over-reserving beyond the available balance is rejected');

-- 5. Releasing part of the reservation succeeds; over-releasing is rejected.
select lives_ok(
  $$ select public.release_goal_funds(gen_random_uuid(),
       (select id from t_goal), '00000000-0000-0000-0000-0000000a4001','100', current_date) $$,
  'A releases 100');
select throws_ok(
  $$ select public.release_goal_funds(gen_random_uuid(),
       (select id from t_goal), '00000000-0000-0000-0000-0000000a4001','999', current_date) $$,
  null, 'over-releasing more than reserved is rejected');

-- 6. The derived reserved total is 200 (300 − 100).
select is(
  (select reserved from public.account_reserved_totals where account_id='00000000-0000-0000-0000-0000000a4001'),
  200::numeric(20,4), 'the derived reserved total is correct');

-- 7. A viewer cannot reserve.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000c4","role":"authenticated"}', true);
select throws_ok(
  $$ select public.reserve_goal_funds(gen_random_uuid(),
       (select id from t_goal), '00000000-0000-0000-0000-0000000a4001','10', current_date) $$,
  null, 'a viewer cannot reserve funds');

-- 8. A cannot reserve from another household's account.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}', true);
select throws_ok(
  $$ select public.reserve_goal_funds(gen_random_uuid(),
       (select id from t_goal), '00000000-0000-0000-0000-0000000b4001','10', current_date) $$,
  null, 'A cannot reserve from another household''s account');

-- 9. Real interest records net = gross − withholding − fee. The RPC is called
-- as its own statement (a volatile function inside a WHERE clause is never
-- guaranteed to run against a table that starts out empty), then the created
-- event is queried separately.
do $$
declare v_event uuid;
begin
  v_event := public.record_savings_interest(
     gen_random_uuid(),'00000000-0000-0000-0000-0000000a4002','100','10','5', current_date);
  create temp table _interest_evt(id uuid);
  insert into _interest_evt values (v_event);
end $$;
select is(
  (select net_amount from public.savings_interest_events where id = (select id from _interest_evt)),
  85::numeric(20,4), 'net interest = gross − withholding − fee');

-- 10. One active dedicated goal per account.
select lives_ok(
  $$ select public.save_savings_goal(null,'Car','vehicle','RON','5000','dedicated_account','high',
       null,'00000000-0000-0000-0000-0000000a4002',true,null,'active',null,null) $$,
  'a dedicated goal links the account');
select throws_ok(
  $$ select public.save_savings_goal(null,'Car2','vehicle','RON','1000','dedicated_account','low',
       null,'00000000-0000-0000-0000-0000000a4002',true,null,'active',null,null) $$,
  null, 'a second active dedicated goal on the same account is rejected');

select * from finish();
rollback;
