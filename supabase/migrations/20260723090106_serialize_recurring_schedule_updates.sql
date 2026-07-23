-- Serialize every recurring-schedule recalculation through a FOR UPDATE lock on
-- the recurring_rules row, so concurrent operations on different occurrences of
-- the same rule can never persist a stale next_due_date. New migration only.
--
-- Consistent lock order (occurrence → rule for state changes; rule first for
-- generation) avoids deadlock: generate holds only the rule lock and its
-- ON CONFLICT DO NOTHING never row-locks existing occurrences, so there is no
-- lock cycle with paid/skipped (which want only the same rule lock).
--
-- Unchanged: start_date anchoring, paid/skipped transitions, idempotency,
-- source='recurring', RLS, currencies and category rules. Functions stay
-- SECURITY INVOKER, search_path='', with no EXECUTE for public/anon.

-- ===========================================================================
-- generate_occurrences — lock the rule before snapshot / generation / recalc.
-- ===========================================================================
create or replace function public.generate_occurrences(p_rule uuid, p_until date)
  returns integer
  language plpgsql
  security invoker
  set search_path = ''
as $$
declare
  v_rule public.recurring_rules;
  v_i int := 0;
  v_date date;
  v_generated int := 0;
  v_rows int;
begin
  -- Lock the rule row first: serializes all next_due_date recalculations and
  -- snapshots the rule for the whole operation.
  select * into v_rule from public.recurring_rules where id = p_rule for update;
  if not found then
    raise exception 'recurring rule not found';
  end if;
  if v_rule.status <> 'active' then
    return 0;
  end if;

  loop
    exit when v_i > 2000;
    v_date := case v_rule.frequency
      when 'weekly' then v_rule.start_date + (v_i * 7)
      when 'biweekly' then v_rule.start_date + (v_i * 14)
      when 'monthly' then (v_rule.start_date + (v_i || ' months')::interval)::date
      when 'quarterly' then (v_rule.start_date + ((v_i * 3) || ' months')::interval)::date
      when 'yearly' then (v_rule.start_date + (v_i || ' years')::interval)::date
    end;
    exit when v_date > p_until;
    if v_rule.end_date is null or v_date <= v_rule.end_date then
      insert into public.recurring_occurrences (household_id, rule_id, due_date, status)
      values (v_rule.household_id, p_rule, v_date, 'planned')
      on conflict (rule_id, due_date) do nothing;
      get diagnostics v_rows = row_count;
      v_generated := v_generated + v_rows;
    end if;
    v_i := v_i + 1;
  end loop;

  -- Recalc while holding the rule lock, in the same transaction.
  update public.recurring_rules
  set next_due_date = (
    select min(due_date) from public.recurring_occurrences
    where rule_id = p_rule and status in ('planned', 'overdue'))
  where id = p_rule;

  return v_generated;
end;
$$;
revoke all on function public.generate_occurrences(uuid, date) from public;
revoke all on function public.generate_occurrences(uuid, date) from anon;
grant execute on function public.generate_occurrences(uuid, date) to authenticated;

-- ===========================================================================
-- mark_occurrence_paid — occurrence → rule lock (unchanged order), recalc under
-- the rule lock.
-- ===========================================================================
create or replace function public.mark_occurrence_paid(p_occurrence uuid, p_paid_date date default null)
  returns uuid
  language plpgsql
  security invoker
  set search_path = ''
as $$
declare
  v_occ public.recurring_occurrences;
  v_rule public.recurring_rules;
  v_txn uuid;
  v_date date;
begin
  select * into v_occ from public.recurring_occurrences
  where id = p_occurrence for update;
  if not found then
    raise exception 'occurrence not found';
  end if;

  if v_occ.status = 'paid' then
    return v_occ.transaction_id; -- idempotent, no second transaction
  end if;
  if v_occ.status = 'skipped' then
    raise exception 'a skipped occurrence must be restored before it can be paid';
  end if;

  -- Snapshot/lock the rule so it cannot be edited mid-payment and so the
  -- next_due_date recalc is serialized.
  select * into v_rule from public.recurring_rules
  where id = v_occ.rule_id for update;

  v_date := coalesce(p_paid_date, v_occ.due_date);

  insert into public.transactions (
    household_id, type, status, source, account_id, category_id, amount, currency,
    to_account_id, to_amount, to_currency, merchant, description, occurred_at
  ) values (
    v_rule.household_id, v_rule.kind, 'cleared', 'recurring', v_rule.account_id,
    v_rule.category_id, v_rule.amount, v_rule.currency, v_rule.to_account_id,
    v_rule.to_amount, v_rule.to_currency, v_rule.merchant, v_rule.description, v_date
  ) returning id into v_txn;

  update public.recurring_occurrences
  set status = 'paid', transaction_id = v_txn
  where id = p_occurrence;

  update public.recurring_rules
  set next_due_date = (
    select min(due_date) from public.recurring_occurrences
    where rule_id = v_occ.rule_id and status in ('planned', 'overdue'))
  where id = v_occ.rule_id;

  return v_txn;
end;
$$;
revoke all on function public.mark_occurrence_paid(uuid, date) from public;
revoke all on function public.mark_occurrence_paid(uuid, date) from anon;
grant execute on function public.mark_occurrence_paid(uuid, date) to authenticated;

-- ===========================================================================
-- mark_occurrence_skipped — now also locks the rule (occurrence → rule) before
-- modifying state and recalculating next_due_date.
-- ===========================================================================
create or replace function public.mark_occurrence_skipped(p_occurrence uuid)
  returns void
  language plpgsql
  security invoker
  set search_path = ''
as $$
declare
  v_status text;
  v_rule uuid;
begin
  select status, rule_id into v_status, v_rule
  from public.recurring_occurrences
  where id = p_occurrence for update;
  if not found then
    raise exception 'occurrence not found';
  end if;
  if v_status = 'skipped' then
    return; -- idempotent
  end if;
  if v_status = 'paid' then
    raise exception 'a paid occurrence cannot be skipped';
  end if;

  -- Lock the rule (same occurrence → rule order as paid) so the recalc is
  -- serialized with concurrent paid/generate on the same rule.
  perform 1 from public.recurring_rules where id = v_rule for update;

  update public.recurring_occurrences set status = 'skipped' where id = p_occurrence;

  update public.recurring_rules
  set next_due_date = (
    select min(due_date) from public.recurring_occurrences
    where rule_id = v_rule and status in ('planned', 'overdue'))
  where id = v_rule;
end;
$$;
revoke all on function public.mark_occurrence_skipped(uuid) from public;
revoke all on function public.mark_occurrence_skipped(uuid) from anon;
grant execute on function public.mark_occurrence_skipped(uuid) to authenticated;
