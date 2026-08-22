-- Premium 1.0 Gate 11-b — the statement-line lifecycle, in the database.
--
-- Closes F-9b-2 / F-11-6. What is proved here is not that two functions exist,
-- but that the browser can no longer reach the table: the state machine that
-- lived in `linePermissions()` is enforced server-side, every transition is
-- audited, and the blanket UPDATE grant that also exposed `raw_amount`,
-- `fingerprint` and `booking_date` no longer lets anything through.
--
-- Run with: npx supabase test db --local

begin;
select plan(72);

-- ---------------------------------------------------------------------------
-- Shape and security.
-- ---------------------------------------------------------------------------
select has_function('public', 'ignore_statement_line', array['uuid','text'],
  'ignore_statement_line exists with the exact expected signature');
select has_function('public', 'restore_statement_line', array['uuid'],
  'restore_statement_line exists with the exact expected signature');
select has_function('public', 'statement_line_is_locked', array['uuid'],
  'the reconciliation-lock predicate exists');

select is((select p.prosecdef from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'ignore_statement_line'), false,
  'ignore_statement_line is SECURITY INVOKER');
select is((select p.prosecdef from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'restore_statement_line'), false,
  'restore_statement_line is SECURITY INVOKER');
select is((select p.proconfig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'ignore_statement_line'), array['search_path=""'],
  'ignore_statement_line pins search_path');
select is((select p.proconfig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'restore_statement_line'), array['search_path=""'],
  'restore_statement_line pins search_path');

select ok(not has_function_privilege('anon', 'public.ignore_statement_line(uuid,text)', 'EXECUTE'),
  'anon has no EXECUTE on ignore');
select ok(not has_function_privilege('public', 'public.ignore_statement_line(uuid,text)', 'EXECUTE'),
  'PUBLIC has no EXECUTE on ignore');
select ok(has_function_privilege('authenticated', 'public.ignore_statement_line(uuid,text)', 'EXECUTE'),
  'authenticated has EXECUTE on ignore');
select ok(not has_function_privilege('anon', 'public.restore_statement_line(uuid)', 'EXECUTE'),
  'anon has no EXECUTE on restore');
select ok(has_function_privilege('authenticated', 'public.restore_statement_line(uuid)', 'EXECUTE'),
  'authenticated has EXECUTE on restore');

select ok(
  (select count(*) from pg_trigger
   where tgrelid = 'public.bank_statement_lines'::regclass
     and tgname = 'bank_statement_lines_lifecycle_guard') = 1,
  'the lifecycle guard trigger is attached to bank_statement_lines');

-- The audit domain now has both halves of the pair.
select ok(
  (select pg_get_constraintdef(oid) from pg_constraint
   where conname = 'reconciliation_audit_events_action_check')
  like '%line_ignored%',
  'line_ignored is still an allowed audit action');
select ok(
  (select pg_get_constraintdef(oid) from pg_constraint
   where conname = 'reconciliation_audit_events_action_check')
  like '%line_restored%',
  'line_restored was added to the audit action domain');

-- ---------------------------------------------------------------------------
-- One household, one import, one line per status.
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1','line-owner@example.test'),
  ('00000000-0000-0000-0000-0000000000e2','line-outsider@example.test'),
  ('00000000-0000-0000-0000-0000000000e3','line-viewer@example.test');

alter table public.household_members disable trigger household_members_bootstrap_check;
insert into public.households (id, created_by, base_currency) values
  ('00000000-0000-0000-0000-00000000e100','00000000-0000-0000-0000-0000000000e1','RON'),
  ('00000000-0000-0000-0000-00000000e200','00000000-0000-0000-0000-0000000000e2','RON');
insert into public.household_members (household_id, user_id, role) values
  ('00000000-0000-0000-0000-00000000e100','00000000-0000-0000-0000-0000000000e1','owner'),
  ('00000000-0000-0000-0000-00000000e100','00000000-0000-0000-0000-0000000000e3','viewer'),
  ('00000000-0000-0000-0000-00000000e200','00000000-0000-0000-0000-0000000000e2','owner');
insert into public.accounts (id, household_id, name, type, currency, initial_balance) values
  ('00000000-0000-0000-0000-0000000e1001','00000000-0000-0000-0000-00000000e100','Curent','checking','RON',1000),
  -- The completed reconciliation lives on its OWN account, so it freezes only
  -- the line it is meant to freeze.
  ('00000000-0000-0000-0000-0000000e1002','00000000-0000-0000-0000-00000000e100','Reconciliat','checking','RON',1000);
insert into public.bank_statement_imports
  (id, household_id, account_id, currency, format, file_hash, imported_by, client_request_id)
values
  ('00000000-0000-0000-0000-0000000e1010','00000000-0000-0000-0000-00000000e100',
   '00000000-0000-0000-0000-0000000e1001','RON','csv','hashline0001',
   '00000000-0000-0000-0000-0000000000e1', gen_random_uuid()),
  ('00000000-0000-0000-0000-0000000e1011','00000000-0000-0000-0000-00000000e100',
   '00000000-0000-0000-0000-0000000e1002','RON','csv','hashline0002',
   '00000000-0000-0000-0000-0000000000e1', gen_random_uuid());

-- One line per status. Inserted with the status they need, because updating a
-- line is exactly what this gate forbids from outside an RPC.
insert into public.bank_statement_lines
  (id, household_id, import_id, account_id, booking_date, description,
   raw_amount, balance_delta, currency, fingerprint, status, ignored_reason)
values
  ('00000000-0000-0000-0000-0000000e1101','00000000-0000-0000-0000-00000000e100','00000000-0000-0000-0000-0000000e1010','00000000-0000-0000-0000-0000000e1001', current_date,'Unmatched',   100,100,'RON','fp-line-0001','unmatched', null),
  ('00000000-0000-0000-0000-0000000e1102','00000000-0000-0000-0000-00000000e100','00000000-0000-0000-0000-0000000e1010','00000000-0000-0000-0000-0000000e1001', current_date,'Suggested',   110,110,'RON','fp-line-0002','suggested', null),
  ('00000000-0000-0000-0000-0000000e1103','00000000-0000-0000-0000-00000000e100','00000000-0000-0000-0000-0000000e1010','00000000-0000-0000-0000-0000000e1001', current_date,'Matched',     120,120,'RON','fp-line-0003','matched',   null),
  ('00000000-0000-0000-0000-0000000e1104','00000000-0000-0000-0000-00000000e100','00000000-0000-0000-0000-0000000e1010','00000000-0000-0000-0000-0000000e1001', current_date,'Created',     130,130,'RON','fp-line-0004','created',   null),
  ('00000000-0000-0000-0000-0000000e1105','00000000-0000-0000-0000-00000000e100','00000000-0000-0000-0000-0000000e1010','00000000-0000-0000-0000-0000000e1001', current_date,'Ignored',     140,140,'RON','fp-line-0005','ignored',   'a prior reason'),
  ('00000000-0000-0000-0000-0000000e1106','00000000-0000-0000-0000-00000000e100','00000000-0000-0000-0000-0000000e1011','00000000-0000-0000-0000-0000000e1002', current_date,'Locked',      150,150,'RON','fp-line-0006','unmatched', null),
  ('00000000-0000-0000-0000-0000000e1108','00000000-0000-0000-0000-00000000e100','00000000-0000-0000-0000-0000000e1010','00000000-0000-0000-0000-0000000e1001', current_date,'Boundary',    180,180,'RON','fp-line-0008','unmatched', null),
  ('00000000-0000-0000-0000-0000000e1107','00000000-0000-0000-0000-00000000e100','00000000-0000-0000-0000-0000000e1010','00000000-0000-0000-0000-0000000e1001', current_date,'Ignored+match',160,160,'RON','fp-line-0007','ignored',   'has a live match');

insert into public.transactions (id, household_id, type, status, source, account_id, currency, amount, occurred_at) values
  -- 160, matching the allocation exactly: `confirm_statement_match` refuses an
  -- allocation larger than the transaction's effect on the account.
  ('00000000-0000-0000-0000-0000000e1201','00000000-0000-0000-0000-00000000e100','income','pending','manual','00000000-0000-0000-0000-0000000e1001','RON',160, current_date),
  ('00000000-0000-0000-0000-0000000e1202','00000000-0000-0000-0000-00000000e100','income','pending','manual','00000000-0000-0000-0000-0000000e1002','RON',150, current_date);

-- A live match on the ignored line 1107, so "restore would contradict a match"
-- is a real state and not a hypothetical.
insert into public.statement_transaction_matches
  (id, household_id, statement_line_id, transaction_id, account_id, allocated_amount, status)
values
  ('00000000-0000-0000-0000-0000000e1301','00000000-0000-0000-0000-00000000e100',
   '00000000-0000-0000-0000-0000000e1107','00000000-0000-0000-0000-0000000e1201',
   '00000000-0000-0000-0000-0000000e1001', 160, 'proposed');

-- Line 1106 is frozen by a COMPLETED reconciliation.
insert into public.account_reconciliations
  (id, household_id, account_id, currency, statement_opening_balance,
   statement_closing_balance, status, client_request_id, completed_at)
values
  ('00000000-0000-0000-0000-0000000e1401','00000000-0000-0000-0000-00000000e100',
   '00000000-0000-0000-0000-0000000e1002','RON', 0, 0, 'completed',
   gen_random_uuid(), now());
select set_config('app.recon_ctx', 'on', true);
insert into public.reconciliation_items
  (household_id, reconciliation_id, transaction_id, account_id, effect_amount, statement_line_id)
values
  ('00000000-0000-0000-0000-00000000e100','00000000-0000-0000-0000-0000000e1401',
   '00000000-0000-0000-0000-0000000e1202','00000000-0000-0000-0000-0000000e1002', 150,
   '00000000-0000-0000-0000-0000000e1106');
select set_config('app.recon_ctx', 'off', true);
alter table public.household_members enable trigger household_members_bootstrap_check;

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}', true);

-- ---------------------------------------------------------------------------
-- F-11-6 — the table is closed. This is the finding, not the two functions.
-- ---------------------------------------------------------------------------
select throws_ok(
  $$ update public.bank_statement_lines set status = 'ignored', ignored_reason = 'x'
     where id = '00000000-0000-0000-0000-0000000e1101' $$,
  '42501', 'statement lines are updated only through the reconciliation RPCs',
  'a direct status write is refused');
select throws_ok(
  $$ update public.bank_statement_lines set status = 'unmatched', ignored_reason = null
     where id = '00000000-0000-0000-0000-0000000e1105' $$,
  '42501', null, 'a direct restore write is refused');
select throws_ok(
  $$ update public.bank_statement_lines set ignored_reason = 'rewritten'
     where id = '00000000-0000-0000-0000-0000000e1105' $$,
  '42501', null, 'the ignore reason cannot be rewritten directly');

-- The grant exposed far more than the status. All of it is closed.
select throws_ok(
  $$ update public.bank_statement_lines set raw_amount = 999999
     where id = '00000000-0000-0000-0000-0000000e1101' $$,
  '42501', null, 'the bank''s own amount cannot be rewritten');
select throws_ok(
  $$ update public.bank_statement_lines set balance_delta = -999999
     where id = '00000000-0000-0000-0000-0000000e1101' $$,
  '42501', null, 'nor the balance delta');
select throws_ok(
  $$ update public.bank_statement_lines set fingerprint = 'forged-fingerprint'
     where id = '00000000-0000-0000-0000-0000000e1101' $$,
  '42501', null, 'nor the dedup fingerprint');
select throws_ok(
  $$ update public.bank_statement_lines set booking_date = current_date - 400
     where id = '00000000-0000-0000-0000-0000000e1101' $$,
  '42501', null, 'nor the booking date');
select throws_ok(
  $$ update public.bank_statement_lines set is_archived = true
     where id = '00000000-0000-0000-0000-0000000e1101' $$,
  '42501', null, 'nor the archived flag');
select throws_ok(
  $$ update public.bank_statement_lines set description = 'harmless edit'
     where id = '00000000-0000-0000-0000-0000000e1101' $$,
  '42501', null, 'and not even a harmless-looking one — the row is the bank''s record');

-- INSERT is untouched, so the import keeps working exactly as it did.
select lives_ok(
  $$ insert into public.bank_statement_lines
       (household_id, import_id, account_id, booking_date, description,
        raw_amount, balance_delta, currency, fingerprint, status)
     values ('00000000-0000-0000-0000-00000000e100','00000000-0000-0000-0000-0000000e1010',
             '00000000-0000-0000-0000-0000000e1001', current_date,'Imported', 170,170,'RON',
             'fp-line-0100','unmatched') $$,
  'importing a line is still an ordinary INSERT');
select lives_ok(
  $$ insert into public.bank_statement_lines
       (household_id, import_id, account_id, booking_date, description,
        raw_amount, balance_delta, currency, fingerprint, status)
     values ('00000000-0000-0000-0000-00000000e100','00000000-0000-0000-0000-0000000e1010',
             '00000000-0000-0000-0000-0000000e1001', current_date,'Imported', 170,170,'RON',
             'fp-line-0100','unmatched')
     on conflict (account_id, fingerprint) where is_archived = false do nothing $$,
  'and the import''s on-conflict-do-nothing upsert still works');

-- ---------------------------------------------------------------------------
-- The state machine, now where it can be enforced.
-- ---------------------------------------------------------------------------
select lives_ok(
  $$ select public.ignore_statement_line('00000000-0000-0000-0000-0000000e1101', 'not mine') $$,
  'an unmatched line can be ignored');
select is((select status from public.bank_statement_lines where id = '00000000-0000-0000-0000-0000000e1101'),
  'ignored', 'and its status says so');
select is((select ignored_reason from public.bank_statement_lines where id = '00000000-0000-0000-0000-0000000e1101'),
  'not mine', 'and the reason is kept');

select lives_ok(
  $$ select public.ignore_statement_line('00000000-0000-0000-0000-0000000e1102', '  padded  ') $$,
  'a suggested line can be ignored too');
select is((select ignored_reason from public.bank_statement_lines where id = '00000000-0000-0000-0000-0000000e1102'),
  'padded', 'and the reason is trimmed, not stored with its whitespace');

select throws_ok(
  $$ select public.ignore_statement_line('00000000-0000-0000-0000-0000000e1103', 'why') $$,
  '55000', 'only an open line can be ignored',
  'a MATCHED line cannot be ignored — it has match rows that would be orphaned');
select throws_ok(
  $$ select public.ignore_statement_line('00000000-0000-0000-0000-0000000e1104', 'why') $$,
  '55000', 'only an open line can be ignored',
  'and neither can a line that created a transaction');

select lives_ok(
  $$ select public.ignore_statement_line('00000000-0000-0000-0000-0000000e1101', 'again') $$,
  'ignoring an already-ignored line is idempotent, not an error');
select is((select ignored_reason from public.bank_statement_lines where id = '00000000-0000-0000-0000-0000000e1101'),
  'not mine', 'and the original reason is NOT overwritten by the retry');

-- The reason is the audit trail's only content, so it is validated first.
select throws_ok(
  $$ select public.ignore_statement_line('00000000-0000-0000-0000-0000000e1103', '') $$,
  '22023', 'a reason is required', 'an empty reason is refused');
select throws_ok(
  $$ select public.ignore_statement_line('00000000-0000-0000-0000-0000000e1103', '     ') $$,
  '22023', 'a reason is required', 'a whitespace-only reason is refused');
select throws_ok(
  $$ select public.ignore_statement_line('00000000-0000-0000-0000-0000000e1103', null) $$,
  '22023', 'a reason is required', 'a null reason is refused');
select throws_ok(
  format($$ select public.ignore_statement_line('00000000-0000-0000-0000-0000000e1103', %L) $$,
    repeat('x', 301)),
  '22023', 'the reason is too long', 'a reason over 300 characters is refused');
-- On a FRESH line: asserting the boundary against an already-ignored one would
-- have returned early and proved nothing.
select lives_ok(
  format($$ select public.ignore_statement_line('00000000-0000-0000-0000-0000000e1108', %L) $$,
    repeat('x', 300)),
  'exactly 300 characters is accepted — the boundary is inclusive');
select is(
  (select char_length(ignored_reason) from public.bank_statement_lines
   where id = '00000000-0000-0000-0000-0000000e1108'),
  300, 'and all 300 of them were stored');

-- ---------------------------------------------------------------------------
-- Restore.
-- ---------------------------------------------------------------------------
select lives_ok(
  $$ select public.restore_statement_line('00000000-0000-0000-0000-0000000e1105') $$,
  'an ignored line restores');
select is((select status from public.bank_statement_lines where id = '00000000-0000-0000-0000-0000000e1105'),
  'unmatched', 'and comes back as unmatched');
select is((select ignored_reason from public.bank_statement_lines where id = '00000000-0000-0000-0000-0000000e1105'),
  null, 'with the reason cleared');

select lives_ok(
  $$ select public.restore_statement_line('00000000-0000-0000-0000-0000000e1105') $$,
  'restoring an already-unmatched line is idempotent');

-- This is the concrete defect the old client call had: it wrote 'unmatched'
-- over ANY status, orphaning a matched line from its match rows.
select throws_ok(
  $$ select public.restore_statement_line('00000000-0000-0000-0000-0000000e1103') $$,
  '55000', 'only an ignored line can be restored',
  'a MATCHED line cannot be slammed back to unmatched');
select is((select status from public.bank_statement_lines where id = '00000000-0000-0000-0000-0000000e1103'),
  'matched', 'and it is still matched');
select throws_ok(
  $$ select public.restore_statement_line('00000000-0000-0000-0000-0000000e1104') $$,
  '55000', 'only an ignored line can be restored',
  'nor can a created one');

select throws_ok(
  $$ select public.restore_statement_line('00000000-0000-0000-0000-0000000e1107') $$,
  '55000', 'this line still has an active match',
  'an ignored line that somehow kept a live match refuses to restore');

-- ---------------------------------------------------------------------------
-- A completed reconciliation freezes the line, both ways.
-- ---------------------------------------------------------------------------
select ok(public.statement_line_is_locked('00000000-0000-0000-0000-0000000e1106'),
  'the locked line is detected as locked');
select ok(not public.statement_line_is_locked('00000000-0000-0000-0000-0000000e1101'),
  'and an ordinary line is not');
select throws_ok(
  $$ select public.ignore_statement_line('00000000-0000-0000-0000-0000000e1106', 'why') $$,
  '55000', 'this line is part of a completed reconciliation',
  'a line cleared by a completed reconciliation cannot be ignored');

-- ---------------------------------------------------------------------------
-- Authorization.
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000e3","role":"authenticated"}', true);
select throws_ok(
  $$ select public.ignore_statement_line('00000000-0000-0000-0000-0000000e1101', 'viewer') $$,
  '42501', 'not a writable member of this household', 'a VIEWER cannot ignore');
select throws_ok(
  $$ select public.restore_statement_line('00000000-0000-0000-0000-0000000e1101') $$,
  '42501', 'not a writable member of this household', 'a VIEWER cannot restore');

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000e2","role":"authenticated"}', true);
select throws_ok(
  $$ select public.ignore_statement_line('00000000-0000-0000-0000-0000000e1101', 'outsider') $$,
  '22023', 'statement line not found',
  'a non-member sees nothing, and is not told the line exists');
select throws_ok(
  $$ select public.restore_statement_line('00000000-0000-0000-0000-0000000e1101') $$,
  '22023', 'statement line not found', 'the same on restore');

select set_config('request.jwt.claims', null, true);
select throws_ok(
  $$ select public.ignore_statement_line('00000000-0000-0000-0000-0000000e1101', 'anon') $$,
  '28000', 'not authenticated', 'an unauthenticated caller cannot ignore');
select throws_ok(
  $$ select public.restore_statement_line('00000000-0000-0000-0000-0000000e1101') $$,
  '28000', 'not authenticated', 'an unauthenticated caller cannot restore');

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}', true);
select throws_ok(
  $$ select public.ignore_statement_line(null, 'why') $$,
  '22023', 'line id is required', 'a null line id is refused');
select throws_ok(
  $$ select public.restore_statement_line(null) $$,
  '22023', 'line id is required', 'a null line id is refused on restore too');
select throws_ok(
  $$ select public.ignore_statement_line('00000000-0000-0000-0000-00000000dead', 'why') $$,
  '22023', 'statement line not found', 'an unknown line id is refused');

-- ---------------------------------------------------------------------------
-- The audit trail — the thing that never existed before.
-- ---------------------------------------------------------------------------
select is(
  (select count(*)::integer from public.reconciliation_audit_events
   where household_id = '00000000-0000-0000-0000-00000000e100' and action = 'line_ignored'),
  3, 'each successful ignore wrote an audit row — and only the successful ones');
select is(
  (select count(*)::integer from public.reconciliation_audit_events
   where household_id = '00000000-0000-0000-0000-00000000e100' and action = 'line_restored'),
  1, 'and the successful restore wrote one');
select is(
  (select metadata ->> 'reason' from public.reconciliation_audit_events
   where action = 'line_ignored'
     and metadata ->> 'line_id' = '00000000-0000-0000-0000-0000000e1101'
   order by created_at limit 1),
  'not mine', 'the audit row carries the reason');
select is(
  (select metadata ->> 'previous_status' from public.reconciliation_audit_events
   where action = 'line_ignored'
     and metadata ->> 'line_id' = '00000000-0000-0000-0000-0000000e1102'
   order by created_at limit 1),
  'suggested', 'and the status it came from');
select is(
  (select actor_id from public.reconciliation_audit_events
   where action = 'line_restored' limit 1),
  '00000000-0000-0000-0000-0000000000e1'::uuid,
  'and the actor who did it');
select is(
  (select count(*)::integer from public.reconciliation_audit_events
   where action in ('line_ignored','line_restored')
     and household_id <> '00000000-0000-0000-0000-00000000e100'),
  0, 'no audit row leaked into another household');

-- A refused call writes nothing.
select is(
  (select count(*)::integer from public.reconciliation_audit_events
   where action = 'line_ignored' and metadata ->> 'line_id' = '00000000-0000-0000-0000-0000000e1103'),
  0, 'a refused ignore left no audit row behind');

-- ---------------------------------------------------------------------------
-- The existing RPCs still work — the guard let them through, as designed.
-- ---------------------------------------------------------------------------
select lives_ok(
  $$ select public.confirm_statement_match('00000000-0000-0000-0000-0000000e1301') $$,
  'confirm_statement_match still updates the line through the guard');
select is((select status from public.bank_statement_lines where id = '00000000-0000-0000-0000-0000000e1107'),
  'matched', 'and the line really did change status');
select lives_ok(
  $$ select public.unconfirm_statement_match('00000000-0000-0000-0000-0000000e1301') $$,
  'unconfirm_statement_match still works too');
select is((select status from public.bank_statement_lines where id = '00000000-0000-0000-0000-0000000e1107'),
  'suggested', 'and moved the line back');

select * from finish();
rollback;
