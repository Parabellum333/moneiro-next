-- Etapa 6A.3a — server-side enforcement of the Free/Pro limits approved in
-- 6A.1/6A.2, applied at the authoritative data boundary itself (table
-- triggers), not in any RPC or UI. A modified client cannot create or
-- reactivate data past a Free limit by skipping the UI, because the check
-- lives on every real write path (direct table INSERT/UPDATE, the atomic
-- account/goal/reconciliation RPCs, and any future path) simultaneously.
--
-- No new "entitlements" concept and no duplicated status-mapping/matrix:
-- this migration factors the derivation logic already committed in 6A.2
-- (20260730082335_billing_entitlements_foundation.sql) out of
-- get_household_entitlements() into a new internal function,
-- household_plan_snapshot(), and both the public RPC and every new
-- enforcement trigger below call that one function. get_household_
-- entitlements()'s own external contract (signature, columns, membership
-- check, error on a non-member) is unchanged — this is a pure refactor of
-- its body via CREATE OR REPLACE, never touching the original migration
-- file.
--
-- Why household_plan_snapshot() must be SECURITY DEFINER and has no
-- membership check (unlike get_household_entitlements()): billing_customers/
-- subscriptions deny `authenticated` entirely (6A.2), and every entity table
-- gated here (accounts, budget_periods, recurring_rules, savings_goals,
-- bank_statement_imports, receipts) is written by `authenticated` — a
-- SECURITY INVOKER trigger running as `authenticated` could not read
-- subscriptions to determine the plan. The membership authorization for the
-- write itself already happened via that table's own RLS policy (or, for a
-- service_role/superuser fixture insert that bypasses RLS entirely, no
-- membership check is meaningful in the first place) — household_plan_
-- snapshot() only ever answers "what is household X's plan", never "is the
-- caller allowed to see household X", which is a different, already-solved
-- question. It is revoked from public/anon/authenticated (function owners
-- retain implicit EXECUTE on their own objects, which is what lets the
-- SECURITY DEFINER enforcement triggers below call it).
--
-- Concurrency: every enforcement check takes a transaction-scoped advisory
-- lock keyed by (household_id, feature) before counting, so two concurrent
-- requests for the same household's last Free slot serialize — the second
-- can only proceed after the first's transaction has committed (or rolled
-- back), and therefore sees an up-to-date count.
--
-- Error contract: every rejection raises a single stable, non-localized
-- message ('entitlement_limit_exceeded') with a fixed custom SQLSTATE
-- ('MN001') and a DETAIL payload identifying feature/plan/limit_type/limit/
-- current (and, for a monthly quota, the UTC period) — never any other
-- household's data.
--
-- ===========================================================================
-- ROLLBACK (manual, in reverse order):
--
--   drop trigger if exists receipts_enforce_ocr_limit on public.receipts;
--   drop function if exists public.enforce_receipt_ocr_monthly_limit();
--   drop trigger if exists bank_statement_imports_enforce_monthly_limit on public.bank_statement_imports;
--   drop function if exists public.enforce_statement_import_monthly_limit();
--   alter table public.bank_statement_imports drop column if exists committed_at;
--   drop trigger if exists savings_goals_enforce_active_limit on public.savings_goals;
--   drop function if exists public.enforce_goals_active_limit();
--   drop trigger if exists recurring_rules_enforce_active_limit on public.recurring_rules;
--   drop function if exists public.enforce_recurring_rules_active_limit();
--   drop trigger if exists budget_periods_enforce_active_limit on public.budget_periods;
--   drop function if exists public.enforce_budgets_active_limit();
--   drop trigger if exists accounts_enforce_active_limit on public.accounts;
--   drop function if exists public.enforce_accounts_active_limit();
--   drop function if exists public.raise_entitlement_limit_exceeded(text, text, text, integer, integer, text);
--   -- get_household_entitlements(): restore the body from 20260730082335 (its
--   -- signature/contract is unchanged, only the body is replaced here).
--   drop function if exists public.household_plan_snapshot(uuid);
-- ===========================================================================

-- ===========================================================================
-- 1. household_plan_snapshot(household_id) — the one place the Free/Pro
--    status-mapping matrix lives (moved here verbatim from 6A.2's
--    get_household_entitlements(), unchanged). No membership check: it only
--    ever answers "what is household X's plan", called from other
--    SECURITY DEFINER functions that have already established household_id
--    is the right one to ask about.
-- ===========================================================================
create or replace function public.household_plan_snapshot(p_household_id uuid)
returns table (
  plan text,
  status text,
  effective_until timestamptz,
  accounts_limit integer,
  budgets_limit integer,
  recurring_rules_limit integer,
  goals_limit integer,
  statement_imports_limit integer,
  receipt_ocr_limit integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_sub record;
  v_plan text;
  v_status text;
  v_effective_until timestamptz;
begin
  if p_household_id is null then
    raise exception 'household_plan_snapshot: p_household_id is required';
  end if;

  select s.status, s.pause_mode, s.ends_at, s.access_revoked_at
  into v_sub
  from public.subscriptions s
  where s.household_id = p_household_id
  order by s.provider_updated_at desc
  limit 1;

  if not found then
    v_plan := 'free';
    v_status := null;
    v_effective_until := null;
  else
    v_status := v_sub.status;
    if v_sub.access_revoked_at is not null then
      v_plan := 'free';
      v_effective_until := null;
    elsif v_sub.status in ('active', 'on_trial', 'past_due') then
      v_plan := 'pro';
      v_effective_until := null;
    elsif v_sub.status = 'paused' and v_sub.pause_mode = 'free' then
      v_plan := 'pro';
      v_effective_until := null;
    elsif v_sub.status = 'cancelled' and v_sub.ends_at is not null and v_now < v_sub.ends_at then
      v_plan := 'pro';
      v_effective_until := v_sub.ends_at;
    else
      v_plan := 'free';
      v_effective_until := null;
    end if;
  end if;

  return query select
    v_plan,
    v_status,
    v_effective_until,
    case when v_plan = 'pro' then null else 3 end,
    case when v_plan = 'pro' then null else 5 end,
    case when v_plan = 'pro' then null else 5 end,
    case when v_plan = 'pro' then null else 3 end,
    case when v_plan = 'pro' then null else 1 end,
    case when v_plan = 'pro' then null else 10 end;
end;
$$;
comment on function public.household_plan_snapshot(uuid) is
  'Internal-only Free/Pro derivation for household_id (Etapa 6A.3a) — the single place the status-mapping matrix lives. No membership check, not exposed to any client role; called only from get_household_entitlements() and the entitlement-enforcement triggers below.';

revoke all on function public.household_plan_snapshot(uuid) from public, anon, authenticated;

-- ===========================================================================
-- 2. get_household_entitlements() — CREATE OR REPLACE, same signature and
--    external contract as 6A.2 (membership check, then the plan/limits).
--    Now delegates the derivation to household_plan_snapshot() instead of
--    duplicating it.
-- ===========================================================================
create or replace function public.get_household_entitlements(p_household_id uuid)
returns table (
  plan text,
  status text,
  effective_until timestamptz,
  accounts_limit integer,
  budgets_limit integer,
  recurring_rules_limit integer,
  goals_limit integer,
  statement_imports_limit integer,
  receipt_ocr_limit integer
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_household_id is null then
    raise exception 'get_household_entitlements: p_household_id is required';
  end if;

  if not exists (
    select 1 from public.household_members m
    where m.household_id = p_household_id and m.user_id = auth.uid()
  ) then
    raise exception 'not authenticated' using errcode = 'P0001';
  end if;

  return query select * from public.household_plan_snapshot(p_household_id);
end;
$$;
comment on function public.get_household_entitlements(uuid) is
  'The one sanctioned read path for a household''s Free/Pro entitlements (Etapa 6A.2/6A.3a). Verifies the caller is a member of p_household_id, then delegates the actual derivation to household_plan_snapshot().';

revoke all on function public.get_household_entitlements(uuid) from public, anon;
grant execute on function public.get_household_entitlements(uuid) to authenticated;

-- ===========================================================================
-- 3. raise_entitlement_limit_exceeded() — the one place the error contract is
--    built, reused by every enforcement trigger below. Message and SQLSTATE
--    are fixed constants; DETAIL is a small JSON object identifying only
--    this household's own feature/plan/limit/current usage.
-- ===========================================================================
create or replace function public.raise_entitlement_limit_exceeded(
  p_feature text,
  p_plan text,
  p_limit_type text,
  p_limit integer,
  p_current integer,
  p_period text default null
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  raise exception using
    errcode = 'MN001',
    message = 'entitlement_limit_exceeded',
    detail = jsonb_build_object(
      'feature', p_feature,
      'plan', p_plan,
      'limit_type', p_limit_type,
      'limit', p_limit,
      'current', p_current,
      'period', p_period
    )::text;
end;
$$;
comment on function public.raise_entitlement_limit_exceeded(text, text, text, integer, integer, text) is
  'Raises the one stable, non-localized entitlement-limit error (SQLSTATE MN001, message entitlement_limit_exceeded) with a structured DETAIL (feature/plan/limit_type/limit/current/period) for every 6A.3a enforcement trigger. Never reveals another household''s data.';

revoke all on function public.raise_entitlement_limit_exceeded(text, text, text, integer, integer, text) from public, anon, authenticated;

-- ===========================================================================
-- 4. accounts — "active" = is_archived = false (the existing, only
--    definition; docs/finance-architecture.md). Checked on INSERT when the
--    new row is active, and on UPDATE only on a genuine reactivation
--    (archived -> not archived). Editing an already-active row, or
--    archiving one, never re-checks the limit — matches the approved
--    downgrade rules exactly. Covers every write path: the direct INSERT
--    grant, create_account_with_debt(), and create_account_with_savings()
--    all end in a plain `insert into accounts`, which this trigger sees
--    identically.
-- ===========================================================================
create or replace function public.enforce_accounts_active_limit()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_snapshot record;
  v_reactivating boolean;
  v_count integer;
begin
  if tg_op = 'INSERT' then
    v_reactivating := (new.is_archived = false);
  else
    v_reactivating := (new.is_archived = false and old.is_archived = true);
  end if;
  if not v_reactivating then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtext(new.household_id::text), hashtext('accounts'));
  select * into v_snapshot from public.household_plan_snapshot(new.household_id);
  if v_snapshot.accounts_limit is null then
    return new;
  end if;

  select count(*) into v_count
  from public.accounts
  where household_id = new.household_id and is_archived = false;

  if v_count >= v_snapshot.accounts_limit then
    perform public.raise_entitlement_limit_exceeded(
      'accounts', v_snapshot.plan, 'active_count', v_snapshot.accounts_limit, v_count, null);
  end if;
  return new;
end;
$$;
revoke all on function public.enforce_accounts_active_limit() from public, anon, authenticated;
create trigger accounts_enforce_active_limit
  before insert or update on public.accounts
  for each row execute function public.enforce_accounts_active_limit();

-- ===========================================================================
-- 5. budgets (budget_periods) — "active" = status = 'active' (the existing
--    definition; a pre-existing partial unique index already limits a
--    household to at most one ACTIVE budget per month — orthogonal to this
--    trigger, which counts ACTIVE budget_periods rows across ALL months for
--    the household).
-- ===========================================================================
create or replace function public.enforce_budgets_active_limit()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_snapshot record;
  v_reactivating boolean;
  v_count integer;
begin
  if tg_op = 'INSERT' then
    v_reactivating := (new.status = 'active');
  else
    v_reactivating := (new.status = 'active' and old.status is distinct from 'active');
  end if;
  if not v_reactivating then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtext(new.household_id::text), hashtext('budgets'));
  select * into v_snapshot from public.household_plan_snapshot(new.household_id);
  if v_snapshot.budgets_limit is null then
    return new;
  end if;

  select count(*) into v_count
  from public.budget_periods
  where household_id = new.household_id and status = 'active';

  if v_count >= v_snapshot.budgets_limit then
    perform public.raise_entitlement_limit_exceeded(
      'budgets', v_snapshot.plan, 'active_count', v_snapshot.budgets_limit, v_count, null);
  end if;
  return new;
end;
$$;
revoke all on function public.enforce_budgets_active_limit() from public, anon, authenticated;
create trigger budget_periods_enforce_active_limit
  before insert or update on public.budget_periods
  for each row execute function public.enforce_budgets_active_limit();

-- ===========================================================================
-- 6. recurring rules — "active" = status = 'active' (existing definition;
--    'suspended'/'archived' are the other two states).
-- ===========================================================================
create or replace function public.enforce_recurring_rules_active_limit()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_snapshot record;
  v_reactivating boolean;
  v_count integer;
begin
  if tg_op = 'INSERT' then
    v_reactivating := (new.status = 'active');
  else
    v_reactivating := (new.status = 'active' and old.status is distinct from 'active');
  end if;
  if not v_reactivating then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtext(new.household_id::text), hashtext('recurring_rules'));
  select * into v_snapshot from public.household_plan_snapshot(new.household_id);
  if v_snapshot.recurring_rules_limit is null then
    return new;
  end if;

  select count(*) into v_count
  from public.recurring_rules
  where household_id = new.household_id and status = 'active';

  if v_count >= v_snapshot.recurring_rules_limit then
    perform public.raise_entitlement_limit_exceeded(
      'recurring_rules', v_snapshot.plan, 'active_count', v_snapshot.recurring_rules_limit, v_count, null);
  end if;
  return new;
end;
$$;
revoke all on function public.enforce_recurring_rules_active_limit() from public, anon, authenticated;
create trigger recurring_rules_enforce_active_limit
  before insert or update on public.recurring_rules
  for each row execute function public.enforce_recurring_rules_active_limit();

-- ===========================================================================
-- 7. goals (savings_goals) — "active" = status = 'active' (existing
--    definition; the other states are 'paused'/'completed'/'archived').
--    Covers both a direct table write and save_savings_goal(), which ends in
--    a plain insert/update on this table either way.
-- ===========================================================================
create or replace function public.enforce_goals_active_limit()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_snapshot record;
  v_reactivating boolean;
  v_count integer;
begin
  if tg_op = 'INSERT' then
    v_reactivating := (new.status = 'active');
  else
    v_reactivating := (new.status = 'active' and old.status is distinct from 'active');
  end if;
  if not v_reactivating then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtext(new.household_id::text), hashtext('goals'));
  select * into v_snapshot from public.household_plan_snapshot(new.household_id);
  if v_snapshot.goals_limit is null then
    return new;
  end if;

  select count(*) into v_count
  from public.savings_goals
  where household_id = new.household_id and status = 'active';

  if v_count >= v_snapshot.goals_limit then
    perform public.raise_entitlement_limit_exceeded(
      'goals', v_snapshot.plan, 'active_count', v_snapshot.goals_limit, v_count, null);
  end if;
  return new;
end;
$$;
revoke all on function public.enforce_goals_active_limit() from public, anon, authenticated;
create trigger savings_goals_enforce_active_limit
  before insert or update on public.savings_goals
  for each row execute function public.enforce_goals_active_limit();

-- ===========================================================================
-- 8. statement imports — "successful" = bank_statement_imports.status
--    transitions to 'committed' (the existing lifecycle from the
--    3C.5d/F3 hotfix: staging -> reviewed -> committed, driven atomically
--    by complete_account_reconciliation()). client_request_id is already
--    unique on both bank_statement_imports and the reconciliation that
--    drives it, so the same operation can never consume twice. A new
--    committed_at timestamp — set exactly at that transition, never touched
--    by any other write — is the persisted, server-side proof of success
--    the UTC-month count is based on; `updated_at` was not safe to reuse for
--    this, since bank_statement_imports also grants a direct client UPDATE
--    (e.g. editing file_name) that would otherwise silently move an
--    already-committed row's timestamp with no status change at all.
-- ===========================================================================
alter table public.bank_statement_imports
  add column committed_at timestamptz;
comment on column public.bank_statement_imports.committed_at is
  'Set exactly when status transitions to committed (Etapa 6A.3a) — the persisted, server-side proof of a successful import, and the basis for the UTC-calendar-month Free quota. Reassigned on a later reopen + recommit (a fresh consumption event), never touched by anything else.';
create index bank_statement_imports_household_committed_idx
  on public.bank_statement_imports (household_id, committed_at);

create or replace function public.enforce_statement_import_monthly_limit()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_snapshot record;
  v_committing boolean;
  v_month_start timestamptz;
  v_month_end timestamptz;
  v_count integer;
begin
  if tg_op = 'INSERT' then
    v_committing := (new.status = 'committed');
  else
    v_committing := (new.status = 'committed' and old.status is distinct from 'committed');
  end if;
  if not v_committing then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtext(new.household_id::text), hashtext('statement_imports'));
  select * into v_snapshot from public.household_plan_snapshot(new.household_id);

  v_month_start := date_trunc('month', timezone('utc', now()));
  v_month_end := v_month_start + interval '1 month';

  if v_snapshot.statement_imports_limit is not null then
    select count(*) into v_count
    from public.bank_statement_imports
    where household_id = new.household_id
      and committed_at >= v_month_start and committed_at < v_month_end;

    if v_count >= v_snapshot.statement_imports_limit then
      perform public.raise_entitlement_limit_exceeded(
        'statement_imports', v_snapshot.plan, 'monthly_quota',
        v_snapshot.statement_imports_limit, v_count, to_char(v_month_start, 'YYYY-MM'));
    end if;
  end if;

  -- Only a successful (allowed) commit consumes: this line only runs once the
  -- check above has not raised.
  new.committed_at := now();
  return new;
end;
$$;
revoke all on function public.enforce_statement_import_monthly_limit() from public, anon, authenticated;
create trigger bank_statement_imports_enforce_monthly_limit
  before insert or update on public.bank_statement_imports
  for each row execute function public.enforce_statement_import_monthly_limit();

-- ===========================================================================
-- 9. receipt OCR — "successful" = a new row lands in receipts (the existing,
--    only path: record_receipt_expense(), guarded so no other insert can
--    ever reach this table — see guard_receipt_rpc_only(), 20260724201131).
--    That RPC already returns early — inserting nothing — for an idempotent
--    retry (same client_request_id) or an exact-duplicate image, and raises
--    before inserting for an unconfirmed possible duplicate, so only a
--    genuinely new, successful OCR-derived entry ever reaches this trigger.
--    receipts.created_at is set once at INSERT and never touched by
--    update_receipt_expense(), so it is safe to use directly for the UTC
--    month count — no new column needed here, unlike statement imports.
-- ===========================================================================
create or replace function public.enforce_receipt_ocr_monthly_limit()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_snapshot record;
  v_month_start timestamptz;
  v_month_end timestamptz;
  v_count integer;
begin
  perform pg_advisory_xact_lock(hashtext(new.household_id::text), hashtext('receipt_ocr'));
  select * into v_snapshot from public.household_plan_snapshot(new.household_id);
  if v_snapshot.receipt_ocr_limit is null then
    return new;
  end if;

  v_month_start := date_trunc('month', timezone('utc', now()));
  v_month_end := v_month_start + interval '1 month';

  select count(*) into v_count
  from public.receipts
  where household_id = new.household_id
    and created_at >= v_month_start and created_at < v_month_end;

  if v_count >= v_snapshot.receipt_ocr_limit then
    perform public.raise_entitlement_limit_exceeded(
      'receipt_ocr', v_snapshot.plan, 'monthly_quota',
      v_snapshot.receipt_ocr_limit, v_count, to_char(v_month_start, 'YYYY-MM'));
  end if;
  return new;
end;
$$;
revoke all on function public.enforce_receipt_ocr_monthly_limit() from public, anon, authenticated;
create trigger receipts_enforce_ocr_limit
  before insert on public.receipts
  for each row execute function public.enforce_receipt_ocr_monthly_limit();
