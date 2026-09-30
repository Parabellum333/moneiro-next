-- Track C, CI-C1 — categorization rules: RLS by role, household isolation,
-- same-household categories only, and input bounds.
-- Run with: supabase test db  (requires a local Supabase stack / Docker).

begin;
select plan(13);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000001a1', 'cr-a@example.test'),
  ('00000000-0000-0000-0000-0000000001b1', 'cr-b@example.test'),
  ('00000000-0000-0000-0000-0000000001c1', 'cr-c@example.test'),
  ('00000000-0000-0000-0000-0000000001d1', 'cr-d@example.test');

insert into public.households (id, created_by, base_currency) values
  ('00000000-0000-0000-0000-0000000c1a01', '00000000-0000-0000-0000-0000000001a1', 'MDL'),
  ('00000000-0000-0000-0000-0000000c1b01', '00000000-0000-0000-0000-0000000001b1', 'EUR');
alter table public.household_members disable trigger household_members_bootstrap_check;
insert into public.household_members (household_id, user_id, role) values
  ('00000000-0000-0000-0000-0000000c1a01', '00000000-0000-0000-0000-0000000001a1', 'owner'),
  ('00000000-0000-0000-0000-0000000c1b01', '00000000-0000-0000-0000-0000000001b1', 'owner'),
  ('00000000-0000-0000-0000-0000000c1a01', '00000000-0000-0000-0000-0000000001c1', 'viewer'),
  ('00000000-0000-0000-0000-0000000c1a01', '00000000-0000-0000-0000-0000000001d1', 'member');
alter table public.household_members enable trigger household_members_bootstrap_check;

insert into public.categories (id, household_id, key, kind, is_default) values
  ('00000000-0000-0000-0000-0000000c1ca1', '00000000-0000-0000-0000-0000000c1a01', 'groceries', 'expense', true),
  ('00000000-0000-0000-0000-0000000c1cb1', '00000000-0000-0000-0000-0000000c1b01', 'groceries', 'expense', true);

set local role authenticated;

-- --- Owner A creates and edits a rule ---------------------------------------
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000001a1","role":"authenticated"}', true);
select lives_ok($$
  insert into public.categorization_rules (id, household_id, pattern, match_field, category_id)
  values ('00000000-0000-0000-0000-0000000c1e01', '00000000-0000-0000-0000-0000000c1a01',
    'Linella', 'merchant', '00000000-0000-0000-0000-0000000c1ca1')
$$, 'owner can create a rule');

select lives_ok($$
  update public.categorization_rules set priority = 10, enabled = false
  where id = '00000000-0000-0000-0000-0000000c1e01'
$$, 'owner can edit a rule');

select is((select updated_at >= created_at from public.categorization_rules
  where id = '00000000-0000-0000-0000-0000000c1e01'), true, 'an edit touches updated_at');

select throws_ok($$
  insert into public.categorization_rules (household_id, pattern, category_id)
  values ('00000000-0000-0000-0000-0000000c1a01', 'X', '00000000-0000-0000-0000-0000000c1cb1')
$$, '23503', null, 'a rule cannot point at another household''s category');

select throws_ok($$
  insert into public.categorization_rules (household_id, pattern, category_id)
  values ('00000000-0000-0000-0000-0000000c1a01', '   ', '00000000-0000-0000-0000-0000000c1ca1')
$$, '23514', null, 'a blank pattern is rejected');

select throws_ok($$
  insert into public.categorization_rules (household_id, pattern, match_field, category_id)
  values ('00000000-0000-0000-0000-0000000c1a01', 'X', 'amount', '00000000-0000-0000-0000-0000000c1ca1')
$$, '23514', null, 'an unknown match field is rejected');

select throws_ok($$
  update public.categorization_rules set household_id = '00000000-0000-0000-0000-0000000c1b01'
  where id = '00000000-0000-0000-0000-0000000c1e01'
$$, null, null, 'a rule cannot move to another household');

-- --- Member D can write; viewer C can only read -----------------------------
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000001d1","role":"authenticated"}', true);
select lives_ok($$
  insert into public.categorization_rules (household_id, pattern, category_id)
  values ('00000000-0000-0000-0000-0000000c1a01', 'Kaufland', '00000000-0000-0000-0000-0000000c1ca1')
$$, 'a member can create a rule');

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000001c1","role":"authenticated"}', true);
select is((select count(*)::int from public.categorization_rules), 2, 'viewer can read the household rules');
select throws_ok($$
  insert into public.categorization_rules (household_id, pattern, category_id)
  values ('00000000-0000-0000-0000-0000000c1a01', 'Viewer', '00000000-0000-0000-0000-0000000c1ca1')
$$, '42501', null, 'viewer cannot create a rule');
delete from public.categorization_rules where id = '00000000-0000-0000-0000-0000000c1e01';
select is((select count(*)::int from public.categorization_rules
  where id = '00000000-0000-0000-0000-0000000c1e01'), 1, 'viewer delete affects nothing');

-- --- B sees nothing of A's rules --------------------------------------------
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000001b1","role":"authenticated"}', true);
select is((select count(*)::int from public.categorization_rules), 0, 'B cannot read A''s rules');

-- --- Owner A deletes a rule ---------------------------------------------------
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000001a1","role":"authenticated"}', true);
delete from public.categorization_rules where id = '00000000-0000-0000-0000-0000000c1e01';
select is((select count(*)::int from public.categorization_rules), 1, 'owner can delete a rule');

select * from finish();
rollback;
