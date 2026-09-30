-- Gate 25: large-list keyset completeness and unchanged household role matrix.
-- Synthetic rows only; the transaction is rolled back in full.
begin;
select no_plan();

insert into auth.users (id, email) values
  ('25000000-0000-0000-0000-0000000000a1', 'gate25-owner@example.test'),
  ('25000000-0000-0000-0000-0000000000a2', 'gate25-viewer@example.test'),
  ('25000000-0000-0000-0000-0000000000b1', 'gate25-outsider@example.test');

alter table public.household_members disable trigger household_members_bootstrap_check;
insert into public.households (id, created_by, base_currency) values
  ('25000000-0000-0000-0000-000000000a00', '25000000-0000-0000-0000-0000000000a1', 'RON'),
  ('25000000-0000-0000-0000-000000000b00', '25000000-0000-0000-0000-0000000000b1', 'RON');
insert into public.household_members (household_id, user_id, role) values
  ('25000000-0000-0000-0000-000000000a00', '25000000-0000-0000-0000-0000000000a1', 'owner'),
  ('25000000-0000-0000-0000-000000000a00', '25000000-0000-0000-0000-0000000000a2', 'viewer'),
  ('25000000-0000-0000-0000-000000000b00', '25000000-0000-0000-0000-0000000000b1', 'owner');
alter table public.household_members enable trigger household_members_bootstrap_check;

-- The synthetic large-list fixture is Pro only to avoid exercising the Free
-- monthly OCR quota; Gate 25 does not change entitlement behavior.
insert into public.billing_customers (household_id, ls_customer_id) values
  ('25000000-0000-0000-0000-000000000a00', 'gate25-pro-customer');
insert into public.subscriptions
  (household_id, ls_customer_id, ls_subscription_id, variant_id, status, provider_updated_at)
values
  ('25000000-0000-0000-0000-000000000a00', 'gate25-pro-customer',
   'gate25-pro-subscription', 'variant-monthly', 'active', now());

insert into public.accounts
  (id, household_id, name, type, currency, initial_balance, is_liability, available_for_spending)
values
  ('25000000-0000-0000-0000-00000000a101', '25000000-0000-0000-0000-000000000a00', 'Cash', 'checking', 'RON', 10000, false, true);

select set_config('app.receipt_ctx', 'on', true);
insert into public.transactions
  (id, household_id, type, status, source, account_id, amount, currency,
   base_amount, base_currency, occurred_at, is_archived)
select md5('gate25-transaction-' || g)::uuid,
  '25000000-0000-0000-0000-000000000a00', 'expense', 'cleared', 'receipt',
  '25000000-0000-0000-0000-00000000a101', 10, 'RON', 10, 'RON',
  date '2026-08-24' - ((g - 1) / 10), g % 10 = 0
from generate_series(1, 205) g;

insert into public.receipts
  (id, household_id, transaction_id, image_sha256, content_fingerprint,
   merchant, receipt_date, receipt_currency, receipt_total, account_currency,
   account_charge_amount, client_request_id, is_archived, created_by, created_at)
select md5('gate25-receipt-' || g)::uuid,
  '25000000-0000-0000-0000-000000000a00', md5('gate25-transaction-' || g)::uuid,
  md5('gate25-image-' || g) || md5('gate25-image-tail-' || g),
  'gate25-fingerprint-' || g, 'Shop ' || g,
  date '2026-08-24' - ((g - 1) / 10), 'RON', 10, 'RON', 10,
  md5('gate25-request-' || g)::uuid, g % 10 = 0,
  '25000000-0000-0000-0000-0000000000a1',
  timestamptz '2026-08-24 12:00:00+00' - g * interval '1 second'
from generate_series(1, 205) g;

insert into public.receipt_audit_events
  (id, household_id, receipt_id, event_type, actor, created_at)
select md5('gate25-audit-' || g)::uuid,
  '25000000-0000-0000-0000-000000000a00', md5('gate25-receipt-1')::uuid,
  'edited', '25000000-0000-0000-0000-0000000000a1',
  timestamptz '2026-08-24 13:00:00+00' - g * interval '1 second'
from generate_series(1, 121) g;
select set_config('app.receipt_ctx', '', true);

select has_function('public', 'list_receipts_page', array['uuid','boolean','integer','date','timestamptz','uuid']);
select has_function('public', 'list_receipt_audit_events_page', array['uuid','uuid','integer','timestamptz','uuid']);
select is((select prosecdef from pg_proc where oid = 'public.list_receipts_page(uuid,boolean,integer,date,timestamptz,uuid)'::regprocedure), false);
select is((select prosecdef from pg_proc where oid = 'public.list_receipt_audit_events_page(uuid,uuid,integer,timestamptz,uuid)'::regprocedure), false);
select ok(has_function_privilege('authenticated', 'public.list_receipts_page(uuid,boolean,integer,date,timestamptz,uuid)', 'EXECUTE'));
select ok(has_function_privilege('authenticated', 'public.list_receipt_audit_events_page(uuid,uuid,integer,timestamptz,uuid)', 'EXECUTE'));
select ok(not has_function_privilege('anon', 'public.list_receipts_page(uuid,boolean,integer,date,timestamptz,uuid)', 'EXECUTE'));
select ok(not has_function_privilege('anon', 'public.list_receipt_audit_events_page(uuid,uuid,integer,timestamptz,uuid)', 'EXECUTE'));

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"25000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);

select is((select count(*)::int from public.list_receipts_page(
  '25000000-0000-0000-0000-000000000a00', true, 100)), 101,
  'the first receipt page includes one measured sentinel');
select is((select count(*)::int from public.list_receipts_page(
  '25000000-0000-0000-0000-000000000a00', false, 100) where is_archived), 0,
  'active-only pages contain no archived receipt');

select is((
  with first_page as (
    select * from public.list_receipts_page('25000000-0000-0000-0000-000000000a00', true, 100)
  ), cursor_one as (
    select receipt_date, created_at, id from first_page offset 99 limit 1
  )
  select count(*)::int from cursor_one c,
    lateral public.list_receipts_page('25000000-0000-0000-0000-000000000a00', true, 100, c.receipt_date, c.created_at, c.id)
), 101, 'the second receipt page also includes its sentinel');

select is((
  with first_page as (
    select * from public.list_receipts_page('25000000-0000-0000-0000-000000000a00', true, 100)
  ), cursor_one as (
    select receipt_date, created_at, id from first_page offset 99 limit 1
  ), second_page as (
    select p.* from cursor_one c,
      lateral public.list_receipts_page('25000000-0000-0000-0000-000000000a00', true, 100, c.receipt_date, c.created_at, c.id) p
  ), cursor_two as (
    select receipt_date, created_at, id from second_page offset 99 limit 1
  )
  select count(*)::int from cursor_two c,
    lateral public.list_receipts_page('25000000-0000-0000-0000-000000000a00', true, 100, c.receipt_date, c.created_at, c.id)
), 5, 'the third receipt page proves exact 205-row traversal');

select is((select count(*)::int from public.list_receipt_audit_events_page(
  '25000000-0000-0000-0000-000000000a00', md5('gate25-receipt-1')::uuid, 50)), 51,
  'receipt history is independently bounded with a sentinel');

select throws_ok($$select * from public.list_receipts_page(
  '25000000-0000-0000-0000-000000000a00', true, 101)$$, '22023');
select throws_ok($$select * from public.list_receipts_page(
  '25000000-0000-0000-0000-000000000a00', true, 10, '2026-08-24', null, null)$$, '22023');
select throws_ok($$select * from public.list_receipt_audit_events_page(
  '25000000-0000-0000-0000-000000000a00', md5('gate25-receipt-1')::uuid, 50, now(), null)$$, '22023');

-- Viewer reads the same confirmed data but cannot mutate it.
select set_config('request.jwt.claims', '{"sub":"25000000-0000-0000-0000-0000000000a2","role":"authenticated"}', true);
select is((select count(*)::int from public.list_receipts_page(
  '25000000-0000-0000-0000-000000000a00', true, 10)), 11,
  'viewer can read a bounded receipt page');
select lives_ok($$update public.receipts set merchant = 'forbidden'
  where id = md5('gate25-receipt-1')::uuid$$,
  'viewer update is filtered by the unchanged RLS policy');
select is((select merchant from public.receipts where id = md5('gate25-receipt-1')::uuid), 'Shop 1',
  'viewer did not change the receipt');

-- An authenticated outsider receives no row from either invoker surface.
select set_config('request.jwt.claims', '{"sub":"25000000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
select is((select count(*)::int from public.list_receipts_page(
  '25000000-0000-0000-0000-000000000a00', true, 10)), 0,
  'outsider cannot read the household receipts');
select is((select count(*)::int from public.list_receipt_audit_events_page(
  '25000000-0000-0000-0000-000000000a00', md5('gate25-receipt-1')::uuid, 10)), 0,
  'outsider cannot read receipt history');

select * from finish();
rollback;
