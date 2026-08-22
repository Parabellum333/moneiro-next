-- ===========================================================================
-- Premium 1.0 Gate 11-b — the missing halves.
--
-- Two lifecycle pairs in this product were asymmetric. This migration closes
-- both, and closes the write hole that made one of them unsafe.
--
--   1. A debt payment could be REVERSED but never RESTORED. `restore_debt_payment`
--      is the mirror of `archive_debt_payment`, with every invariant the archive
--      relied on re-checked on the way back (F-11-1, F-11-3, F-11-4).
--
--   2. `guard_transaction_owner` stopped recognising a payment's transactions
--      the moment the payment was archived, so an authenticated member could
--      un-archive a leg by hand and desynchronise the account balance from the
--      payment totals (F-11-5).
--
--   3. `ignoreLine`/`restoreLine` wrote `bank_statement_lines.status` straight
--      through PostgREST. The state machine existed only in the browser
--      (`linePermissions()`), nothing was audited, and the table's blanket
--      UPDATE grant let a member rewrite `raw_amount`, `fingerprint` or
--      `booking_date` just as easily as the status (F-9b-2, F-11-6).
--
-- Deliberately NOT here, per the owner's decision of 2026-08-22: the missing
-- Archive/Restore pairs for accounts, categories, transactions, goals, savings
-- events, recurring rules, budget periods and import profiles (recorded as the
-- lifecycle-consistency backlog), and F-11-8 / F-11-9 / F-11-10.
--
-- `record_debt_payment` is untouched. No hard delete is introduced anywhere:
-- Archive/Reverse, Restore and Delete remain distinct, and the third still does
-- not exist.
-- ===========================================================================


-- ===========================================================================
-- 1. F-11-5 — a reversed payment still owns its transactions.
--
-- The debt-payment branch of `guard_transaction_owner` filtered
-- `p.is_archived = false`. The reasoning was presumably "an archived payment no
-- longer owns anything", but the effect was the opposite of safe: after a
-- reversal the three legs became ordinary transactions that any member could
-- un-archive by hand — `grant update on transactions to authenticated` is
-- enough. `account_balances` would then count the payment again while
-- `summarize_debt_payments` still excluded it, and the balance and the totals
-- would disagree with no way for either to notice.
--
-- Ownership is a property of the LINK, not of the payment's current state. The
-- filter is dropped. The RPCs that legitimately flip these legs announce
-- themselves with `app.debt_payment_ctx` and pass the context branch above,
-- exactly as they did before.
--
-- Only the debt-payment branch changes. The receipt, savings-interest and
-- recurring branches are reproduced verbatim: this migration re-creates the
-- whole function because PostgreSQL has no way to patch one branch, not
-- because anything else about it is being revised.
-- ===========================================================================
create or replace function public.guard_transaction_owner()
  returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  -- Only meaningful changes are policed. base_currency, base_amount and
  -- transfer_exchange_rate are derived by `set_transaction_rates` and are never
  -- compared here; category, merchant, description and status stay editable so
  -- a user can still correct the bookkeeping of an owned transaction.
  if new.is_archived is not distinct from old.is_archived
     and new.type is not distinct from old.type
     and new.amount is not distinct from old.amount
     and new.currency is not distinct from old.currency
     and new.account_id is not distinct from old.account_id
     and new.to_account_id is not distinct from old.to_account_id
     and new.to_amount is not distinct from old.to_amount
     and new.to_currency is not distinct from old.to_currency
     and new.occurred_at is not distinct from old.occurred_at then
    return new;
  end if;

  -- The owning RPCs announce themselves; they keep the parent row consistent.
  if coalesce(current_setting('app.receipt_ctx', true), '') = 'on'
     or coalesce(current_setting('app.debt_payment_ctx', true), '') = 'on'
     or coalesce(current_setting('app.savings_ctx', true), '') = 'on'
     or coalesce(current_setting('app.recon_ctx', true), '') = 'on' then
    return new;
  end if;

  if exists (select 1 from public.receipts r where r.transaction_id = new.id) then
    raise exception 'this transaction belongs to a receipt';
  end if;

  -- Gate 11-b (F-11-5): no `is_archived` filter. A reversed payment still owns
  -- its legs, so restoring one is possible only through `restore_debt_payment`.
  if exists (
    select 1 from public.debt_payments p
    where new.id in (p.principal_transaction_id, p.interest_transaction_id, p.fee_transaction_id)
  ) then
    raise exception 'this transaction belongs to a debt payment';
  end if;

  if exists (
    select 1 from public.savings_interest_events e
    where e.is_archived = false
      and new.id in (e.income_transaction_id, e.withholding_transaction_id, e.fee_transaction_id)
  ) then
    raise exception 'this transaction belongs to an interest event';
  end if;

  if exists (
    select 1 from public.recurring_occurrences o
    where o.transaction_id = new.id and o.status = 'paid'
  ) then
    raise exception 'this transaction paid a scheduled bill';
  end if;

  return new;
end;
$$;
revoke all on function public.guard_transaction_owner() from public, anon, authenticated;


-- ===========================================================================
-- 2. archive_debt_payment — hardened, semantics unchanged.
--
-- The financial behaviour is byte-for-byte what it was: same ordering rule,
-- same three legs, same schedule rewind, same idempotent return. Three things
-- are added, all of them about being provable rather than about being
-- different:
--
--   * `for update` on the payment row. The old version read it unlocked and
--     then locked the parent `debt_details`, so the `is_archived` it tested was
--     read before the serialisation point. Locking the row itself makes the
--     idempotency check mean what it says under concurrency.
--   * stable SQLSTATEs, so a caller can distinguish "not yours" from "wrong
--     order" without matching on English prose.
--   * an explicit reconciled-leg refusal. `guard_reconciled_transaction` would
--     have raised anyway, but with a message about transactions that tells the
--     reader nothing about their payment.
-- ===========================================================================
create or replace function public.archive_debt_payment(p_payment_id uuid)
  returns void
  language plpgsql
  security invoker
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_p public.debt_payments;
  v_later int;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if p_payment_id is null then
    raise exception 'payment id is required' using errcode = '22023';
  end if;

  -- Read WITHOUT a lock first.
  --
  -- `select … for update` is checked against the UPDATE policy, not the SELECT
  -- one, so a VIEWER — who may read this row — would have it filtered out and
  -- receive "payment not found" instead of a refusal that names the real
  -- reason. Identify and authorize on the unlocked read, then take the lock and
  -- read again so the state the decision is made on is the locked state.
  select * into v_p from public.debt_payments where id = p_payment_id;
  if not found then
    raise exception 'payment not found' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.household_members m
    where m.household_id = v_p.household_id and m.user_id = v_uid
      and m.role in ('owner', 'admin', 'member')
  ) then
    raise exception 'not a writable member of this household' using errcode = '42501';
  end if;

  -- Debt first, then the payment: the same order `restore` uses, so the two
  -- can never deadlock against each other.
  perform 1 from public.debt_details where id = v_p.debt_detail_id for update;
  select * into v_p from public.debt_payments where id = p_payment_id for update;

  if v_p.is_archived then
    return; -- idempotent, decided on the LOCKED row
  end if;

  -- Refuse if a later (non-archived) payment exists for the same debt.
  select count(*) into v_later from public.debt_payments
    where debt_account_id = v_p.debt_account_id and is_archived = false and id <> p_payment_id
      and (payment_date > v_p.payment_date
           or (payment_date = v_p.payment_date and created_at > v_p.created_at));
  if v_later > 0 then
    raise exception 'reverse the later payments first' using errcode = '55000';
  end if;

  -- A leg cleared by a completed reconciliation cannot move. Checked here so
  -- the refusal names the payment rather than a transaction the reader never
  -- chose.
  if exists (
    select 1
    from public.reconciliation_items ri
    join public.account_reconciliations r on r.id = ri.reconciliation_id
    where ri.is_archived = false and r.status = 'completed'
      and ri.transaction_id in (
        v_p.principal_transaction_id, v_p.interest_transaction_id, v_p.fee_transaction_id)
  ) then
    raise exception 'this payment is part of a completed reconciliation'
      using errcode = '55000';
  end if;

  perform set_config('app.debt_payment_ctx', 'on', true);

  update public.transactions set is_archived = true
    where id in (v_p.principal_transaction_id, v_p.interest_transaction_id, v_p.fee_transaction_id)
      and id is not null;

  update public.debt_payments set is_archived = true where id = p_payment_id;

  -- Restore the schedule if this payment had advanced it.
  if v_p.fulfills_scheduled_payment and v_p.previous_next_payment_date is not null then
    update public.debt_details
      set next_payment_date = v_p.previous_next_payment_date,
          last_payment_date = (
            select max(payment_date) from public.debt_payments
            where debt_account_id = v_p.debt_account_id and is_archived = false
              and id <> p_payment_id)
      where id = v_p.debt_detail_id;
  end if;
end;
$$;
revoke all on function public.archive_debt_payment(uuid) from public, anon;
grant execute on function public.archive_debt_payment(uuid) to authenticated;


-- ===========================================================================
-- 3. restore_debt_payment — the missing half (F-11-1).
--
-- Reversal is not deletion, so it must be undoable. But un-doing it is not
-- simply clearing a flag: everything the archive was allowed to assume has to
-- be true again, and in the meantime the world may have moved.
--
-- Three invariants are re-checked, each of them a real way a naive restore
-- would corrupt the debt:
--
--   * ORDER (F-11-4). Archive refuses when a later active payment exists, so
--     the archived payments always form a SUFFIX of the history. That is what
--     makes the schedule chain — `previous_next_payment_date` on the way out,
--     `advanced_next_payment_date` on the way back — coherent. Restore
--     therefore refuses when an OLDER archived payment exists: restoring out of
--     order would rebuild `next_payment_date` from a link that no longer points
--     where it did.
--
--   * OVERPAY (F-11-3). `record_debt_payment` enforces that the principal never
--     exceeds the outstanding debt. Reversing a payment frees that headroom, and
--     a NEW payment may since have consumed it. Restoring blindly would push a
--     liability balance positive — money that was never owed, repaid twice.
--
--   * RECONCILIATION. A leg cleared by a completed reconciliation is frozen by
--     `guard_reconciled_transaction`. Checked here so the refusal is about the
--     payment.
--
-- The original amounts are never touched. Restore flips two flags and rebuilds
-- the schedule; it does not recompute, re-derive or re-round a single figure.
-- ===========================================================================
create or replace function public.restore_debt_payment(p_payment_id uuid)
  returns void
  language plpgsql
  security invoker
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_p public.debt_payments;
  v_older int;
  v_outstanding numeric(20, 4);
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if p_payment_id is null then
    raise exception 'payment id is required' using errcode = '22023';
  end if;

  -- Read WITHOUT a lock first.
  --
  -- `select … for update` is checked against the UPDATE policy, not the SELECT
  -- one, so a VIEWER — who may read this row — would have it filtered out and
  -- receive "payment not found" instead of a refusal that names the real
  -- reason. Identify and authorize on the unlocked read, then take the lock and
  -- read again so the state the decision is made on is the locked state.
  select * into v_p from public.debt_payments where id = p_payment_id;
  if not found then
    raise exception 'payment not found' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.household_members m
    where m.household_id = v_p.household_id and m.user_id = v_uid
      and m.role in ('owner', 'admin', 'member')
  ) then
    raise exception 'not a writable member of this household' using errcode = '42501';
  end if;

  -- The payment must really belong to a debt account of that household. RLS
  -- already scopes the read; this turns a silent empty result into a refusal
  -- and catches a payment whose account was moved out from under it.
  if not exists (
    select 1 from public.accounts a
    where a.id = v_p.debt_account_id and a.household_id = v_p.household_id
  ) then
    raise exception 'account does not belong to this household' using errcode = '42501';
  end if;

  -- Same lock order as archive: debt first, then the payment row.
  perform 1 from public.debt_details where id = v_p.debt_detail_id for update;
  select * into v_p from public.debt_payments where id = p_payment_id for update;

  if not v_p.is_archived then
    return; -- already active (idempotent), decided on the LOCKED row
  end if;

  -- ORDER: archived payments form a suffix, so the oldest archived one is
  -- always the next to come back.
  select count(*) into v_older from public.debt_payments
    where debt_account_id = v_p.debt_account_id and is_archived = true and id <> p_payment_id
      and (payment_date < v_p.payment_date
           or (payment_date = v_p.payment_date and created_at < v_p.created_at));
  if v_older > 0 then
    raise exception 'restore the earlier payments first' using errcode = '55000';
  end if;

  -- OVERPAY: this payment's legs are archived right now, so the balance below
  -- excludes them and `-balance` is exactly the headroom available to it.
  select -balance into v_outstanding from public.account_balances
    where account_id = v_p.debt_account_id;
  v_outstanding := coalesce(v_outstanding, 0);
  if v_p.principal_debt_amount > v_outstanding then
    raise exception 'restoring this payment would overpay the debt'
      using errcode = '55000';
  end if;

  if exists (
    select 1
    from public.reconciliation_items ri
    join public.account_reconciliations r on r.id = ri.reconciliation_id
    where ri.is_archived = false and r.status = 'completed'
      and ri.transaction_id in (
        v_p.principal_transaction_id, v_p.interest_transaction_id, v_p.fee_transaction_id)
  ) then
    raise exception 'this payment is part of a completed reconciliation'
      using errcode = '55000';
  end if;

  perform set_config('app.debt_payment_ctx', 'on', true);

  -- Exactly the three legs the payment created, and nothing else. `id is not
  -- null` because interest and fee legs exist only when they were non-zero.
  update public.transactions set is_archived = false
    where id in (v_p.principal_transaction_id, v_p.interest_transaction_id, v_p.fee_transaction_id)
      and id is not null;

  update public.debt_payments set is_archived = false where id = p_payment_id;

  -- The mirror of the archive's rewind. `last_payment_date` is recomputed from
  -- the data rather than assigned, so it is right whichever way the history was
  -- walked to get here.
  if v_p.fulfills_scheduled_payment and v_p.advanced_next_payment_date is not null then
    update public.debt_details
      set next_payment_date = v_p.advanced_next_payment_date,
          last_payment_date = (
            select max(payment_date) from public.debt_payments
            where debt_account_id = v_p.debt_account_id and is_archived = false)
      where id = v_p.debt_detail_id;
  end if;
end;
$$;
revoke all on function public.restore_debt_payment(uuid) from public, anon;
grant execute on function public.restore_debt_payment(uuid) to authenticated;

comment on function public.restore_debt_payment(uuid) is
  'Gate 11-b — the mirror of archive_debt_payment. Re-checks every invariant '
  'the archive relied on: restore order (archived payments are a suffix), the '
  'overpay ceiling, and reconciliation locks. Restores exactly the three legs '
  'and rebuilds the schedule. Never alters a stored amount. Idempotent. '
  'security invoker: RLS remains the isolation boundary.';


-- ===========================================================================
-- 4. list_debt_payments_page — optionally including reversed payments.
--
-- The 6-argument version is DROPPED rather than left beside this one. Two
-- overloads differing only by a defaulted trailing argument are ambiguous to
-- call and easy to call by accident, and PostgREST would happily pick either.
--
-- Everything else is unchanged: page size 20, the `limit + 1` sentinel, the
-- full `(payment_date, created_at, id)` cursor, all-or-none, no count, no
-- offset, money as exact decimal text at each column's own scale.
--
-- `p_include_archived` widens the set; it never reorders it. A reversed payment
-- reappears at its own chronological position, not at the top — which is why
-- the interface has to say where it went rather than assume the reader will
-- find it.
-- ===========================================================================
drop function if exists public.list_debt_payments_page(
  uuid, uuid, integer, date, timestamptz, uuid
);

create or replace function public.list_debt_payments_page(
  p_household_id uuid,
  p_debt_account_id uuid,
  p_limit integer default 20,
  p_cursor_payment_date date default null,
  p_cursor_created_at timestamptz default null,
  p_cursor_id uuid default null,
  p_include_archived boolean default false
)
returns table (
  id uuid,
  debt_account_id uuid,
  source_account_id uuid,
  payment_kind text,
  payment_date date,
  source_currency text,
  total_source_amount text,
  principal_source_amount text,
  interest_source_amount text,
  fee_source_amount text,
  debt_currency text,
  principal_debt_amount text,
  transfer_exchange_rate text,
  fulfills_scheduled_payment boolean,
  notes text,
  is_archived boolean,
  created_at timestamptz
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_limit integer;
  v_cursor_parts integer;
begin
  if v_uid is null then
    raise exception 'authentication required'
      using errcode = '28000';
  end if;

  if p_household_id is null or p_debt_account_id is null then
    raise exception 'household and debt account are required'
      using errcode = '22023';
  end if;

  v_cursor_parts :=
    (case when p_cursor_payment_date is null then 0 else 1 end) +
    (case when p_cursor_created_at is null then 0 else 1 end) +
    (case when p_cursor_id is null then 0 else 1 end);

  if v_cursor_parts not in (0, 3) then
    raise exception 'cursor must supply payment_date, created_at and id together, or none'
      using errcode = '22023';
  end if;

  v_limit := least(greatest(coalesce(p_limit, 20), 1), 100);

  if not exists (
    select 1
    from public.household_members m
    where m.household_id = p_household_id
      and m.user_id = v_uid
  ) then
    raise exception 'not a member of this household'
      using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.accounts a
    where a.id = p_debt_account_id
      and a.household_id = p_household_id
  ) then
    raise exception 'account does not belong to this household'
      using errcode = '42501';
  end if;

  return query
  select
    p.id,
    p.debt_account_id,
    p.source_account_id,
    p.payment_kind,
    p.payment_date,
    p.source_currency,
    p.total_source_amount::numeric(20, 4)::text,
    p.principal_source_amount::numeric(20, 4)::text,
    p.interest_source_amount::numeric(20, 4)::text,
    p.fee_source_amount::numeric(20, 4)::text,
    p.debt_currency,
    p.principal_debt_amount::numeric(20, 4)::text,
    p.transfer_exchange_rate::numeric(20, 8)::text,
    p.fulfills_scheduled_payment,
    p.notes,
    p.is_archived,
    p.created_at
  from public.debt_payments p
  where p.household_id = p_household_id
    and p.debt_account_id = p_debt_account_id
    -- Gate 11-b: reversed payments are included only on request. The filter is
    -- still IN the query, so a page of twenty is twenty visible rows in either
    -- mode.
    and (coalesce(p_include_archived, false) or not p.is_archived)
    and (
      p_cursor_id is null
      or (p.payment_date, p.created_at, p.id)
         < (p_cursor_payment_date, p_cursor_created_at, p_cursor_id)
    )
  order by p.payment_date desc, p.created_at desc, p.id desc
  limit v_limit + 1;
end;
$$;

revoke all on function public.list_debt_payments_page(
  uuid, uuid, integer, date, timestamptz, uuid, boolean
) from public, anon;

grant execute on function public.list_debt_payments_page(
  uuid, uuid, integer, date, timestamptz, uuid, boolean
) to authenticated;

comment on function public.list_debt_payments_page(
  uuid, uuid, integer, date, timestamptz, uuid, boolean
) is
  'Gate 10-b, extended by Gate 11-b — one keyset page of ONE debt account''s '
  'payment history, newest first, ordered by (payment_date, created_at, id) '
  'desc. Returns limit + 1 rows so the caller detects truncation from a '
  'sentinel instead of a count. p_include_archived widens the set to reversed '
  'payments without reordering it. Money crosses as numeric(20,4)::text and '
  'the transfer rate as numeric(20,8)::text. '
  'security invoker: RLS remains the isolation boundary.';


-- ===========================================================================
-- 5. F-9b-2 / F-11-6 — the statement-line lifecycle moves into the database.
--
-- `ignoreLine` and `restoreLine` were `.update({status})` calls filtered by id
-- alone. Three separate problems, only the first of which the finding's title
-- suggested:
--
--   * The STATE MACHINE lived in the browser. `linePermissions()` already says
--     ignore is legal from `unmatched`/`suggested` and restore only from
--     `ignored`, and that neither is legal in a completed reconciliation — but
--     nothing enforced it, so a direct call could ignore a line inside a
--     finished reconciliation, or slam a `matched` line back to `unmatched`
--     while its match rows and created transaction still existed.
--   * NOTHING WAS AUDITED. Every other reconciliation state change writes
--     `reconciliation_audit_events`. The `'line_ignored'` action has been in
--     the CHECK constraint since the table was created and was written by no
--     code at all.
--   * The GRANT was far wider than the finding. `grant update on
--     bank_statement_lines to authenticated` with no guard let a member rewrite
--     `raw_amount`, `balance_delta`, `fingerprint`, `booking_date` or
--     `is_archived` just as easily as the status.
--
-- The two RPCs below relocate the state machine unchanged, and the guard in §6
-- closes the grant. No matching formula, no confidence score and no engine
-- behaviour is touched.
-- ===========================================================================

-- `line_restored` joins the action domain; `line_ignored` was already there.
alter table public.reconciliation_audit_events
  drop constraint if exists reconciliation_audit_events_action_check;
alter table public.reconciliation_audit_events
  add constraint reconciliation_audit_events_action_check
  check (action in (
    'created', 'match_confirmed', 'line_ignored', 'line_restored',
    'adjustment_created', 'completed', 'reopened', 'archived'));

/**
 * A line locked by a completed reconciliation.
 *
 * The browser's `readOnly` is a PAGE-level flag — the reconciliation currently
 * on screen is completed. This is the line-scoped truth: the exact predicate
 * `guard_reconciled_transaction` uses, applied to the line's own item row. It
 * refuses precisely the lines that are actually frozen and no others.
 */
create or replace function public.statement_line_is_locked(p_line_id uuid)
  returns boolean language sql stable security invoker set search_path = ''
as $$
  select exists (
    select 1
    from public.reconciliation_items ri
    join public.account_reconciliations r on r.id = ri.reconciliation_id
    where ri.statement_line_id = p_line_id
      and ri.is_archived = false
      and r.status = 'completed'
  );
$$;
revoke all on function public.statement_line_is_locked(uuid) from public, anon;
grant execute on function public.statement_line_is_locked(uuid) to authenticated;

create or replace function public.ignore_statement_line(
  p_line_id uuid,
  p_reason text
)
  returns void language plpgsql security invoker set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_line public.bank_statement_lines;
  v_reason text;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if p_line_id is null then
    raise exception 'line id is required' using errcode = '22023';
  end if;

  -- The reason is the audit trail's only content, so it is validated before
  -- anything is written rather than left to the table CHECK.
  v_reason := btrim(coalesce(p_reason, ''));
  if v_reason = '' then
    raise exception 'a reason is required' using errcode = '22023';
  end if;
  if char_length(v_reason) > 300 then
    raise exception 'the reason is too long' using errcode = '22023';
  end if;

  -- Identify and authorize on an UNLOCKED read, then lock.
  --
  -- `select … for update` is checked against the UPDATE policy rather than the
  -- SELECT one, so a VIEWER — who may read this line — would have it filtered
  -- out and be told "statement line not found" instead of being told they lack
  -- write access. Same reason as the debt-payment RPCs above.
  select * into v_line from public.bank_statement_lines where id = p_line_id;
  if not found then
    raise exception 'statement line not found' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.household_members m
    where m.household_id = v_line.household_id and m.user_id = v_uid
      and m.role in ('owner', 'admin', 'member')
  ) then
    raise exception 'not a writable member of this household' using errcode = '42501';
  end if;

  select * into v_line from public.bank_statement_lines
    where id = p_line_id for update;

  if v_line.status = 'ignored' then
    return; -- idempotent, decided on the LOCKED row
  end if;

  if public.statement_line_is_locked(p_line_id) then
    raise exception 'this line is part of a completed reconciliation'
      using errcode = '55000';
  end if;

  -- `linePermissions()`'s `ignore: open`, now enforced where it matters.
  if v_line.status not in ('unmatched', 'suggested') then
    raise exception 'only an open line can be ignored' using errcode = '55000';
  end if;

  perform set_config('app.recon_ctx', 'on', true);
  update public.bank_statement_lines
    set status = 'ignored', ignored_reason = v_reason
    where id = p_line_id;

  perform public.record_reconciliation_audit(
    v_line.household_id, null, 'line_ignored',
    jsonb_build_object('line_id', p_line_id, 'reason', v_reason,
                       'previous_status', v_line.status));
end;
$$;
revoke all on function public.ignore_statement_line(uuid, text) from public, anon;
grant execute on function public.ignore_statement_line(uuid, text) to authenticated;

create or replace function public.restore_statement_line(p_line_id uuid)
  returns void language plpgsql security invoker set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_line public.bank_statement_lines;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if p_line_id is null then
    raise exception 'line id is required' using errcode = '22023';
  end if;

  -- Identify and authorize on an UNLOCKED read, then lock.
  --
  -- `select … for update` is checked against the UPDATE policy rather than the
  -- SELECT one, so a VIEWER — who may read this line — would have it filtered
  -- out and be told "statement line not found" instead of being told they lack
  -- write access. Same reason as the debt-payment RPCs above.
  select * into v_line from public.bank_statement_lines where id = p_line_id;
  if not found then
    raise exception 'statement line not found' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.household_members m
    where m.household_id = v_line.household_id and m.user_id = v_uid
      and m.role in ('owner', 'admin', 'member')
  ) then
    raise exception 'not a writable member of this household' using errcode = '42501';
  end if;

  select * into v_line from public.bank_statement_lines
    where id = p_line_id for update;

  if v_line.status = 'unmatched' then
    return; -- idempotent, decided on the LOCKED row
  end if;

  if public.statement_line_is_locked(p_line_id) then
    raise exception 'this line is part of a completed reconciliation'
      using errcode = '55000';
  end if;

  -- `linePermissions()`'s `restore: status === 'ignored'`. The old client call
  -- accepted ANY status and wrote 'unmatched' over it, which is how a matched
  -- or created line could be silently orphaned from its match rows.
  if v_line.status <> 'ignored' then
    raise exception 'only an ignored line can be restored' using errcode = '55000';
  end if;

  -- Belt and braces: an ignored line should have no live match, but if one
  -- exists, returning to 'unmatched' would contradict it.
  if exists (
    select 1 from public.statement_transaction_matches m
    where m.statement_line_id = p_line_id and m.status in ('proposed', 'confirmed')
  ) then
    raise exception 'this line still has an active match' using errcode = '55000';
  end if;

  perform set_config('app.recon_ctx', 'on', true);
  update public.bank_statement_lines
    set status = 'unmatched', ignored_reason = null
    where id = p_line_id;

  perform public.record_reconciliation_audit(
    v_line.household_id, null, 'line_restored',
    jsonb_build_object('line_id', p_line_id));
end;
$$;
revoke all on function public.restore_statement_line(uuid) from public, anon;
grant execute on function public.restore_statement_line(uuid) to authenticated;


-- ===========================================================================
-- 6. F-11-6 — the write hole itself.
--
-- Moving two functions server-side means nothing while the table still accepts
-- the same UPDATE from the client. This is the guard that makes the RPCs the
-- ONLY way in.
--
-- UPDATE only, deliberately. The statement import is an INSERT
-- (`on conflict do nothing`), and every RPC that legitimately updates a line —
-- `confirm_statement_match`, `unconfirm_statement_match`,
-- `create_transaction_from_statement_line`, `confirm_statement_allocations`,
-- and the two above — sets `app.recon_ctx` BEFORE its update. Verified against
-- each one rather than assumed. So the import keeps working untouched, and no
-- existing flow changes shape.
--
-- Gating the whole row rather than just `status` is the point: the finding was
-- filed about the status, but the same grant exposed `raw_amount`,
-- `balance_delta`, `fingerprint` and `booking_date`. A member can no longer
-- rewrite the bank's own numbers.
-- ===========================================================================
create or replace function public.guard_statement_line_lifecycle()
  returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if current_setting('app.recon_ctx', true) is distinct from 'on' then
    raise exception 'statement lines are updated only through the reconciliation RPCs'
      using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_statement_line_lifecycle() from public, anon, authenticated;

create trigger bank_statement_lines_lifecycle_guard
  before update on public.bank_statement_lines
  for each row execute function public.guard_statement_line_lifecycle();
