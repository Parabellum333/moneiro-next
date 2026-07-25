-- next_due_date stays correct across interleaved generate / paid / skipped on
-- different occurrences of the same rule. Because every one of these functions
-- takes SELECT ... FOR UPDATE on the rule before recalculating, any concurrent
-- ordering is serialized to a sequential one — this test covers that sequence.
-- Run with: supabase test db  (requires a local Supabase stack / Docker).

begin;
select plan(6);

insert into auth.users (id, email)
values ('00000000-0000-0000-0000-0000000000a1', 'a@example.test');

-- The household_members bootstrap trigger requires auth.uid() = new.user_id
-- for an 'owner' row, so the auth context must be set before that insert.
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);

insert into public.households (id, created_by, base_currency)
values ('00000000-0000-0000-0000-00000000ea01', '00000000-0000-0000-0000-0000000000a1', 'RON');
insert into public.household_members (household_id, user_id, role)
values ('00000000-0000-0000-0000-00000000ea01', '00000000-0000-0000-0000-0000000000a1', 'owner');
insert into public.accounts (id, household_id, name, type, currency)
values ('00000000-0000-0000-0000-0000000ac0a1', '00000000-0000-0000-0000-00000000ea01', 'A', 'cash', 'RON');
insert into public.categories (id, household_id, key, kind, is_default)
values ('00000000-0000-0000-0000-0000000ca0a1', '00000000-0000-0000-0000-00000000ea01', 'groceries', 'expense', true);
-- A rule anchored on the 31st, to exercise short-month clamping.
insert into public.recurring_rules (id, household_id, kind, account_id, category_id,
  amount, currency, frequency, start_date, next_due_date)
values ('00000000-0000-0000-0000-0000000ec0a1', '00000000-0000-0000-0000-00000000ea01',
  'expense', '00000000-0000-0000-0000-0000000ac0a1', '00000000-0000-0000-0000-0000000ca0a1',
  100, 'RON', 'monthly', '2026-01-31', '2026-01-31');

-- Generate the first half of the year.
select generate_occurrences('00000000-0000-0000-0000-0000000ec0a1', '2026-06-30');
select is(
  (select next_due_date from public.recurring_rules where id = '00000000-0000-0000-0000-0000000ec0a1'),
  '2026-01-31'::date, 'next_due is the first open occurrence after generate');

-- The 31st anchor clamps deterministically (Feb 28, Mar 31).
select is(
  (select count(*)::int from public.recurring_occurrences
   where rule_id = '00000000-0000-0000-0000-0000000ec0a1'
     and due_date in ('2026-02-28', '2026-03-31', '2026-05-31')),
  3, 'the 31st anchor is preserved across short months');

-- Pay January → next_due advances to February.
select mark_occurrence_paid(
  (select id from public.recurring_occurrences
   where rule_id = '00000000-0000-0000-0000-0000000ec0a1' and due_date = '2026-01-31'));
select is(
  (select next_due_date from public.recurring_rules where id = '00000000-0000-0000-0000-0000000ec0a1'),
  '2026-02-28'::date, 'next_due after paying January is February');

-- Skip February → next_due advances to March.
select mark_occurrence_skipped(
  (select id from public.recurring_occurrences
   where rule_id = '00000000-0000-0000-0000-0000000ec0a1' and due_date = '2026-02-28'));
select is(
  (select next_due_date from public.recurring_rules where id = '00000000-0000-0000-0000-0000000ec0a1'),
  '2026-03-31'::date, 'next_due after skipping February is March');

-- Re-generate (an interleaved generate) must NOT write a stale next_due.
select generate_occurrences('00000000-0000-0000-0000-0000000ec0a1', '2026-06-30');
select is(
  (select next_due_date from public.recurring_rules where id = '00000000-0000-0000-0000-0000000ec0a1'),
  '2026-03-31'::date, 'regenerate keeps next_due at the earliest still-open occurrence');

-- next_due always equals MIN(due_date) over open occurrences.
select is(
  (select next_due_date from public.recurring_rules where id = '00000000-0000-0000-0000-0000000ec0a1'),
  (select min(due_date) from public.recurring_occurrences
   where rule_id = '00000000-0000-0000-0000-0000000ec0a1' and status in ('planned', 'overdue')),
  'next_due equals the earliest open occurrence');

select * from finish();
rollback;
