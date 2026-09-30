-- Track C, CI-C2 — subcategory rules and transaction tag RLS/integrity.
-- Run with: supabase test db  (requires a local Supabase stack / Docker).

begin;
select plan(15);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000004a1', 'st-a@example.test'),
  ('00000000-0000-0000-0000-0000000004b1', 'st-b@example.test'),
  ('00000000-0000-0000-0000-0000000004c1', 'st-c@example.test');

insert into public.households (id, created_by, base_currency) values
  ('00000000-0000-0000-0000-0000000c4a01', '00000000-0000-0000-0000-0000000004a1', 'MDL'),
  ('00000000-0000-0000-0000-0000000c4b01', '00000000-0000-0000-0000-0000000004b1', 'EUR');
alter table public.household_members disable trigger household_members_bootstrap_check;
insert into public.household_members (household_id, user_id, role) values
  ('00000000-0000-0000-0000-0000000c4a01', '00000000-0000-0000-0000-0000000004a1', 'owner'),
  ('00000000-0000-0000-0000-0000000c4b01', '00000000-0000-0000-0000-0000000004b1', 'owner'),
  ('00000000-0000-0000-0000-0000000c4a01', '00000000-0000-0000-0000-0000000004c1', 'viewer');
alter table public.household_members enable trigger household_members_bootstrap_check;

insert into public.accounts (id, household_id, name, type, currency) values
  ('00000000-0000-0000-0000-0000000c4aa1', '00000000-0000-0000-0000-0000000c4a01', 'Card', 'cash', 'MDL');
insert into public.categories (id, household_id, key, kind, is_default) values
  ('00000000-0000-0000-0000-0000000c4c01', '00000000-0000-0000-0000-0000000c4a01', 'dining', 'expense', true),
  ('00000000-0000-0000-0000-0000000c4c02', '00000000-0000-0000-0000-0000000c4a01', 'salary', 'income', true);
insert into public.categories (id, household_id, name, kind, is_default) values
  ('00000000-0000-0000-0000-0000000c4cb1', '00000000-0000-0000-0000-0000000c4b01', 'B food', 'expense', false);
insert into public.transactions (id, household_id, type, status, source, account_id, amount, currency, occurred_at) values
  ('00000000-0000-0000-0000-0000000c4d01', '00000000-0000-0000-0000-0000000c4a01', 'expense', 'cleared', 'manual',
   '00000000-0000-0000-0000-0000000c4aa1', 45, 'MDL', '2026-10-01');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000004a1","role":"authenticated"}', true);

-- --- Subcategories -----------------------------------------------------------
select lives_ok($$
  insert into public.categories (id, household_id, name, kind, is_default, parent_id)
  values ('00000000-0000-0000-0000-0000000c4c11', '00000000-0000-0000-0000-0000000c4a01',
    'Cafenele', 'expense', false, '00000000-0000-0000-0000-0000000c4c01')
$$, 'a custom category can sit under a system parent of the same kind');

select throws_ok($$
  insert into public.categories (household_id, name, kind, is_default, parent_id)
  values ('00000000-0000-0000-0000-0000000c4a01', 'Bonus', 'expense', false, '00000000-0000-0000-0000-0000000c4c02')
$$, '22023', null, 'a subcategory must match its parent''s kind');

select throws_ok($$
  insert into public.categories (household_id, name, kind, is_default, parent_id)
  values ('00000000-0000-0000-0000-0000000c4a01', 'Deep', 'expense', false, '00000000-0000-0000-0000-0000000c4c11')
$$, '22023', null, 'subcategories are one level deep');

select throws_ok($$
  insert into public.categories (household_id, name, kind, is_default, parent_id)
  values ('00000000-0000-0000-0000-0000000c4a01', 'Cross', 'expense', false, '00000000-0000-0000-0000-0000000c4cb1')
$$, null, null, 'a parent must be in the same household (hidden by RLS or rejected by the FK)');

select throws_ok($$
  update public.categories set parent_id = '00000000-0000-0000-0000-0000000c4c11'
  where id = '00000000-0000-0000-0000-0000000c4c01'
$$, null, null, 'a system category cannot become a subcategory');

select throws_ok($$
  update public.categories set parent_id = id where id = '00000000-0000-0000-0000-0000000c4c11'
$$, null, null, 'a category cannot be its own parent');

select lives_ok($$
  update public.categories set parent_id = null where id = '00000000-0000-0000-0000-0000000c4c11'
$$, 'a subcategory can move back to the top level');

-- --- Tags --------------------------------------------------------------------
select lives_ok($$
  insert into public.transaction_tags (household_id, transaction_id, tag)
  values ('00000000-0000-0000-0000-0000000c4a01', '00000000-0000-0000-0000-0000000c4d01', 'vacanta')
$$, 'owner can tag a transaction');

select throws_ok($$
  insert into public.transaction_tags (household_id, transaction_id, tag)
  values ('00000000-0000-0000-0000-0000000c4a01', '00000000-0000-0000-0000-0000000c4d01', 'vacanta')
$$, '23505', null, 'a tag appears once per transaction');

select throws_ok($$
  insert into public.transaction_tags (household_id, transaction_id, tag)
  values ('00000000-0000-0000-0000-0000000c4a01', '00000000-0000-0000-0000-0000000c4d01', 'Vacanta')
$$, '23514', null, 'tags are stored lower case');

select throws_ok($$
  insert into public.transaction_tags (household_id, transaction_id, tag)
  values ('00000000-0000-0000-0000-0000000c4a01', '00000000-0000-0000-0000-0000000c4d01', 'two words')
$$, '23514', null, 'tags contain no spaces');

select throws_ok($$
  insert into public.transaction_tags (household_id, transaction_id, tag)
  values ('00000000-0000-0000-0000-0000000c4b01', '00000000-0000-0000-0000-0000000c4d01', 'x')
$$, null, null, 'a tag cannot claim another household for the transaction');

-- Viewer reads, cannot write.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000004c1","role":"authenticated"}', true);
select is((select count(*)::int from public.transaction_tags), 1, 'viewer can read tags');
select throws_ok($$
  insert into public.transaction_tags (household_id, transaction_id, tag)
  values ('00000000-0000-0000-0000-0000000c4a01', '00000000-0000-0000-0000-0000000c4d01', 'viewer')
$$, '42501', null, 'viewer cannot tag');

-- Other household sees nothing.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000004b1","role":"authenticated"}', true);
select is((select count(*)::int from public.transaction_tags), 0, 'B cannot read A''s tags');

select * from finish();
rollback;
