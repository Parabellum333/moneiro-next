-- Hardening for recurring state transitions, next_due_date, provenance and
-- category correctness. New migration only. Functions stay SECURITY INVOKER
-- with a fixed empty search_path.

-- ===========================================================================
-- 1. Concurrency / idempotency guards
-- ===========================================================================
-- A transaction can back at most one occurrence (backstop for double-pay).
create unique index recurring_occurrences_txn_uk
  on public.recurring_occurrences (transaction_id)
  where transaction_id is not null;

-- next_due_date may be NULL when no open occurrence exists.
alter table public.recurring_rules alter column next_due_date drop not null;

-- ===========================================================================
-- 2. Provenance: transactions.source gains 'recurring'
-- ===========================================================================
alter table public.transactions drop constraint if exists transactions_source_check;
alter table public.transactions add constraint transactions_source_check
  check (source in ('manual', 'import', 'receipt', 'recurring'));

-- ===========================================================================
-- 3. Category correctness via strong composite foreign keys
--   categories(id, kind) is the target. Budget allocations may only use an
--   expense category; a recurring rule's category kind must equal the rule kind
--   (transfer keeps category NULL). No translated text in the database.
-- ===========================================================================
alter table public.categories
  add constraint categories_id_kind_uk unique (id, kind);

-- budget_allocations: expense-only (helper column pinned to 'expense').
alter table public.budget_allocations
  add column category_kind text not null default 'expense'
    check (category_kind = 'expense');
alter table public.budget_allocations
  add constraint budget_allocations_category_is_expense
  foreign key (category_id, category_kind)
  references public.categories (id, kind);

-- recurring_rules: category kind must match the rule kind.
alter table public.recurring_rules add column category_kind text;
alter table public.recurring_rules
  add constraint recurring_rules_category_kind_shape check (
    (category_id is null and category_kind is null)
    or (category_id is not null and category_kind = kind
        and kind in ('income', 'expense'))
  );
alter table public.recurring_rules
  add constraint recurring_rules_category_kind_match
  foreign key (category_id, category_kind)
  references public.categories (id, kind);

-- Keep category_kind consistent with (kind, category_id) automatically.
create or replace function public.set_recurring_category_kind()
  returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if new.category_id is null then
    new.category_kind := null;
  elsif new.kind in ('income', 'expense') then
    new.category_kind := new.kind;
  else
    new.category_kind := null;
  end if;
  return new;
end;
$$;
revoke all on function public.set_recurring_category_kind() from public;
revoke all on function public.set_recurring_category_kind() from anon;
revoke all on function public.set_recurring_category_kind() from authenticated;
create trigger recurring_rules_set_category_kind
  before insert or update on public.recurring_rules
  for each row execute function public.set_recurring_category_kind();

create index recurring_rules_category_kind_idx
  on public.recurring_rules (category_id, category_kind);
create index budget_allocations_category_kind_idx
  on public.budget_allocations (category_id, category_kind);

-- ===========================================================================
-- 4. next_due_date reflects the earliest still-open occurrence (planned or
--   overdue), or NULL when none exists. The refresh is inlined in each state
--   transition below (no separately callable function to expose).
-- ===========================================================================

-- ===========================================================================
-- 5. generate_occurrences — occurrence dates stay anchored to start_date
--   (never advanced from a previous month's clamped date), and next_due_date
--   is refreshed to the earliest open occurrence (nullable).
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
  select * into v_rule from public.recurring_rules where id = p_rule;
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
-- 6. mark_occurrence_paid — concurrency-safe and idempotent.
--   Locks the occurrence (and the rule) with FOR UPDATE. Idempotent for an
--   already-paid occurrence (returns the existing transaction, never creates a
--   second). Refuses a skipped occurrence. Creates the transaction with
--   source='recurring'. Two concurrent calls cannot create two transactions.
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
  -- Only planned/overdue reach here.

  -- Snapshot/lock the rule so it cannot be edited mid-payment.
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
-- 7. mark_occurrence_skipped — concurrency-safe and idempotent.
--   Locks the occurrence FOR UPDATE. planned/overdue -> skipped; skipped is
--   idempotent; paid is refused. Cannot race mark_occurrence_paid into an
--   inconsistent state (both take the same row lock).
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
