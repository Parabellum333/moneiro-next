-- RLS behavioural test for public.profiles.
-- Run with: supabase test db  (requires a local Supabase stack / Docker).
-- Verifies user A can manage only their own profile and can never read or
-- modify user B's profile.

begin;
select plan(6);

-- Two real auth users (no demo data ships in the app; these exist only inside
-- this rolled-back test transaction).
insert into auth.users (id, email)
values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.test');

-- Act as user A.
set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}',
  true
);

-- A can insert their own profile.
select lives_ok(
  $$ insert into public.profiles (id) values ('00000000-0000-0000-0000-00000000000a') $$,
  'A can insert own profile'
);

-- A cannot insert a profile owned by B.
select throws_ok(
  $$ insert into public.profiles (id) values ('00000000-0000-0000-0000-00000000000b') $$,
  '42501',
  null,
  'A cannot insert a profile for B'
);

-- Switch to user B and create B's profile.
select set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}',
  true
);
select lives_ok(
  $$ insert into public.profiles (id) values ('00000000-0000-0000-0000-00000000000b') $$,
  'B can insert own profile'
);

-- Back to A: cannot see B's row.
select set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}',
  true
);
select is(
  (select count(*)::int from public.profiles
     where id = '00000000-0000-0000-0000-00000000000b'),
  0,
  'A cannot read B''s profile'
);

-- A can see exactly their own row.
select is(
  (select count(*)::int from public.profiles),
  1,
  'A sees only their own profile'
);

-- A cannot update B's row (0 rows affected — the row is invisible to A).
with updated as (
  update public.profiles set display_name = 'hacked'
  where id = '00000000-0000-0000-0000-00000000000b'
  returning 1
)
select is((select count(*)::int from updated), 0, 'A cannot update B''s profile');

select * from finish();
rollback;
