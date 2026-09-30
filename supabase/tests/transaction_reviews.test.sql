-- Track C, CI-C5 — review marks: RLS and integrity.
-- Run with: supabase test db  (requires a local Supabase stack / Docker).

begin;
select plan(8);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000005a1', 'rv-a@example.test'),
  ('00000000-0000-0000-0000-0000000005b1', 'rv-b@example.test'),
  ('00000000-0000-0000-0000-0000000005c1', 'rv-c@example.test');

insert into public.households (id, created_by, base_currency) values
  ('00000000-0000-0000-0000-0000000c5a01', '00000000-0000-0000-0000-0000000005a1', 'MDL'),
  ('00000000-0000-0000-0000-0000000c5b01', '00000000-0000-0000-0000-0000000005b1', 'EUR');
alter table public.household_members disable trigger household_members_bootstrap_check;
insert into public.household_members (household_id, user_id, role) values
  ('00000000-0000-0000-0000-0000000c5a01', '00000000-0000-0000-0000-0000000005a1', 'owner'),
  ('00000000-0000-0000-0000-0000000c5b01', '00000000-0000-0000-0000-0000000005b1', 'owner'),
  ('00000000-0000-0000-0000-0000000c5a01', '00000000-0000-0000-0000-0000000005c1', 'viewer');
alter table public.household_members enable trigger household_members_bootstrap_check;

insert into public.accounts (id, household_id, name, type, currency) values
  ('00000000-0000-0000-0000-0000000c5aa1', '00000000-0000-0000-0000-0000000c5a01', 'Card', 'cash', 'MDL');
insert into public.transactions (id, household_id, type, status, source, account_id, amount, currency, occurred_at) values
  ('00000000-0000-0000-0000-0000000c5d01', '00000000-0000-0000-0000-0000000c5a01', 'expense', 'cleared', 'import',
   '00000000-0000-0000-0000-0000000c5aa1', 45, 'MDL', '2026-10-01');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000005a1","role":"authenticated"}', true);

select lives_ok($$
  insert into public.transaction_reviews (transaction_id, household_id)
  values ('00000000-0000-0000-0000-0000000c5d01', '00000000-0000-0000-0000-0000000c5a01')
$$, 'owner can mark a transaction reviewed');

select is((select reviewed_by from public.transaction_reviews),
  '00000000-0000-0000-0000-0000000005a1'::uuid, 'the mark records who reviewed');

select throws_ok($$
  insert into public.transaction_reviews (transaction_id, household_id)
  values ('00000000-0000-0000-0000-0000000c5d01', '00000000-0000-0000-0000-0000000c5a01')
$$, '23505', null, 'a transaction is marked once');

select throws_ok($$
  insert into public.transaction_reviews (transaction_id, household_id)
  values ('00000000-0000-0000-0000-0000000c5d01', '00000000-0000-0000-0000-0000000c5b01')
$$, null, null, 'a mark cannot claim another household for the transaction');

-- Viewer reads, cannot remove.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000005c1","role":"authenticated"}', true);
select is((select count(*)::int from public.transaction_reviews), 1, 'viewer can read marks');
select is_empty($$
  delete from public.transaction_reviews returning transaction_id
$$, 'viewer cannot remove a mark');

-- Other household sees nothing.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000005b1","role":"authenticated"}', true);
select is((select count(*)::int from public.transaction_reviews), 0, 'B cannot read A''s marks');

-- Owner can put it back in the inbox.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000005a1","role":"authenticated"}', true);
select isnt_empty($$
  delete from public.transaction_reviews returning transaction_id
$$, 'owner can remove a mark');

select * from finish();
rollback;
