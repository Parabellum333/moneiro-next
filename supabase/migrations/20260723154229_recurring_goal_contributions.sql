-- Etapa 3C.4b — link a recurring rule to a goal as a contribution plan, and let
-- the user include it in safe-to-spend as a future obligation. Forward-only, the
-- smallest safe change: two columns on recurring_rules (no second source of
-- truth). A contribution plan is a transfer; a goal link therefore requires
-- kind='transfer'. RLS on recurring_rules is unchanged (the existing membership
-- policies already cover the new columns).

alter table public.recurring_rules
  add column goal_id uuid,
  add column include_in_safe_to_spend boolean not null default false;

-- A goal link is only meaningful for a transfer (money moved toward the goal's
-- dedicated account). Same-household as the rule via a composite FK.
alter table public.recurring_rules
  add constraint recurring_rules_goal_transfer_only check (
    goal_id is null or kind = 'transfer'),
  add constraint recurring_rules_goal_same_household
    foreign key (goal_id, household_id) references public.savings_goals (id, household_id);

create index recurring_rules_goal_idx on public.recurring_rules (goal_id, household_id);
