-- Track C, CI-C6 — transaction templates: RLS by role, household isolation,
-- account currency and household integrity, input bounds, exact amounts.
-- Run with: supabase test db  (requires a local Supabase stack / Docker).

begin;
select plan(12);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000003a1', 'tt-a@example.test'),
  ('00000000-0000-0000-0000-0000000003b1', 'tt-b@example.test'),
  ('00000000-0000-0000-0000-0000000003c1', 'tt-c@example.test');

insert into public.households (id, created_by, base_currency) values
  ('00000000-0000-0000-0000-0000000c3a01', '00000000-0000-0000-0000-0000000003a1', 'MDL'),
  ('00000000-0000-0000-0000-0000000c3b01', '00000000-0000-0000-0000-0000000003b1', 'EUR');
alter table public.household_members disable trigger household_members_bootstrap_check;
insert into public.household_members (household_id, user_id, role) values
  ('00000000-0000-0000-0000-0000000c3a01', '00000000-0000-0000-0000-0000000003a1', 'owner'),
  ('00000000-0000-0000-0000-0000000c3b01', '00000000-0000-0000-0000-0000000003b1', 'owner'),
  ('00000000-0000-0000-0000-0000000c3a01', '00000000-0000-0000-0000-0000000003c1', 'viewer');
alter table public.household_members enable trigger household_members_bootstrap_check;

insert into public.accounts (id, household_id, name, type, currency) values
  ('00000000-0000-0000-0000-0000000c3aa1', '00000000-0000-0000-0000-0000000c3a01', 'Card', 'cash', 'MDL'),
  ('00000000-0000-0000-0000-0000000c3ab1', '00000000-0000-0000-0000-0000000c3b01', 'B', 'cash', 'EUR');
insert into public.categories (id, household_id, name, kind, is_default) values
  ('00000000-0000-0000-0000-0000000c3ca1', '00000000-0000-0000-0000-0000000c3a01', 'Cafea', 'expense', false),
  ('00000000-0000-0000-0000-0000000c3cb1', '00000000-0000-0000-0000-0000000c3b01', 'B cat', 'expense', false);

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000003a1","role":"authenticated"}', true);

select lives_ok($$
  insert into public.transaction_templates (id, household_id, name, type, amount, currency, account_id, category_id)
  values ('00000000-0000-0000-0000-0000000c3e01', '00000000-0000-0000-0000-0000000c3a01', 'Cafea',
    'expense', 45.5, 'MDL', '00000000-0000-0000-0000-0000000c3aa1', '00000000-0000-0000-0000-0000000c3ca1')
$$, 'owner can create a template');

select is((select amount::text from public.transaction_templates
  where id = '00000000-0000-0000-0000-0000000c3e01'), '45.5000', 'the amount is stored exactly');

select throws_ok($$
  insert into public.transaction_templates (household_id, name, type, amount, currency, account_id)
  values ('00000000-0000-0000-0000-0000000c3a01', 'Wrong currency', 'expense', 10, 'EUR',
    '00000000-0000-0000-0000-0000000c3aa1')
$$, '23503', null, 'the currency must be the account''s currency');

select throws_ok($$
  insert into public.transaction_templates (household_id, name, type, amount, currency, account_id)
  values ('00000000-0000-0000-0000-0000000c3a01', 'Other account', 'expense', 10, 'EUR',
    '00000000-0000-0000-0000-0000000c3ab1')
$$, '23503', null, 'a template cannot use another household''s account');

select throws_ok($$
  insert into public.transaction_templates (household_id, name, type, amount, currency, account_id, category_id)
  values ('00000000-0000-0000-0000-0000000c3a01', 'Other cat', 'expense', 10, 'MDL',
    '00000000-0000-0000-0000-0000000c3aa1', '00000000-0000-0000-0000-0000000c3cb1')
$$, '23503', null, 'a template cannot use another household''s category');

select throws_ok($$
  insert into public.transaction_templates (household_id, name, type, amount, currency, account_id)
  values ('00000000-0000-0000-0000-0000000c3a01', 'Zero', 'expense', 0, 'MDL', '00000000-0000-0000-0000-0000000c3aa1')
$$, '23514', null, 'a zero amount is rejected');

select throws_ok($$
  insert into public.transaction_templates (household_id, name, type, amount, currency, account_id)
  values ('00000000-0000-0000-0000-0000000c3a01', 'Transfer', 'transfer', 5, 'MDL', '00000000-0000-0000-0000-0000000c3aa1')
$$, '23514', null, 'only expense and income templates exist');

select throws_ok($$
  update public.transaction_templates set household_id = '00000000-0000-0000-0000-0000000c3b01'
  where id = '00000000-0000-0000-0000-0000000c3e01'
$$, null, null, 'a template cannot move to another household');

-- Viewer reads, cannot write.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000003c1","role":"authenticated"}', true);
select is((select count(*)::int from public.transaction_templates), 1, 'viewer can read templates');
select throws_ok($$
  insert into public.transaction_templates (household_id, name, type, amount, currency, account_id)
  values ('00000000-0000-0000-0000-0000000c3a01', 'V', 'expense', 5, 'MDL', '00000000-0000-0000-0000-0000000c3aa1')
$$, '42501', null, 'viewer cannot create a template');

-- Other household sees nothing.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000003b1","role":"authenticated"}', true);
select is((select count(*)::int from public.transaction_templates), 0, 'B cannot read A''s templates');

-- Owner deletes.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000003a1","role":"authenticated"}', true);
delete from public.transaction_templates where id = '00000000-0000-0000-0000-0000000c3e01';
select is((select count(*)::int from public.transaction_templates), 0, 'owner can delete a template');

select * from finish();
rollback;
