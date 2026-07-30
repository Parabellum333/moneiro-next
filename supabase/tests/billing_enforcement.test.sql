-- Etapa 6A.3a — server-side enforcement of the Free/Pro limits (accounts,
-- budgets, recurring rules, goals, statement imports, receipt OCR) at the
-- authoritative data boundary (table triggers), reusing household_plan_
-- snapshot() from 20260730094607 — no duplicated status-mapping matrix here.
-- Run with: supabase test db (needs Docker). Everything is rolled back.
begin;
select plan(81);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1', 'enf-a@example.test'),
  ('00000000-0000-0000-0000-0000000000e2', 'enf-b@example.test'),
  ('00000000-0000-0000-0000-0000000000e3', 'enf-c@example.test'),
  ('00000000-0000-0000-0000-0000000000e4', 'enf-d@example.test'),
  ('00000000-0000-0000-0000-0000000000e5', 'enf-e@example.test'),
  ('00000000-0000-0000-0000-0000000000e6', 'enf-f@example.test'),
  ('00000000-0000-0000-0000-0000000000e7', 'enf-g@example.test'),
  ('00000000-0000-0000-0000-0000000000e8', 'enf-h@example.test');

-- HA1 = accounts primary cycle + status mapping. HA2 = accounts isolation.
-- HB1/HB2 = budgets. HR1/HR2 = recurring rules. HG1/HG2 = goals.
-- HI1 (Free) / HI2 (Pro) = statement imports. HO1 (Free) / HO2 (Pro) = receipts.
insert into public.households (id, created_by, base_currency) values
  ('00000000-0000-0000-0000-0000000ea001', '00000000-0000-0000-0000-0000000000e1', 'RON'),
  ('00000000-0000-0000-0000-0000000ea002', '00000000-0000-0000-0000-0000000000e2', 'RON'),
  ('00000000-0000-0000-0000-0000000eb001', '00000000-0000-0000-0000-0000000000e3', 'RON'),
  ('00000000-0000-0000-0000-0000000eb002', '00000000-0000-0000-0000-0000000000e3', 'RON'),
  ('00000000-0000-0000-0000-0000000ec001', '00000000-0000-0000-0000-0000000000e4', 'RON'),
  ('00000000-0000-0000-0000-0000000ec002', '00000000-0000-0000-0000-0000000000e4', 'RON'),
  ('00000000-0000-0000-0000-0000000ed001', '00000000-0000-0000-0000-0000000000e5', 'RON'),
  ('00000000-0000-0000-0000-0000000ed002', '00000000-0000-0000-0000-0000000000e5', 'RON'),
  ('00000000-0000-0000-0000-0000000ee001', '00000000-0000-0000-0000-0000000000e6', 'RON'),
  ('00000000-0000-0000-0000-0000000ee002', '00000000-0000-0000-0000-0000000000e6', 'RON'),
  ('00000000-0000-0000-0000-0000000ef001', '00000000-0000-0000-0000-0000000000e7', 'RON'),
  ('00000000-0000-0000-0000-0000000ef002', '00000000-0000-0000-0000-0000000000e8', 'RON');

alter table public.household_members disable trigger household_members_bootstrap_check;
insert into public.household_members (household_id, user_id, role) values
  ('00000000-0000-0000-0000-0000000ea001', '00000000-0000-0000-0000-0000000000e1', 'owner'),
  ('00000000-0000-0000-0000-0000000ea002', '00000000-0000-0000-0000-0000000000e2', 'owner'),
  ('00000000-0000-0000-0000-0000000eb001', '00000000-0000-0000-0000-0000000000e3', 'owner'),
  ('00000000-0000-0000-0000-0000000eb002', '00000000-0000-0000-0000-0000000000e3', 'owner'),
  ('00000000-0000-0000-0000-0000000ec001', '00000000-0000-0000-0000-0000000000e4', 'owner'),
  ('00000000-0000-0000-0000-0000000ec002', '00000000-0000-0000-0000-0000000000e4', 'owner'),
  ('00000000-0000-0000-0000-0000000ed001', '00000000-0000-0000-0000-0000000000e5', 'owner'),
  ('00000000-0000-0000-0000-0000000ed002', '00000000-0000-0000-0000-0000000000e5', 'owner'),
  ('00000000-0000-0000-0000-0000000ee001', '00000000-0000-0000-0000-0000000000e6', 'owner'),
  ('00000000-0000-0000-0000-0000000ee002', '00000000-0000-0000-0000-0000000000e6', 'owner'),
  ('00000000-0000-0000-0000-0000000ef001', '00000000-0000-0000-0000-0000000000e7', 'owner'),
  ('00000000-0000-0000-0000-0000000ef002', '00000000-0000-0000-0000-0000000000e8', 'owner');
alter table public.household_members enable trigger household_members_bootstrap_check;

-- HI2 and HO2 are Pro from the start (isolation-with-Pro doubles as the "Pro
-- allowed over Free limit" proof for those two entities).
insert into public.billing_customers (household_id, ls_customer_id) values
  ('00000000-0000-0000-0000-0000000ee002', 'test-pro-i2'),
  ('00000000-0000-0000-0000-0000000ef002', 'test-pro-o2');
insert into public.subscriptions (household_id, ls_customer_id, ls_subscription_id, variant_id, status, provider_updated_at) values
  ('00000000-0000-0000-0000-0000000ee002', 'test-pro-i2', 'test-pro-i2-sub', 'variant-monthly', 'active', now()),
  ('00000000-0000-0000-0000-0000000ef002', 'test-pro-o2', 'test-pro-o2-sub', 'variant-monthly', 'active', now());

set local role authenticated;

-- ============================================================================
-- ACCOUNTS (household ea001, owner e1) — full cycle including status mapping.
-- ============================================================================
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}', true);

select lives_ok($$
  insert into public.accounts (id, household_id, name, type, currency) values
    ('00000000-0000-0000-0000-00000acc0e01', '00000000-0000-0000-0000-0000000ea001', 'Acc1', 'cash', 'RON'),
    ('00000000-0000-0000-0000-00000acc0e02', '00000000-0000-0000-0000-0000000ea001', 'Acc2', 'cash', 'RON')
$$, 'Free, under the accounts limit (2 of 3): allowed');

select lives_ok($$
  insert into public.accounts (id, household_id, name, type, currency)
  values ('00000000-0000-0000-0000-00000acc0e03', '00000000-0000-0000-0000-0000000ea001', 'Acc3', 'cash', 'RON')
$$, 'exactly the last Free slot (3rd account): allowed');

select throws_ok($$
  insert into public.accounts (id, household_id, name, type, currency)
  values ('00000000-0000-0000-0000-00000acc0e04', '00000000-0000-0000-0000-0000000ea001', 'Acc4', 'cash', 'RON')
$$, 'MN001', null, 'the 4th active account on Free is rejected');

select is(
  (select count(*)::int from public.accounts where household_id = '00000000-0000-0000-0000-0000000ea001' and is_archived = false),
  3, 'the rejected 4th account was not created (still exactly 3 active)');

select lives_ok($$
  update public.accounts set is_archived = true where id = '00000000-0000-0000-0000-00000acc0e01'
$$, 'archiving an active account is always allowed');

select is(
  (select count(*)::int from public.accounts where household_id = '00000000-0000-0000-0000-0000000ea001' and is_archived = false),
  2, 'an archived account is not counted as active');

select lives_ok($$
  insert into public.accounts (id, household_id, name, type, currency)
  values ('00000000-0000-0000-0000-00000acc0e05', '00000000-0000-0000-0000-0000000ea001', 'Acc5', 'cash', 'RON')
$$, 'a new account is allowed again now that archiving freed a slot (back to exactly 3 active)');

select throws_ok($$
  update public.accounts set is_archived = false where id = '00000000-0000-0000-0000-00000acc0e01'
$$, 'MN001', null, 'reactivating the archived account is rejected while already at the limit (3 active)');

select lives_ok($$
  update public.accounts set name = 'Renamed while over/at limit' where id = '00000000-0000-0000-0000-00000acc0e02'
$$, 'editing an already-active account stays allowed even while the household is at the Free limit');

-- Household isolation: ea002 is unaffected by ea001's exhausted quota.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000e2","role":"authenticated"}', true);
select lives_ok($$
  insert into public.accounts (id, household_id, name, type, currency) values
    ('00000000-0000-0000-0000-00000acc0e11', '00000000-0000-0000-0000-0000000ea002', 'B1', 'cash', 'RON'),
    ('00000000-0000-0000-0000-00000acc0e12', '00000000-0000-0000-0000-0000000ea002', 'B2', 'cash', 'RON'),
    ('00000000-0000-0000-0000-00000acc0e13', '00000000-0000-0000-0000-0000000ea002', 'B3', 'cash', 'RON')
$$, 'household B is completely unaffected by household A''s exhausted quota (its own 3 accounts succeed)');

-- Upgrade ea001 to Pro: unlimited accounts.
reset role;
insert into public.billing_customers (household_id, ls_customer_id)
  values ('00000000-0000-0000-0000-0000000ea001', 'test-pro-a1');
insert into public.subscriptions (household_id, ls_customer_id, ls_subscription_id, variant_id, status, provider_updated_at)
  values ('00000000-0000-0000-0000-0000000ea001', 'test-pro-a1', 'test-pro-a1-sub', 'variant-monthly', 'active', now());
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}', true);

select lives_ok($$
  insert into public.accounts (id, household_id, name, type, currency) values
    ('00000000-0000-0000-0000-00000acc0e06', '00000000-0000-0000-0000-0000000ea001', 'Acc6', 'cash', 'RON'),
    ('00000000-0000-0000-0000-00000acc0e07', '00000000-0000-0000-0000-0000000ea001', 'Acc7', 'cash', 'RON')
$$, 'Pro (active): unlimited accounts, well past the old Free limit');

select lives_ok($$
  update public.accounts set is_archived = false where id = '00000000-0000-0000-0000-00000acc0e01'
$$, 'the previously-rejected reactivation now succeeds under Pro');

-- Status mapping, exercised through the real trigger (not just the RPC).
reset role;
update public.subscriptions set status = 'unpaid', provider_updated_at = now()
  where ls_subscription_id = 'test-pro-a1-sub';
set local role authenticated;
select throws_ok($$
  insert into public.accounts (id, household_id, name, type, currency)
  values ('00000000-0000-0000-0000-00000acc0e08', '00000000-0000-0000-0000-0000000ea001', 'Acc8', 'cash', 'RON')
$$, 'MN001', null, 'unpaid status enforces Free limits (already at/over 3 active)');

reset role;
update public.subscriptions set status = 'past_due', provider_updated_at = now()
  where ls_subscription_id = 'test-pro-a1-sub';
set local role authenticated;
select lives_ok($$
  insert into public.accounts (id, household_id, name, type, currency)
  values ('00000000-0000-0000-0000-00000acc0e09', '00000000-0000-0000-0000-0000000ea001', 'Acc9', 'cash', 'RON')
$$, 'past_due keeps Pro limits (6A.2 decision 6)');

reset role;
update public.subscriptions set status = 'cancelled', ends_at = now() - interval '1 day', provider_updated_at = now()
  where ls_subscription_id = 'test-pro-a1-sub';
set local role authenticated;
select throws_ok($$
  insert into public.accounts (id, household_id, name, type, currency)
  values ('00000000-0000-0000-0000-00000acc0e10', '00000000-0000-0000-0000-0000000ea001', 'Acc10', 'cash', 'RON')
$$, 'MN001', null, 'cancelled past ends_at enforces Free limits');

reset role;
update public.subscriptions
  set status = 'active', ends_at = null,
      access_revoked_at = now(), access_revoked_reason = 'refund', provider_updated_at = now()
  where ls_subscription_id = 'test-pro-a1-sub';
set local role authenticated;
select throws_ok($$
  insert into public.accounts (id, household_id, name, type, currency)
  values ('00000000-0000-0000-0000-00000acc0e14', '00000000-0000-0000-0000-0000000ea001', 'Acc14', 'cash', 'RON')
$$, 'MN001', null, 'access_revoked_at (refund) forces Free even though status is active');

-- Direct write path (no RPC involved at all) is what every account test above
-- already used; create_account_with_debt() is the atomic-RPC path — prove it
-- hits the identical trigger by exhausting household B (currently 3 active).
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000e2","role":"authenticated"}', true);
select throws_ok($$
  select public.create_account_with_debt(
    '00000000-0000-0000-0000-0000000ea002', 'Card', 'card', 'RON', '100')
$$, 'MN001', null, 'create_account_with_debt() is gated by the identical accounts trigger, not only the direct-insert path');

-- ============================================================================
-- BUDGETS (household eb001, owner e3) — status = 'active'/'archived'.
-- ============================================================================
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000e3","role":"authenticated"}', true);

select lives_ok($$
  insert into public.budget_periods (id, household_id, month, currency) values
    ('00000000-0000-0000-0000-00000b0d0e01', '00000000-0000-0000-0000-0000000eb001', '2026-01-01', 'RON'),
    ('00000000-0000-0000-0000-00000b0d0e02', '00000000-0000-0000-0000-0000000eb001', '2026-02-01', 'RON'),
    ('00000000-0000-0000-0000-00000b0d0e03', '00000000-0000-0000-0000-0000000eb001', '2026-03-01', 'RON'),
    ('00000000-0000-0000-0000-00000b0d0e04', '00000000-0000-0000-0000-0000000eb001', '2026-04-01', 'RON')
$$, 'Free, under and at the budgets limit (4 of 5): allowed');

select lives_ok($$
  insert into public.budget_periods (id, household_id, month, currency)
  values ('00000000-0000-0000-0000-00000b0d0e05', '00000000-0000-0000-0000-0000000eb001', '2026-05-01', 'RON')
$$, 'exactly the last Free slot (5th budget): allowed');

select throws_ok($$
  insert into public.budget_periods (id, household_id, month, currency)
  values ('00000000-0000-0000-0000-00000b0d0e06', '00000000-0000-0000-0000-0000000eb001', '2026-06-01', 'RON')
$$, 'MN001', null, 'the 6th active budget on Free is rejected');

select lives_ok($$
  update public.budget_periods set status = 'archived' where id = '00000000-0000-0000-0000-00000b0d0e01'
$$, 'archiving a budget is always allowed');
select is(
  (select count(*)::int from public.budget_periods where household_id = '00000000-0000-0000-0000-0000000eb001' and status = 'active'),
  4, 'an archived budget is not counted as active');
select lives_ok($$
  insert into public.budget_periods (id, household_id, month, currency)
  values ('00000000-0000-0000-0000-00000b0d0e12', '00000000-0000-0000-0000-0000000eb001', '2026-07-01', 'RON')
$$, 'a new budget refills the freed slot (back to exactly 5 active)');
select throws_ok($$
  update public.budget_periods set status = 'active' where id = '00000000-0000-0000-0000-00000b0d0e01'
$$, 'MN001', null, 'reactivating an archived budget is rejected while already at the limit');
select lives_ok($$
  update public.budget_periods set currency = currency where id = '00000000-0000-0000-0000-00000b0d0e02'
$$, 'editing an already-active budget stays allowed at the limit');

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000e3","role":"authenticated"}', true);
select lives_ok($$
  insert into public.budget_periods (id, household_id, month, currency)
  values ('00000000-0000-0000-0000-00000b0d0e11', '00000000-0000-0000-0000-0000000eb002', '2026-01-01', 'RON')
$$, 'a second household (same owner) is completely unaffected by the first household''s exhausted budget quota');

reset role;
insert into public.billing_customers (household_id, ls_customer_id) values ('00000000-0000-0000-0000-0000000eb001', 'test-pro-b1');
insert into public.subscriptions (household_id, ls_customer_id, ls_subscription_id, variant_id, status, provider_updated_at)
  values ('00000000-0000-0000-0000-0000000eb001', 'test-pro-b1', 'test-pro-b1-sub', 'variant-monthly', 'active', now());
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000e3","role":"authenticated"}', true);
select lives_ok($$
  insert into public.budget_periods (id, household_id, month, currency)
  values ('00000000-0000-0000-0000-00000b0d0e07', '00000000-0000-0000-0000-0000000eb001', '2026-06-01', 'RON')
$$, 'Pro: unlimited budgets, past the old Free limit');

-- ============================================================================
-- RECURRING RULES (household ec001, owner e4) — needs a real account+category.
-- ============================================================================
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000e4","role":"authenticated"}', true);
insert into public.accounts (id, household_id, name, type, currency)
  values ('00000000-0000-0000-0000-00000cacce01', '00000000-0000-0000-0000-0000000ec001', 'RAcc', 'cash', 'RON');
insert into public.categories (id, household_id, key, kind, is_default)
  values ('00000000-0000-0000-0000-00000ccade01', '00000000-0000-0000-0000-0000000ec001', 'groceries', 'expense', true);

select lives_ok($$
  insert into public.recurring_rules (id, household_id, kind, account_id, category_id, amount, currency, frequency, start_date, next_due_date) values
    ('00000000-0000-0000-0000-00000cc010e1', '00000000-0000-0000-0000-0000000ec001', 'expense', '00000000-0000-0000-0000-00000cacce01', '00000000-0000-0000-0000-00000ccade01', 10, 'RON', 'monthly', '2026-01-01', '2026-02-01'),
    ('00000000-0000-0000-0000-00000cc010e2', '00000000-0000-0000-0000-0000000ec001', 'expense', '00000000-0000-0000-0000-00000cacce01', '00000000-0000-0000-0000-00000ccade01', 10, 'RON', 'monthly', '2026-01-01', '2026-02-01'),
    ('00000000-0000-0000-0000-00000cc010e3', '00000000-0000-0000-0000-0000000ec001', 'expense', '00000000-0000-0000-0000-00000cacce01', '00000000-0000-0000-0000-00000ccade01', 10, 'RON', 'monthly', '2026-01-01', '2026-02-01'),
    ('00000000-0000-0000-0000-00000cc010e4', '00000000-0000-0000-0000-0000000ec001', 'expense', '00000000-0000-0000-0000-00000cacce01', '00000000-0000-0000-0000-00000ccade01', 10, 'RON', 'monthly', '2026-01-01', '2026-02-01')
$$, 'Free, under and at the recurring-rules limit (4 of 5): allowed');
select lives_ok($$
  insert into public.recurring_rules (id, household_id, kind, account_id, category_id, amount, currency, frequency, start_date, next_due_date)
  values ('00000000-0000-0000-0000-00000cc010e5', '00000000-0000-0000-0000-0000000ec001', 'expense', '00000000-0000-0000-0000-00000cacce01', '00000000-0000-0000-0000-00000ccade01', 10, 'RON', 'monthly', '2026-01-01', '2026-02-01')
$$, 'exactly the last Free slot (5th rule): allowed');
select throws_ok($$
  insert into public.recurring_rules (id, household_id, kind, account_id, category_id, amount, currency, frequency, start_date, next_due_date)
  values ('00000000-0000-0000-0000-00000cc010e6', '00000000-0000-0000-0000-0000000ec001', 'expense', '00000000-0000-0000-0000-00000cacce01', '00000000-0000-0000-0000-00000ccade01', 10, 'RON', 'monthly', '2026-01-01', '2026-02-01')
$$, 'MN001', null, 'the 6th active rule on Free is rejected');
select lives_ok($$
  update public.recurring_rules set status = 'archived' where id = '00000000-0000-0000-0000-00000cc010e1'
$$, 'archiving a rule is always allowed');
select is(
  (select count(*)::int from public.recurring_rules where household_id = '00000000-0000-0000-0000-0000000ec001' and status = 'active'),
  4, 'an archived rule is not counted as active');
select lives_ok($$
  insert into public.recurring_rules (id, household_id, kind, account_id, category_id, amount, currency, frequency, start_date, next_due_date)
  values ('00000000-0000-0000-0000-00000cc010e9', '00000000-0000-0000-0000-0000000ec001', 'expense', '00000000-0000-0000-0000-00000cacce01', '00000000-0000-0000-0000-00000ccade01', 10, 'RON', 'monthly', '2026-01-01', '2026-02-01')
$$, 'a new rule refills the freed slot (back to exactly 5 active)');
select throws_ok($$
  update public.recurring_rules set status = 'active' where id = '00000000-0000-0000-0000-00000cc010e1'
$$, 'MN001', null, 'reactivating an archived rule is rejected while already at the limit');
select lives_ok($$
  update public.recurring_rules set status = 'suspended' where id = '00000000-0000-0000-0000-00000cc010e2'
$$, 'suspending (deactivating) an active rule is always allowed');

select lives_ok($$
  insert into public.accounts (id, household_id, name, type, currency)
  values ('00000000-0000-0000-0000-00000cacce02', '00000000-0000-0000-0000-0000000ec002', 'RAcc2', 'cash', 'RON')
$$, 'a second household is set up independently (isolation check follows)');
insert into public.categories (id, household_id, key, kind, is_default)
  values ('00000000-0000-0000-0000-00000ccade02', '00000000-0000-0000-0000-0000000ec002', 'groceries', 'expense', true);
select lives_ok($$
  insert into public.recurring_rules (id, household_id, kind, account_id, category_id, amount, currency, frequency, start_date, next_due_date)
  values ('00000000-0000-0000-0000-00000cc010e7', '00000000-0000-0000-0000-0000000ec002', 'expense', '00000000-0000-0000-0000-00000cacce02', '00000000-0000-0000-0000-00000ccade02', 10, 'RON', 'monthly', '2026-01-01', '2026-02-01')
$$, 'the second household is unaffected by the first household''s exhausted quota');

reset role;
insert into public.billing_customers (household_id, ls_customer_id) values ('00000000-0000-0000-0000-0000000ec001', 'test-pro-r1');
insert into public.subscriptions (household_id, ls_customer_id, ls_subscription_id, variant_id, status, provider_updated_at)
  values ('00000000-0000-0000-0000-0000000ec001', 'test-pro-r1', 'test-pro-r1-sub', 'variant-monthly', 'active', now());
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000e4","role":"authenticated"}', true);
select lives_ok($$
  insert into public.recurring_rules (id, household_id, kind, account_id, category_id, amount, currency, frequency, start_date, next_due_date)
  values ('00000000-0000-0000-0000-00000cc010e8', '00000000-0000-0000-0000-0000000ec001', 'expense', '00000000-0000-0000-0000-00000cacce01', '00000000-0000-0000-0000-00000ccade01', 10, 'RON', 'monthly', '2026-01-01', '2026-02-01')
$$, 'Pro: unlimited recurring rules, past the old Free limit');

-- ============================================================================
-- GOALS (household ed001, owner e5) — status = 'active'/'paused'/'completed'/'archived'.
-- ============================================================================
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000e5","role":"authenticated"}', true);

select lives_ok($$
  insert into public.savings_goals (id, household_id, title, goal_type, currency, target_amount, funding_mode) values
    ('00000000-0000-0000-0000-00000d0a10e1', '00000000-0000-0000-0000-0000000ed001', 'G1', 'other', 'RON', 1000, 'virtual_reserve'),
    ('00000000-0000-0000-0000-00000d0a10e2', '00000000-0000-0000-0000-0000000ed001', 'G2', 'other', 'RON', 1000, 'virtual_reserve')
$$, 'Free, under the goals limit (2 of 3): allowed');
select lives_ok($$
  insert into public.savings_goals (id, household_id, title, goal_type, currency, target_amount, funding_mode)
  values ('00000000-0000-0000-0000-00000d0a10e3', '00000000-0000-0000-0000-0000000ed001', 'G3', 'other', 'RON', 1000, 'virtual_reserve')
$$, 'exactly the last Free slot (3rd goal): allowed');
select throws_ok($$
  insert into public.savings_goals (id, household_id, title, goal_type, currency, target_amount, funding_mode)
  values ('00000000-0000-0000-0000-00000d0a10e4', '00000000-0000-0000-0000-0000000ed001', 'G4', 'other', 'RON', 1000, 'virtual_reserve')
$$, 'MN001', null, 'the 4th active goal on Free is rejected');
select lives_ok($$
  update public.savings_goals set status = 'completed' where id = '00000000-0000-0000-0000-00000d0a10e1'
$$, 'finalizing (completing) a goal is always allowed');
select is(
  (select count(*)::int from public.savings_goals where household_id = '00000000-0000-0000-0000-0000000ed001' and status = 'active'),
  2, 'a completed goal is not counted as active');
select lives_ok($$
  insert into public.savings_goals (id, household_id, title, goal_type, currency, target_amount, funding_mode)
  values ('00000000-0000-0000-0000-00000d0a10e9', '00000000-0000-0000-0000-0000000ed001', 'G9', 'other', 'RON', 1000, 'virtual_reserve')
$$, 'a new goal refills the freed slot (back to exactly 3 active)');
select throws_ok($$
  update public.savings_goals set status = 'active' where id = '00000000-0000-0000-0000-00000d0a10e1'
$$, 'MN001', null, 'reactivating a completed goal is rejected while already at the limit');
select lives_ok($$
  update public.savings_goals set status = 'paused' where id = '00000000-0000-0000-0000-00000d0a10e2'
$$, 'pausing an active goal is always allowed');
select lives_ok($$
  update public.savings_goals set note = 'edited while at/over limit' where id = '00000000-0000-0000-0000-00000d0a10e3'
$$, 'editing an already-active goal stays allowed at the limit');

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000e5","role":"authenticated"}', true);
select lives_ok($$
  insert into public.savings_goals (id, household_id, title, goal_type, currency, target_amount, funding_mode)
  values ('00000000-0000-0000-0000-00000d0a10e5', '00000000-0000-0000-0000-0000000ed002', 'G5', 'other', 'RON', 1000, 'virtual_reserve')
$$, 'a second household (same owner) is unaffected by the first household''s exhausted goal quota');

reset role;
insert into public.billing_customers (household_id, ls_customer_id) values ('00000000-0000-0000-0000-0000000ed001', 'test-pro-g1');
insert into public.subscriptions (household_id, ls_customer_id, ls_subscription_id, variant_id, status, provider_updated_at)
  values ('00000000-0000-0000-0000-0000000ed001', 'test-pro-g1', 'test-pro-g1-sub', 'variant-monthly', 'active', now());
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000e5","role":"authenticated"}', true);
select lives_ok($$
  insert into public.savings_goals (id, household_id, title, goal_type, currency, target_amount, funding_mode)
  values ('00000000-0000-0000-0000-00000d0a10e6', '00000000-0000-0000-0000-0000000ed001', 'G6', 'other', 'RON', 1000, 'virtual_reserve')
$$, 'Pro: unlimited goals, past the old Free limit');

-- ============================================================================
-- STATEMENT IMPORTS (household ee001 Free, ee002 Pro) — 1/UTC-month, via the
-- real create_account_reconciliation()/complete_account_reconciliation() RPCs.
-- ============================================================================
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000e6","role":"authenticated"}', true);
insert into public.accounts (id, household_id, name, type, currency)
  values ('00000000-0000-0000-0000-00000eacc0e1', '00000000-0000-0000-0000-0000000ee001', 'IAcc', 'cash', 'RON');
insert into public.bank_statement_imports (id, household_id, account_id, currency, format, file_hash, imported_by, client_request_id)
  values ('00000000-0000-0000-0000-0000abcd0e01', '00000000-0000-0000-0000-0000000ee001', '00000000-0000-0000-0000-00000eacc0e1', 'RON', 'csv', 'hash-e01', '00000000-0000-0000-0000-0000000000e6', '00000000-0000-0000-0000-0000000c0e01');

select lives_ok($$
  select public.create_account_reconciliation(
    '00000000-0000-0000-0000-000000ac0e01', '00000000-0000-0000-0000-00000eacc0e1', '0', '0',
    null, null, '00000000-0000-0000-0000-0000abcd0e01', null)
$$, 'creating a draft reconciliation moves the import to reviewed');
select lives_ok($$
  select public.complete_account_reconciliation(
    (select id from public.account_reconciliations where client_request_id = '00000000-0000-0000-0000-000000ac0e01'))
$$, 'the 1st successful commit for this UTC month (exactly the Free limit): allowed');
select is(
  (select status from public.bank_statement_imports where id = '00000000-0000-0000-0000-0000abcd0e01'),
  'committed', 'the import is now committed');
select isnt(
  (select committed_at from public.bank_statement_imports where id = '00000000-0000-0000-0000-0000abcd0e01'),
  null, 'committed_at was stamped');

-- Idempotency: re-driving the same already-committed import through the
-- lifecycle again (recompleting an already-'completed' reconciliation) is a
-- documented no-op (F3 hotfix) and must not consume a second unit.
select lives_ok($$
  select public.complete_account_reconciliation(
    (select id from public.account_reconciliations where client_request_id = '00000000-0000-0000-0000-000000ac0e01'))
$$, 're-completing the same reconciliation is idempotent (no-op)');

-- A 2nd distinct import this month is rejected (limit already used).
insert into public.bank_statement_imports (id, household_id, account_id, currency, format, file_hash, imported_by, client_request_id)
  values ('00000000-0000-0000-0000-0000abcd0e02', '00000000-0000-0000-0000-0000000ee001', '00000000-0000-0000-0000-00000eacc0e1', 'RON', 'csv', 'hash-e02', '00000000-0000-0000-0000-0000000000e6', '00000000-0000-0000-0000-0000000c0e02');
select lives_ok($$
  select public.create_account_reconciliation(
    '00000000-0000-0000-0000-000000ac0e02', '00000000-0000-0000-0000-00000eacc0e1', '0', '0',
    null, null, '00000000-0000-0000-0000-0000abcd0e02', null)
$$, 'a 2nd draft reconciliation may still be created (only the commit is gated)');
select throws_ok($$
  select public.complete_account_reconciliation(
    (select id from public.account_reconciliations where client_request_id = '00000000-0000-0000-0000-000000ac0e02'))
$$, 'MN001', null, 'completing (committing) a 2nd import this UTC month is rejected on Free');
select is(
  (select status from public.bank_statement_imports where id = '00000000-0000-0000-0000-0000abcd0e02'),
  'reviewed', 'the rejected import was NOT committed (a failed attempt never consumes)');
select is(
  (select committed_at from public.bank_statement_imports where id = '00000000-0000-0000-0000-0000abcd0e02'),
  null, 'the rejected import has no committed_at');

-- Direct table UPDATE (no RPC at all) hits the identical trigger.
select throws_ok($$
  update public.bank_statement_imports set status = 'committed' where id = '00000000-0000-0000-0000-0000abcd0e02'
$$, 'MN001', null, 'a direct table UPDATE attempting to commit a 2nd import is rejected identically (no RPC bypass)');

-- UTC rollover: backdate the first import's committed_at into a previous
-- month (fixture only — the trigger itself always stamps now()).
reset role;
alter table public.bank_statement_imports disable trigger bank_statement_imports_enforce_monthly_limit;
update public.bank_statement_imports
  set committed_at = date_trunc('month', timezone('utc', now())) - interval '1 month' + interval '3 days'
  where id = '00000000-0000-0000-0000-0000abcd0e01';
alter table public.bank_statement_imports enable trigger bank_statement_imports_enforce_monthly_limit;
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000e6","role":"authenticated"}', true);
select lives_ok($$
  select public.complete_account_reconciliation(
    (select id from public.account_reconciliations where client_request_id = '00000000-0000-0000-0000-000000ac0e02'))
$$, 'once the only prior commit rolls into a previous UTC month, this month''s quota is fresh again');

-- Isolation + Pro (household ee002, already Pro from setup).
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000e6","role":"authenticated"}', true);
insert into public.accounts (id, household_id, name, type, currency)
  values ('00000000-0000-0000-0000-00000eacc0e2', '00000000-0000-0000-0000-0000000ee002', 'IAcc2', 'cash', 'RON');
insert into public.bank_statement_imports (id, household_id, account_id, currency, format, file_hash, imported_by, client_request_id) values
  ('00000000-0000-0000-0000-0000abcd0e03', '00000000-0000-0000-0000-0000000ee002', '00000000-0000-0000-0000-00000eacc0e2', 'RON', 'csv', 'hash-e03', '00000000-0000-0000-0000-0000000000e6', '00000000-0000-0000-0000-0000000c0e03'),
  ('00000000-0000-0000-0000-0000abcd0e04', '00000000-0000-0000-0000-0000000ee002', '00000000-0000-0000-0000-00000eacc0e2', 'RON', 'csv', 'hash-e04', '00000000-0000-0000-0000-0000000000e6', '00000000-0000-0000-0000-0000000c0e04');
select lives_ok($$
  select public.create_account_reconciliation('00000000-0000-0000-0000-000000ac0e03', '00000000-0000-0000-0000-00000eacc0e2', '0', '0', null, null, '00000000-0000-0000-0000-0000abcd0e03', null)
$$, 'Pro household: first import commit');
select lives_ok($$
  select public.complete_account_reconciliation((select id from public.account_reconciliations where client_request_id = '00000000-0000-0000-0000-000000ac0e03'))
$$, 'Pro household: first commit succeeds');
select lives_ok($$
  select public.create_account_reconciliation('00000000-0000-0000-0000-000000ac0e04', '00000000-0000-0000-0000-00000eacc0e2', '0', '0', null, null, '00000000-0000-0000-0000-0000abcd0e04', null)
$$, 'Pro household: second import commit');
select lives_ok($$
  select public.complete_account_reconciliation((select id from public.account_reconciliations where client_request_id = '00000000-0000-0000-0000-000000ac0e04'))
$$, 'Pro: a 2nd commit in the same UTC month succeeds (unlimited)');
select is(
  (select count(*)::int from public.bank_statement_imports where household_id = '00000000-0000-0000-0000-0000000ee001' and status = 'committed'
     and committed_at >= date_trunc('month', timezone('utc', now()))),
  1, 'household ee001''s current-month count is unaffected by ee002''s commits (isolation)');

-- ============================================================================
-- RECEIPT OCR (household ef001 Free, ef002 Pro) — 10/UTC-month, via the real
-- record_receipt_expense() RPC.
-- ============================================================================
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000e7","role":"authenticated"}', true);
insert into public.accounts (id, household_id, name, type, currency)
  values ('00000000-0000-0000-0000-000000acc0e1', '00000000-0000-0000-0000-0000000ef001', 'OAcc', 'cash', 'RON');

-- A failed attempt (nonexistent account) never reaches the receipts table at
-- all, so it cannot consume any quota.
select throws_ok($$
  select public.record_receipt_expense(
    '00000000-0000-0000-0000-0000000fa001', '00000000-0000-0000-0000-00000000009a', null, 'cleared', null, 'Shop', null,
    '2026-07-20', 'RON', '10.00', null, null, null, null, '10.00', 2, null, null, null, null, null, null, null, null, null, null,
    repeat('a', 64), 'fp-fail-1', 'ro', false, '[]'::jsonb)
$$, null, null, 'a receipt attempt against a nonexistent account fails before any write');
select is(
  (select count(*)::int from public.receipts where household_id = '00000000-0000-0000-0000-0000000ef001'),
  0, 'the failed attempt consumed nothing');

-- 10 successful receipts (exactly the Free limit).
select lives_ok($$
  select public.record_receipt_expense(
    ('00000000-0000-0000-0000-0000000fb' || lpad(g::text, 3, '0'))::uuid, '00000000-0000-0000-0000-000000acc0e1', null, 'cleared', null, 'Shop', null,
    '2026-07-20', 'RON', '10.00', null, null, null, null, '10.00', 2, null, null, null, null, null, null, null, null, null, null,
    lpad(to_hex(g), 64, '0'), 'fp-ok-' || lpad(g::text, 6, '0'), 'ro', false, '[]'::jsonb)
  from generate_series(1, 10) g
$$, '10 successful receipts (exactly the Free monthly limit): all allowed');
select is(
  (select count(*)::int from public.receipts where household_id = '00000000-0000-0000-0000-0000000ef001'),
  10, 'exactly 10 receipts were recorded');

select throws_ok($$
  select public.record_receipt_expense(
    '00000000-0000-0000-0000-0000000fc001', '00000000-0000-0000-0000-000000acc0e1', null, 'cleared', null, 'Shop', null,
    '2026-07-20', 'RON', '10.00', null, null, null, null, '10.00', 2, null, null, null, null, null, null, null, null, null, null,
    repeat('b', 64), 'fp-eleventh', 'ro', false, '[]'::jsonb)
$$, 'MN001', null, 'the 11th receipt this UTC month on Free is rejected');
select is(
  (select count(*)::int from public.receipts where household_id = '00000000-0000-0000-0000-0000000ef001'),
  10, 'the rejected 11th receipt was not created');

-- Idempotency: retrying the SAME client_request_id as receipt #1 returns the
-- existing receipt and does not create an 11th row (even though the account
-- is already at the limit).
select lives_ok($$
  select public.record_receipt_expense(
    '00000000-0000-0000-0000-0000000fb001', '00000000-0000-0000-0000-000000acc0e1', null, 'cleared', null, 'Shop', null,
    '2026-07-20', 'RON', '10.00', null, null, null, null, '10.00', 2, null, null, null, null, null, null, null, null, null, null,
    lpad(to_hex(1), 64, '0'), 'fp-ok-' || lpad('1', 6, '0'), 'ro', false, '[]'::jsonb)
$$, 'retrying the same client_request_id is idempotent, even while already at the monthly limit');
select is(
  (select count(*)::int from public.receipts where household_id = '00000000-0000-0000-0000-0000000ef001'),
  10, 'the idempotent retry did not create an 11th row');

-- UTC rollover: backdate one receipt into a previous month.
reset role;
alter table public.receipts disable trigger receipts_enforce_ocr_limit;
update public.receipts
  set created_at = date_trunc('month', timezone('utc', now())) - interval '1 month' + interval '3 days'
  where client_request_id = '00000000-0000-0000-0000-0000000fb001';
alter table public.receipts enable trigger receipts_enforce_ocr_limit;
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000e7","role":"authenticated"}', true);
select lives_ok($$
  select public.record_receipt_expense(
    '00000000-0000-0000-0000-0000000fd001', '00000000-0000-0000-0000-000000acc0e1', null, 'cleared', null, 'Shop', null,
    '2026-07-20', 'RON', '10.00', null, null, null, null, '10.00', 2, null, null, null, null, null, null, null, null, null, null,
    repeat('c', 64), 'fp-rollover', 'ro', false, '[]'::jsonb)
$$, 'once one of the 10 rolls into a previous UTC month, a new one this month is allowed again');

-- Pro household (ef002, Pro from setup): well past 10 in one month.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000e8","role":"authenticated"}', true);
insert into public.accounts (id, household_id, name, type, currency)
  values ('00000000-0000-0000-0000-000000acc0e2', '00000000-0000-0000-0000-0000000ef002', 'OAcc2', 'cash', 'RON');
select lives_ok($$
  select public.record_receipt_expense(
    ('00000000-0000-0000-0000-0000000fe' || lpad(g::text, 3, '0'))::uuid, '00000000-0000-0000-0000-000000acc0e2', null, 'cleared', null, 'Shop', null,
    '2026-07-20', 'RON', '10.00', null, null, null, null, '10.00', 2, null, null, null, null, null, null, null, null, null, null,
    lpad(to_hex(1000 + g), 64, '0'), 'fp-pro-' || lpad(g::text, 6, '0'), 'ro', false, '[]'::jsonb)
  from generate_series(1, 12) g
$$, 'Pro household: 12 receipts in one UTC month, all allowed (unlimited)');
reset role;
select is(
  (select count(*)::int from public.receipts where household_id = '00000000-0000-0000-0000-0000000ef001'
     and created_at >= date_trunc('month', timezone('utc', now()))),
  10, 'household ef001''s current-month count is unaffected by ef002''s Pro usage (isolation)');
set local role authenticated;

-- ============================================================================
-- Anti-manipulation: household_plan_snapshot() and the enforcement triggers
-- can never be reached or influenced by anon/authenticated directly.
-- ============================================================================
set local role anon;
select throws_ok($$ select * from public.household_plan_snapshot('00000000-0000-0000-0000-0000000ea001') $$,
  '42501', null, 'anon cannot call household_plan_snapshot directly');
select throws_ok($$ select public.raise_entitlement_limit_exceeded('x','free','active_count',1,1,null) $$,
  '42501', null, 'anon cannot call raise_entitlement_limit_exceeded directly');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}', true);
select throws_ok($$ select * from public.household_plan_snapshot('00000000-0000-0000-0000-0000000ea001') $$,
  '42501', null, 'authenticated cannot call household_plan_snapshot directly (only via the entitlements RPC or a trigger)');
select throws_ok($$ select public.raise_entitlement_limit_exceeded('x','free','active_count',1,1,null) $$,
  '42501', null, 'authenticated cannot call raise_entitlement_limit_exceeded directly');

-- The public entitlements RPC itself remains correct after the 6A.3a refactor
-- (still delegates to household_plan_snapshot(), same external contract).
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000e2","role":"authenticated"}', true);
select is(
  (select accounts_limit from public.get_household_entitlements('00000000-0000-0000-0000-0000000ea002')),
  3, 'get_household_entitlements() still returns the exact Free accounts limit after the 6A.3a refactor');

reset role;
select * from finish();
rollback;
