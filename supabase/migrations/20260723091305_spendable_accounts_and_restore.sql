-- accounts.available_for_spending + restore_occurrence RPC. New migration only.
-- Functions stay SECURITY INVOKER, search_path='', no EXECUTE for public/anon.

-- ===========================================================================
-- 1. available_for_spending on accounts
--   Eligible (may be true): cash, checking, ewallet, savings — and only assets.
--   Ineligible (always false): investment, card, loan, other, any liability.
--   A CHECK forbids true for a liability or an ineligible type; a trigger
--   normalizes ineligible types to false so the app cannot set them true.
-- ===========================================================================
alter table public.accounts
  add column available_for_spending boolean not null default false;

-- Sensible defaults for any existing rows: spendable-by-default asset types.
update public.accounts
  set available_for_spending = true
  where is_liability = false and type in ('cash', 'checking', 'ewallet');

alter table public.accounts
  add constraint accounts_spendable_eligible check (
    available_for_spending = false
    or (is_liability = false
        and type in ('cash', 'checking', 'savings', 'ewallet'))
  );

create or replace function public.normalize_account_spendable()
  returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if new.is_liability
     or new.type not in ('cash', 'checking', 'savings', 'ewallet') then
    new.available_for_spending := false;
  end if;
  return new;
end;
$$;
revoke all on function public.normalize_account_spendable() from public;
revoke all on function public.normalize_account_spendable() from anon;
revoke all on function public.normalize_account_spendable() from authenticated;
create trigger accounts_normalize_spendable
  before insert or update on public.accounts
  for each row execute function public.normalize_account_spendable();

-- ===========================================================================
-- 2. Expose available_for_spending on account_balances (still security_invoker,
--   appended as a new trailing column so CREATE OR REPLACE is valid).
-- ===========================================================================
create or replace view public.account_balances
  with (security_invoker = on) as
select
  a.id as account_id,
  a.household_id,
  a.currency,
  a.is_liability,
  a.include_in_net_worth,
  (a.initial_balance + coalesce(sum(
    case
      when t.type = 'income' then t.amount
      when t.type = 'adjustment' then t.amount
      when t.type = 'expense' then -t.amount
      when t.type = 'transfer' and t.account_id = a.id then -t.amount
      when t.type = 'transfer' and t.to_account_id = a.id then t.to_amount
      else 0
    end
  ), 0))::numeric(20, 4) as balance,
  a.available_for_spending
from public.accounts a
left join public.transactions t
  on (t.account_id = a.id or t.to_account_id = a.id)
  and t.is_archived = false
group by a.id, a.household_id, a.currency, a.is_liability,
         a.include_in_net_worth, a.initial_balance, a.available_for_spending;

revoke all on public.account_balances from anon;
revoke all on public.account_balances from authenticated;
grant select on public.account_balances to authenticated;

-- ===========================================================================
-- 3. restore_occurrence — undo an accidental skip. Concurrency-safe:
--   occurrence -> rule lock order, recalc in the same transaction. Only a
--   skipped occurrence can be restored; it returns to 'planned' or 'overdue'
--   depending on its due_date. SECURITY INVOKER; RLS/household isolation apply.
-- ===========================================================================
create or replace function public.restore_occurrence(p_occurrence uuid)
  returns void
  language plpgsql
  security invoker
  set search_path = ''
as $$
declare
  v_status text;
  v_rule uuid;
  v_due date;
begin
  select status, rule_id, due_date into v_status, v_rule, v_due
  from public.recurring_occurrences
  where id = p_occurrence for update;
  if not found then
    raise exception 'occurrence not found';
  end if;
  if v_status <> 'skipped' then
    raise exception 'only a skipped occurrence can be restored';
  end if;

  -- Same occurrence -> rule lock order as the other transitions.
  perform 1 from public.recurring_rules where id = v_rule for update;

  update public.recurring_occurrences
  set status = case when v_due < current_date then 'overdue' else 'planned' end
  where id = p_occurrence;

  update public.recurring_rules
  set next_due_date = (
    select min(due_date) from public.recurring_occurrences
    where rule_id = v_rule and status in ('planned', 'overdue'))
  where id = v_rule;
end;
$$;
revoke all on function public.restore_occurrence(uuid) from public;
revoke all on function public.restore_occurrence(uuid) from anon;
grant execute on function public.restore_occurrence(uuid) to authenticated;
