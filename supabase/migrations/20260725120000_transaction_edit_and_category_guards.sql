-- ===========================================================================
-- Micro-etapa 5B.1 — integrity guards for the new edit/archive controls.
--
-- The UI is gaining three things the database never had to defend against
-- before: a generic "edit this transaction" form, a generic "archive this
-- transaction" action, and a category manager. Permissions already exist
-- (transactions/categories both grant SELECT+INSERT+UPDATE to `authenticated`
-- with membership-scoped RLS, and nothing anywhere grants DELETE), so this
-- migration adds NO column, NO grant and NO policy — only the invariants that
-- keep those new controls from corrupting rows another feature owns.
--
-- Rollback: drop the five objects created here, in reverse order —
--   drop trigger categories_system_guard on public.categories;
--   drop function public.guard_category_system_row();
--   drop trigger transactions_owner_guard on public.transactions;
--   drop function public.guard_transaction_owner();
--   drop trigger transactions_category_kind_guard on public.transactions;
--   drop function public.guard_transaction_category_kind();
--   drop index public.categories_household_custom_name_uk;
--   alter table public.categories drop constraint categories_name_trimmed;
-- Nothing else is touched, so a rollback restores the previous behaviour
-- exactly (the guards only ever REJECT writes; they never rewrite a row).
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Owned transactions — a transaction created by another feature may only be
--   edited or archived through that feature's own RPC, which keeps its parent
--   row in step. A bare UPDATE from the Data API would silently desynchronise:
--     * archiving a receipt's transaction leaves the receipt active, and
--       `restore_receipt` returns early on an unarchived receipt, so the pair
--       can never be repaired;
--     * a debt payment's legs are archived together with a rewind of
--       `debt_details.next_payment_date` by `archive_debt_payment`;
--     * a savings interest event archives its income/withholding/fee legs
--       together via `archive_savings_interest`;
--     * a `paid` recurring occurrence has no "un-pay" RPC, so archiving its
--       transaction would leave a phantom-paid bill and overstate safe-to-spend.
--   Each owning RPC already sets a transaction-local context flag before it
--   touches `transactions`, so the guard simply stands aside for them. No
--   existing function had to be modified.
--
--   The trigger name sorts before `transactions_reconciled_guard` and
--   `transactions_set_rates` (PostgreSQL fires BEFORE-row triggers in name
--   order), so it compares the values the CLIENT sent, not derived ones.
-- ---------------------------------------------------------------------------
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

  if exists (
    select 1 from public.debt_payments p
    where p.is_archived = false
      and new.id in (p.principal_transaction_id, p.interest_transaction_id, p.fee_transaction_id)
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

create trigger transactions_owner_guard
  before update on public.transactions
  for each row execute function public.guard_transaction_owner();

-- ---------------------------------------------------------------------------
-- 2. Category/type coherence. `budget_allocations` and `recurring_rules` are
--   already held to it by the `categories_id_kind_uk` composite FK; the
--   transactions table never was, because the create form filtered the list
--   client-side. An edit form re-opens that door, so enforce it in the database.
--   Transfers and adjustments carry no category (transactions_category_shape).
-- ---------------------------------------------------------------------------
create or replace function public.guard_transaction_category_kind()
  returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if new.category_id is not null and new.type in ('income', 'expense') then
    if not exists (
      select 1 from public.categories c
      where c.id = new.category_id and c.kind = new.type
    ) then
      raise exception 'the category does not match the transaction type';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_transaction_category_kind() from public, anon, authenticated;

create trigger transactions_category_kind_guard
  before insert or update on public.transactions
  for each row execute function public.guard_transaction_category_kind();

-- ---------------------------------------------------------------------------
-- 3. System categories are read-only for the user. A seeded category is
--   identified by its stable `key` (translated in the app) or by `is_default`.
--   Its key, kind and default flag are immutable for EVERY category, and a
--   system row can be neither renamed nor archived — otherwise a household
--   could lose a category the app translates and other features rely on.
--
--   `is_essential` is deliberately NOT frozen: the emergency-fund panel toggles
--   it on system expense categories through `set_recurring_category_kind`'s
--   sibling `setCategoryEssential`, and that must keep working.
-- ---------------------------------------------------------------------------
create or replace function public.guard_category_system_row()
  returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if new.key is distinct from old.key
     or new.kind is distinct from old.kind
     or new.is_default is distinct from old.is_default then
    raise exception 'a category key, kind and default flag are immutable';
  end if;

  if (old.key is not null or old.is_default)
     and (new.is_archived is distinct from old.is_archived
          or new.name is distinct from old.name) then
    raise exception 'a system category cannot be renamed or archived';
  end if;

  return new;
end;
$$;
revoke all on function public.guard_category_system_row() from public, anon, authenticated;

create trigger categories_system_guard
  before update on public.categories
  for each row execute function public.guard_category_system_row();

-- ---------------------------------------------------------------------------
-- 4. A household cannot hold two custom categories with the same name. The
--   index covers archived rows too, so an archived name stays reserved and a
--   later restore can never collide. Case- and whitespace-insensitive.
-- ---------------------------------------------------------------------------
create unique index if not exists categories_household_custom_name_uk
  on public.categories (household_id, lower(btrim(name)))
  where key is null;

-- ---------------------------------------------------------------------------
-- 5. A name made only of whitespace is not a name. NOT VALID so the migration
--   cannot fail on a pre-existing row; it still applies to every new write.
-- ---------------------------------------------------------------------------
alter table public.categories
  add constraint categories_name_trimmed
  check (name is null or char_length(btrim(name)) between 1 and 60) not valid;
