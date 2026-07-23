-- HOTFIX 3C.5d — final audit remediation. Forward-only. Reuses the 3C.5a/5c
-- foundation (guards, audit, effects view) unchanged; adds no new tables and
-- weakens no RLS/grant. Two concerns:
--
--   F3. Import lifecycle. The bank_statement_imports.status column already
--       allows staging→reviewed→committed but nothing ever moved it. The status
--       is now driven ATOMICALLY, inside the very RPCs (and DB transactions)
--       that create/finalize/reopen the linked reconciliation:
--         * create_account_reconciliation(import_id) : staging → reviewed
--         * complete_account_reconciliation          : reviewed → committed
--         * reopen_account_reconciliation            : committed → reviewed
--       A manual reconciliation (import_id NULL) touches no import. All three
--       stay idempotent (setting a status to its current value is a no-op, and
--       the existing early-returns are preserved). Opening a page never changes
--       a status — only these RPCs do.
--
--   F6. Covering indexes for the unindexed single-column foreign keys the audit
--       flagged. Each index leads with the FK column (none already had an index
--       with that column as a prefix — verified before writing this migration).
--
-- Every function stays SECURITY INVOKER with a fixed empty search_path, EXECUTE
-- only for authenticated (never anon), and no SECURITY DEFINER.

-- ===========================================================================
-- F3.1 create_account_reconciliation — draft container. When it is tied to an
--   import, that import advances staging → reviewed (only from a not-yet-final
--   state; a committed/archived import is untouched here — reopen is the path
--   back to reviewed).
-- ===========================================================================
create or replace function public.create_account_reconciliation(
  p_client_request_id uuid, p_account_id uuid, p_opening_balance text, p_closing_balance text,
  p_period_start date default null, p_period_end date default null,
  p_import_id uuid default null, p_note text default null)
  returns uuid language plpgsql security invoker set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_acc public.accounts;
  v_id uuid;
  v_existing uuid;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  select id into v_existing from public.account_reconciliations where client_request_id = p_client_request_id;
  if v_existing is not null then return v_existing; end if;
  select * into v_acc from public.accounts where id = p_account_id;
  if v_acc.id is null then raise exception 'account not found'; end if;
  if not exists (select 1 from public.household_members m
    where m.household_id = v_acc.household_id and m.user_id = v_uid and m.role in ('owner','admin','member'))
  then raise exception 'not a writable member of this household'; end if;

  insert into public.account_reconciliations (
    household_id, account_id, currency, period_start, period_end,
    statement_opening_balance, statement_closing_balance, status, import_id, client_request_id, note)
  values (
    v_acc.household_id, p_account_id, v_acc.currency, p_period_start, p_period_end,
    p_opening_balance::numeric(20,4), p_closing_balance::numeric(20,4), 'draft', p_import_id, p_client_request_id, p_note)
  returning id into v_id;
  perform public.record_reconciliation_audit(v_acc.household_id, v_id, 'created', '{}');

  -- Lifecycle: a linked import moves into review. Same transaction; idempotent.
  if p_import_id is not null then
    update public.bank_statement_imports set status = 'reviewed'
      where id = p_import_id and household_id = v_acc.household_id and status in ('staging', 'reviewed');
  end if;
  return v_id;
exception when unique_violation then
  select id into v_existing from public.account_reconciliations where client_request_id = p_client_request_id;
  if v_existing is not null then return v_existing; end if;
  raise;
end;
$$;
revoke all on function public.create_account_reconciliation(uuid, uuid, text, text, date, date, uuid, text) from public, anon;
grant execute on function public.create_account_reconciliation(uuid, uuid, text, text, date, date, uuid, text) to authenticated;

-- ===========================================================================
-- F3.2 complete_account_reconciliation — atomic finalize. A linked import moves
--   reviewed → committed in the same transaction that snapshots the items.
-- ===========================================================================
create or replace function public.complete_account_reconciliation(p_reconciliation_id uuid)
  returns void language plpgsql security invoker set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_r public.account_reconciliations;
  v_unresolved int;
  v_movements numeric(20,4);
  v_calc numeric(20,4);
  v_diff numeric(20,4);
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  select * into v_r from public.account_reconciliations where id = p_reconciliation_id for update;
  if v_r.id is null then raise exception 'reconciliation not found'; end if;
  if not exists (select 1 from public.household_members m
    where m.household_id = v_r.household_id and m.user_id = v_uid and m.role in ('owner','admin','member'))
  then raise exception 'not a writable member of this household'; end if;
  if v_r.status = 'completed' then return; end if;
  if v_r.status not in ('draft', 'reopened') then raise exception 'only a draft can be completed'; end if;

  -- Every line of the reconciled import must be resolved.
  if v_r.import_id is not null then
    select count(*) into v_unresolved from public.bank_statement_lines
      where import_id = v_r.import_id and is_archived = false and status in ('unmatched', 'suggested');
    if v_unresolved > 0 then raise exception 'some statement lines are still unresolved'; end if;
  end if;

  -- Reconciled movements = signed confirmed allocations on this account (lines of
  -- the import, if any). sign follows the transaction effect direction.
  select coalesce(sum(sign(te.effect) * mt.allocated_amount), 0) into v_movements
  from public.statement_transaction_matches mt
  join public.transaction_effects te
    on te.transaction_id = mt.transaction_id and te.account_id = mt.account_id and te.is_archived = false
  join public.bank_statement_lines l on l.id = mt.statement_line_id
  where mt.account_id = v_r.account_id and mt.status = 'confirmed'
    and (v_r.import_id is null or l.import_id = v_r.import_id);

  v_calc := v_r.statement_opening_balance + v_movements;
  v_diff := v_r.statement_closing_balance - v_calc;
  if v_diff <> 0 then
    raise exception 'the reconciliation does not balance (difference %); create a balance adjustment first', v_diff;
  end if;

  perform set_config('app.recon_ctx', 'on', true);
  -- Snapshot the reconciled effects as items and clear the transactions.
  insert into public.reconciliation_items (household_id, reconciliation_id, transaction_id, account_id, effect_amount, statement_line_id)
  select distinct on (mt.transaction_id, mt.account_id)
    v_r.household_id, v_r.id, mt.transaction_id, mt.account_id, te.effect, mt.statement_line_id
  from public.statement_transaction_matches mt
  join public.transaction_effects te
    on te.transaction_id = mt.transaction_id and te.account_id = mt.account_id and te.is_archived = false
  join public.bank_statement_lines l on l.id = mt.statement_line_id
  where mt.account_id = v_r.account_id and mt.status = 'confirmed'
    and (v_r.import_id is null or l.import_id = v_r.import_id);

  update public.transactions set status = 'cleared'
    where id in (select transaction_id from public.reconciliation_items
                 where reconciliation_id = v_r.id and is_archived = false)
      and status <> 'cleared';

  update public.account_reconciliations
    set status = 'completed', calculated_closing_balance = v_calc, difference = 0,
        completed_by = v_uid, completed_at = now()
    where id = v_r.id;
  perform public.record_reconciliation_audit(v_r.household_id, v_r.id, 'completed',
    jsonb_build_object('calculated', v_calc));

  -- Lifecycle: a linked import is now committed. Same transaction; idempotent.
  if v_r.import_id is not null then
    update public.bank_statement_imports set status = 'committed'
      where id = v_r.import_id and household_id = v_r.household_id and status <> 'archived';
  end if;
end;
$$;
revoke all on function public.complete_account_reconciliation(uuid) from public, anon;
grant execute on function public.complete_account_reconciliation(uuid) to authenticated;

-- ===========================================================================
-- F3.3 reopen_account_reconciliation — a linked import returns committed →
--   reviewed in the same transaction that releases the item lock.
-- ===========================================================================
create or replace function public.reopen_account_reconciliation(p_reconciliation_id uuid)
  returns void language plpgsql security invoker set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_r public.account_reconciliations;
  v_later int;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  select * into v_r from public.account_reconciliations where id = p_reconciliation_id for update;
  if v_r.id is null then raise exception 'reconciliation not found'; end if;
  if not exists (select 1 from public.household_members m
    where m.household_id = v_r.household_id and m.user_id = v_uid and m.role in ('owner','admin','member'))
  then raise exception 'not a writable member of this household'; end if;
  if v_r.status <> 'completed' then raise exception 'only a completed reconciliation can be reopened'; end if;
  -- Refuse if a later completed reconciliation exists for the account.
  select count(*) into v_later from public.account_reconciliations
    where account_id = v_r.account_id and status = 'completed' and id <> v_r.id
      and completed_at > v_r.completed_at;
  if v_later > 0 then raise exception 'reopen the later reconciliation first'; end if;

  perform set_config('app.recon_ctx', 'on', true);
  -- Unlock: archiving the items releases the transaction lock (the lock only
  -- considers non-archived items of completed reconciliations). No physical
  -- delete; the created transactions themselves are never removed.
  update public.reconciliation_items set is_archived = true
    where reconciliation_id = v_r.id and is_archived = false;
  update public.account_reconciliations set status = 'reopened', reopened_by = v_uid, reopened_at = now()
    where id = v_r.id;
  perform public.record_reconciliation_audit(v_r.household_id, v_r.id, 'reopened', '{}');

  -- Lifecycle: a linked import returns to review. Same transaction; idempotent.
  if v_r.import_id is not null then
    update public.bank_statement_imports set status = 'reviewed'
      where id = v_r.import_id and household_id = v_r.household_id and status <> 'archived';
  end if;
end;
$$;
revoke all on function public.reopen_account_reconciliation(uuid) from public, anon;
grant execute on function public.reopen_account_reconciliation(uuid) to authenticated;

-- ===========================================================================
-- F6. Covering indexes for the unindexed single-column foreign keys. Each leads
--   with the FK column; IF NOT EXISTS keeps this re-runnable and duplicate-free.
-- ===========================================================================
-- reconciliation_items
create index if not exists reconciliation_items_statement_line_idx
  on public.reconciliation_items (statement_line_id);
create index if not exists reconciliation_items_account_idx
  on public.reconciliation_items (account_id);
-- account_reconciliations
create index if not exists account_reconciliations_import_idx
  on public.account_reconciliations (import_id);
create index if not exists account_reconciliations_completed_by_idx
  on public.account_reconciliations (completed_by);
create index if not exists account_reconciliations_reopened_by_idx
  on public.account_reconciliations (reopened_by);
-- bank_statement_imports
create index if not exists bank_statement_imports_imported_by_idx
  on public.bank_statement_imports (imported_by);
-- reconciliation_audit_events
create index if not exists reconciliation_audit_actor_idx
  on public.reconciliation_audit_events (actor_id);
-- statement_transaction_matches
create index if not exists statement_matches_confirmed_by_idx
  on public.statement_transaction_matches (confirmed_by);
-- savings_interest_events
create index if not exists savings_interest_fee_txn_idx
  on public.savings_interest_events (fee_transaction_id);
create index if not exists savings_interest_withholding_txn_idx
  on public.savings_interest_events (withholding_transaction_id);
