-- Track C, CI-C10 — category icon/colour: allowlists, system rows may change
-- appearance only, viewers cannot, other households cannot.
-- Run with: supabase test db  (requires a local Supabase stack / Docker).

begin;
select plan(8);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000002a1', 'cv-a@example.test'),
  ('00000000-0000-0000-0000-0000000002b1', 'cv-b@example.test'),
  ('00000000-0000-0000-0000-0000000002c1', 'cv-c@example.test');

insert into public.households (id, created_by, base_currency) values
  ('00000000-0000-0000-0000-0000000c2a01', '00000000-0000-0000-0000-0000000002a1', 'MDL'),
  ('00000000-0000-0000-0000-0000000c2b01', '00000000-0000-0000-0000-0000000002b1', 'EUR');
alter table public.household_members disable trigger household_members_bootstrap_check;
insert into public.household_members (household_id, user_id, role) values
  ('00000000-0000-0000-0000-0000000c2a01', '00000000-0000-0000-0000-0000000002a1', 'owner'),
  ('00000000-0000-0000-0000-0000000c2b01', '00000000-0000-0000-0000-0000000002b1', 'owner'),
  ('00000000-0000-0000-0000-0000000c2a01', '00000000-0000-0000-0000-0000000002c1', 'viewer');
alter table public.household_members enable trigger household_members_bootstrap_check;

insert into public.categories (id, household_id, key, kind, is_default) values
  ('00000000-0000-0000-0000-0000000c2ca1', '00000000-0000-0000-0000-0000000c2a01', 'groceries', 'expense', true);
insert into public.categories (id, household_id, name, kind, is_default) values
  ('00000000-0000-0000-0000-0000000c2ca2', '00000000-0000-0000-0000-0000000c2a01', 'Cafea', 'expense', false);

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000002a1","role":"authenticated"}', true);

select lives_ok($$
  update public.categories set icon = 'coffee', color = 'amber'
  where id = '00000000-0000-0000-0000-0000000c2ca2'
$$, 'owner can set the icon and colour of a custom category');

select lives_ok($$
  update public.categories set icon = 'shopping-cart', color = 'green'
  where id = '00000000-0000-0000-0000-0000000c2ca1'
$$, 'owner can restyle a system category');

select throws_ok($$
  update public.categories set name = 'Renamed', icon = 'coffee'
  where id = '00000000-0000-0000-0000-0000000c2ca1'
$$, null, null, 'restyling never unlocks renaming a system category');

select throws_ok($$
  update public.categories set icon = 'rocket' where id = '00000000-0000-0000-0000-0000000c2ca2'
$$, '23514', null, 'an unknown icon key is rejected');

select throws_ok($$
  update public.categories set color = '#ff0000' where id = '00000000-0000-0000-0000-0000000c2ca2'
$$, '23514', null, 'a raw colour value is rejected');

select lives_ok($$
  update public.categories set icon = null, color = null where id = '00000000-0000-0000-0000-0000000c2ca2'
$$, 'clearing back to the default is allowed');

-- Viewer: the update matches no row it may write.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000002c1","role":"authenticated"}', true);
update public.categories set color = 'rose' where id = '00000000-0000-0000-0000-0000000c2ca1';
select is((select color from public.categories where id = '00000000-0000-0000-0000-0000000c2ca1'),
  'green', 'viewer cannot restyle a category');

-- Other household: invisible, so nothing changes.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000002b1","role":"authenticated"}', true);
update public.categories set color = 'rose' where id = '00000000-0000-0000-0000-0000000c2ca1';
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000002a1","role":"authenticated"}', true);
select is((select color from public.categories where id = '00000000-0000-0000-0000-0000000c2ca1'),
  'green', 'another household cannot restyle it either');

select * from finish();
rollback;
