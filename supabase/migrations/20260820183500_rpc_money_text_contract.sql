-- ===========================================================================
-- Premium 1.0 Gate 9b-e-i — exact money across the PostgREST boundary.
--
-- Finding F-9b-e-h-1. Three RPCs declared their money columns as `numeric`.
-- PostgREST serialises a `numeric` as an UNQUOTED JSON NUMBER, so
-- `{"amount": 12.3400}` reaches the browser, `JSON.parse` turns it into an
-- IEEE-754 double, and the exact decimal string this application is built on
-- is gone before a single line of application code runs.
--
-- Measured against the real local stack through @supabase/supabase-js:
--
--   list_transactions_page    amount -> number 12.34   isTransactionRow THROWS
--   get_transactions_by_ids   amount -> number 12.34   isTransactionRow THROWS
--   list_account_ledger_page  amount -> number 12.34   silently accepted
--
-- The first two break Money -> Transactions, Today's recent transactions and
-- the reconciliation enrichment join outright. The third is worse in kind: the
-- ledger's validator checks ids and dates but no money field, so a float
-- entered the ledger silently.
--
-- The project already had the right answer in two places — `MONEY_SELECT`
-- casts `amount::text`, and `summarize_essential_spend` returns
-- `::numeric(20,4)::text`. These three functions simply omitted it.
--
-- WHY THE CAST MUST BE IN SQL.
-- Repairing this in TypeScript is impossible, not merely undesirable: by the
-- time any client code sees the value, `JSON.parse` has already produced a
-- double. `String(12.34)` would faithfully stringify a number that had already
-- lost the distinction it was supposed to preserve. The cast has to happen
-- before serialisation, which means inside PostgreSQL.
--
-- WHY DROP AND RECREATE.
-- `create or replace function` cannot change a RETURNS TABLE column type, so
-- each function is dropped at its exact signature and recreated. The bodies
-- below are the LIVE definitions taken verbatim from `pg_get_functiondef`, with
-- only the money columns retyped and cast — every filter, guard, cursor rule,
-- grant and ordering clause is character-identical to what it replaces.
--
-- Neither committed migration is edited; this one supersedes them, forward
-- only. `numeric(20,4)` matches the column definitions exactly, so nothing is
-- rounded: 12.3400 stays "12.3400".
-- ===========================================================================


-- ---------------------------------------------------------------------------
-- list_transactions_page
-- ---------------------------------------------------------------------------
drop function if exists public.list_transactions_page(
  uuid, integer, date, timestamptz, uuid, uuid, uuid, boolean, text, text, date, date, text
);

CREATE OR REPLACE FUNCTION public.list_transactions_page(p_household_id uuid, p_limit integer DEFAULT 100, p_cursor_occurred_at date DEFAULT NULL::date, p_cursor_created_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_cursor_id uuid DEFAULT NULL::uuid, p_account_id uuid DEFAULT NULL::uuid, p_category_id uuid DEFAULT NULL::uuid, p_without_category boolean DEFAULT false, p_type text DEFAULT NULL::text, p_currency text DEFAULT NULL::text, p_date_from date DEFAULT NULL::date, p_date_to date DEFAULT NULL::date, p_search text DEFAULT NULL::text)
 RETURNS TABLE(id uuid, type text, status text, source text, account_id uuid, category_id uuid, amount text, currency text, to_account_id uuid, to_amount text, to_currency text, merchant text, description text, occurred_at date, created_at timestamp with time zone, base_amount text, is_archived boolean)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_limit integer;
  v_cursor_parts integer;
  v_without_category boolean := coalesce(p_without_category, false);
  v_search text;
  v_pattern text;
begin
  if v_uid is null then
    raise exception 'authentication required'
      using errcode = '28000';
  end if;

  if p_household_id is null then
    raise exception 'household is required'
      using errcode = '22023';
  end if;

  -- A cursor is a POSITION, and a position needs all three coordinates. A
  -- partial cursor would silently degrade the keyset to a weaker comparison
  -- and start skipping rows at a tie, so it is refused outright.
  v_cursor_parts :=
    (case when p_cursor_occurred_at is null then 0 else 1 end) +
    (case when p_cursor_created_at is null then 0 else 1 end) +
    (case when p_cursor_id is null then 0 else 1 end);

  if v_cursor_parts not in (0, 3) then
    raise exception 'cursor must supply occurred_at, created_at and id together, or none'
      using errcode = '22023';
  end if;

  -- "This exact category" and "no category at all" are different questions.
  -- Asking both at once has no answer, so it is a caller error rather than a
  -- silently empty page.
  if v_without_category and p_category_id is not null then
    raise exception 'category and without-category cannot both be requested'
      using errcode = '22023';
  end if;

  -- An inverted range would silently return nothing, which reads exactly like
  -- "this household has no transactions". Refuse instead.
  if p_date_from is not null and p_date_to is not null and p_date_from > p_date_to then
    raise exception 'the date range starts after it ends'
      using errcode = '22023';
  end if;

  -- The cap is enforced HERE, not only in the client: a caller asking for
  -- 100000 rows gets 100. `least`/`greatest` normalise rather than refuse, so
  -- a harmless out-of-range value does not become an error page.
  v_limit := least(greatest(coalesce(p_limit, 100), 1), 100);

  -- ---------------------------------------------------------------------
  -- The search term.
  --
  -- Folded through the SAME function the stored columns are generated from,
  -- so the two sides of the comparison can never drift apart. A term that is
  -- empty, whitespace-only or null is NOT a search for the empty string — it
  -- is the absence of a search, and the whole clause disappears.
  --
  -- The folded text is then escaped before it becomes a LIKE pattern.
  -- Without this a merchant name containing `%` would match everything and
  -- `_` would match any single character: the user would be typing wildcard
  -- syntax without knowing it, and a search for a literal "50%" would return
  -- the entire household. Backslash is escaped FIRST, or it would re-escape
  -- the escapes added after it. Everything here is parameterised — there is
  -- no dynamic SQL anywhere in this function.
  -- ---------------------------------------------------------------------
  -- NOT btrim(): its one-argument form strips SPACES only, so a term of
  -- tabs or newlines would survive as a real search for whitespace. The
  -- client trims with JavaScript .trim(), which strips every whitespace
  -- character, and this must agree with it.
  v_search := public.transaction_search_key(
    regexp_replace(coalesce(p_search, ''), '^\s+|\s+$', '', 'g')
  );

  if v_search is null or v_search = '' then
    v_pattern := null;
  else
    v_pattern := '%' ||
      replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') ||
      '%';
  end if;

  -- Membership. RLS would already return zero rows for a household the caller
  -- is not in; this turns that silence into an explicit refusal.
  if not exists (
    select 1
    from public.household_members m
    where m.household_id = p_household_id
      and m.user_id = v_uid
  ) then
    raise exception 'not a member of this household'
      using errcode = '42501';
  end if;

  -- A valid household id must not be pairable with someone else's account or
  -- category id. Without these two checks a member of household A could probe
  -- for the existence of B's rows by watching which filters return nothing.
  if p_account_id is not null and not exists (
    select 1
    from public.accounts a
    where a.id = p_account_id
      and a.household_id = p_household_id
  ) then
    raise exception 'account does not belong to this household'
      using errcode = '42501';
  end if;

  if p_category_id is not null and not exists (
    select 1
    from public.categories c
    where c.id = p_category_id
      and c.household_id = p_household_id
  ) then
    raise exception 'category does not belong to this household'
      using errcode = '42501';
  end if;

  return query
  select
    t.id, t.type, t.status, t.source, t.account_id, t.category_id,
    t.amount::numeric(20, 4)::text, t.currency, t.to_account_id,
    t.to_amount::numeric(20, 4)::text, t.to_currency,
    t.merchant, t.description, t.occurred_at, t.created_at,
    t.base_amount::numeric(20, 4)::text, t.is_archived
  from public.transactions t
  where t.household_id = p_household_id
    -- Archived rows are never in the general list. Pending AND cleared both
    -- are: this is a ledger of record, not a settled-only view.
    and t.is_archived = false
    and (
      p_cursor_id is null
      or (t.occurred_at, t.created_at, t.id)
         < (p_cursor_occurred_at, p_cursor_created_at, p_cursor_id)
    )
    -- A transfer belongs to BOTH of its accounts, so filtering by either must
    -- find it — and find it exactly once, which is why this is a predicate
    -- rather than a union over the legs.
    and (
      p_account_id is null
      or t.account_id = p_account_id
      or t.to_account_id = p_account_id
    )
    and (p_category_id is null or t.category_id = p_category_id)
    and (not v_without_category or t.category_id is null)
    and (p_type is null or t.type = p_type)
    -- Same reasoning as the account leg: a cross-currency transfer really does
    -- involve both currencies. Nothing is converted to make them comparable.
    and (
      p_currency is null
      or t.currency = p_currency
      or t.to_currency = p_currency
    )
    -- Inclusive on both ends, compared as stored. No upper bound is imposed
    -- beyond the caller's: a future-dated transaction is a real entry in a
    -- ledger of record and must be visible.
    and (p_date_from is null or t.occurred_at >= p_date_from)
    and (p_date_to is null or t.occurred_at <= p_date_to)
    -- Merchant OR description — the same two fields the client-side filter
    -- has always searched, and no others. Amount, currency, category, type,
    -- account name, id, and every other table's text stay unsearchable,
    -- exactly as before. A row whose merchant and description are both null
    -- simply never matches, rather than matching everything.
    and (
      v_pattern is null
      or t.merchant_search like v_pattern escape '\'
      or t.description_search like v_pattern escape '\'
    )
  order by t.occurred_at desc, t.created_at desc, t.id desc
  limit v_limit + 1;
end;
$function$;

revoke all on function public.list_transactions_page(uuid, integer, date, timestamptz, uuid, uuid, uuid, boolean, text, text, date, date, text) from public, anon;
grant execute on function public.list_transactions_page(uuid, integer, date, timestamptz, uuid, uuid, uuid, boolean, text, text, date, date, text) to authenticated;

comment on function public.list_transactions_page(uuid, integer, date, timestamptz, uuid, uuid, uuid, boolean, text, text, date, date, text) is
  'Gate 9b-e-i — one keyset page of a household''s transactions, newest '
  'first, ordered by (occurred_at, created_at, id) desc. Money crosses as '
  'numeric(20,4)::text so PostgREST cannot serialise it as a JSON number '
  'and lose precision to an IEEE double. Returns limit + 1 rows so the '
  'caller detects truncation from a sentinel instead of a count. The six '
  'structural filters AND the text search are applied here, in the '
  'database, over the whole household. A transfer appears exactly once. '
  'security invoker: RLS remains the isolation boundary.';

-- ---------------------------------------------------------------------------
-- get_transactions_by_ids
-- ---------------------------------------------------------------------------
drop function if exists public.get_transactions_by_ids(uuid, uuid[]);

CREATE OR REPLACE FUNCTION public.get_transactions_by_ids(p_household_id uuid, p_transaction_ids uuid[])
 RETURNS TABLE(id uuid, type text, status text, source text, account_id uuid, category_id uuid, amount text, currency text, to_account_id uuid, to_amount text, to_currency text, merchant text, description text, occurred_at date, created_at timestamp with time zone, base_amount text, is_archived boolean)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_ids uuid[];
begin
  if v_uid is null then
    raise exception 'authentication required'
      using errcode = '28000';
  end if;

  if p_household_id is null or p_transaction_ids is null then
    raise exception 'household and transaction ids are required'
      using errcode = '22023';
  end if;

  -- Deduplicated and null-stripped before the cap is measured, so a caller
  -- repeating one id a thousand times is not refused for it.
  select coalesce(array_agg(distinct x), '{}'::uuid[])
    into v_ids
  from unnest(p_transaction_ids) as x
  where x is not null;

  -- RECON_LIMITS.effects (1000) + RECON_LIMITS.matches (500).
  if array_length(v_ids, 1) > 1500 then
    raise exception 'at most 1500 transaction ids may be requested at once'
      using errcode = '22023';
  end if;

  if not exists (
    select 1
    from public.household_members m
    where m.household_id = p_household_id
      and m.user_id = v_uid
  ) then
    raise exception 'not a member of this household'
      using errcode = '42501';
  end if;

  return query
  select
    t.id, t.type, t.status, t.source, t.account_id, t.category_id,
    t.amount::numeric(20, 4)::text, t.currency, t.to_account_id,
    t.to_amount::numeric(20, 4)::text, t.to_currency,
    t.merchant, t.description, t.occurred_at, t.created_at,
    t.base_amount::numeric(20, 4)::text, t.is_archived
  from public.transactions t
  where t.household_id = p_household_id
    -- Parity with the list this replaces: it excluded archived rows, so a
    -- candidate's enrichment must not start appearing for archived ones.
    and t.is_archived = false
    and t.id = any (v_ids);
end;
$function$;

revoke all on function public.get_transactions_by_ids(uuid, uuid[]) from public, anon;
grant execute on function public.get_transactions_by_ids(uuid, uuid[]) to authenticated;

comment on function public.get_transactions_by_ids(uuid, uuid[]) is
  'Gate 9b-e-i — transactions by id, household-scoped and non-archived, for '
  'the reconciliation enrichment join (finding F-9b-e-e-2). Money crosses '
  'as numeric(20,4)::text. Ids are deduplicated and capped at 1500 '
  '(RECON_LIMITS.effects + matches). Changes no score, no reason and no '
  'candidate eligibility.';

-- ---------------------------------------------------------------------------
-- list_account_ledger_page
-- ---------------------------------------------------------------------------
drop function if exists public.list_account_ledger_page(
  uuid, uuid, integer, date, timestamptz, uuid
);

CREATE OR REPLACE FUNCTION public.list_account_ledger_page(p_household_id uuid, p_account_id uuid, p_limit integer DEFAULT 100, p_cursor_occurred_at date DEFAULT NULL::date, p_cursor_created_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_cursor_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, type text, status text, source text, account_id uuid, category_id uuid, amount text, currency text, to_account_id uuid, to_amount text, to_currency text, merchant text, description text, occurred_at date, created_at timestamp with time zone, base_amount text, is_archived boolean)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_limit integer;
  v_cursor_parts integer;
begin
  if v_uid is null then
    raise exception 'authentication required'
      using errcode = '28000';
  end if;

  if p_household_id is null or p_account_id is null then
    raise exception 'household and account are required'
      using errcode = '22023';
  end if;

  -- A cursor is a POSITION, and a position needs all three coordinates. A
  -- partial cursor would silently degrade the keyset to a weaker comparison
  -- and start skipping rows at a tie, so it is refused outright.
  v_cursor_parts :=
    (case when p_cursor_occurred_at is null then 0 else 1 end) +
    (case when p_cursor_created_at is null then 0 else 1 end) +
    (case when p_cursor_id is null then 0 else 1 end);

  if v_cursor_parts not in (0, 3) then
    raise exception 'cursor must supply occurred_at, created_at and id together, or none'
      using errcode = '22023';
  end if;

  -- The cap is enforced HERE, not only in the client: a caller asking for
  -- 100000 rows gets 100. `least`/`greatest` normalise rather than refuse,
  -- which keeps a harmless out-of-range value from becoming an error page.
  v_limit := least(greatest(coalesce(p_limit, 100), 1), 100);

  -- Membership check. RLS would already return zero rows for a household the
  -- caller is not in; this turns that silence into an explicit refusal.
  if not exists (
    select 1
    from public.household_members m
    where m.household_id = p_household_id
      and m.user_id = v_uid
  ) then
    raise exception 'not a member of this household'
      using errcode = '42501';
  end if;

  -- The account must belong to the household being asked about, so a valid
  -- household id cannot be paired with someone else's account id.
  if not exists (
    select 1
    from public.accounts a
    where a.id = p_account_id
      and a.household_id = p_household_id
  ) then
    raise exception 'account does not belong to this household'
      using errcode = '42501';
  end if;

  return query
  with page as (
    -- Branch 1 — the account is the SOURCE leg.
    (
      select
        t.id, t.type, t.status, t.source, t.account_id, t.category_id,
        t.amount, t.currency, t.to_account_id, t.to_amount, t.to_currency,
        t.merchant, t.description, t.occurred_at, t.created_at,
        t.base_amount, t.is_archived
      from public.transactions t
      where t.household_id = p_household_id
        and t.is_archived = false
        and t.account_id = p_account_id
        and (
          p_cursor_id is null
          or (t.occurred_at, t.created_at, t.id)
             < (p_cursor_occurred_at, p_cursor_created_at, p_cursor_id)
        )
      order by t.occurred_at desc, t.created_at desc, t.id desc
      limit v_limit + 1
    )
    union all
    -- Branch 2 — the account is the DESTINATION leg of a transfer.
    --
    -- `union all`, never `union`: deduplication would be a silent, sorting
    -- operation, and it is not needed. The `transactions_transfer_shape`
    -- constraint requires `to_account_id <> account_id`, so no single row can
    -- satisfy both branches for the same account. A transfer therefore appears
    -- exactly once in this account's ledger, carrying that account's own leg.
    (
      select
        t.id, t.type, t.status, t.source, t.account_id, t.category_id,
        t.amount, t.currency, t.to_account_id, t.to_amount, t.to_currency,
        t.merchant, t.description, t.occurred_at, t.created_at,
        t.base_amount, t.is_archived
      from public.transactions t
      where t.household_id = p_household_id
        and t.is_archived = false
        and t.to_account_id = p_account_id
        and (
          p_cursor_id is null
          or (t.occurred_at, t.created_at, t.id)
             < (p_cursor_occurred_at, p_cursor_created_at, p_cursor_id)
        )
      order by t.occurred_at desc, t.created_at desc, t.id desc
      limit v_limit + 1
    )
  )
  -- Each branch is capped at `v_limit + 1`, so the union holds at most
  -- `2 * (v_limit + 1)` rows; ordering and the final cap are applied to the
  -- union, which is what makes the merged result correct.
  select
    page.id, page.type, page.status, page.source, page.account_id,
    page.category_id, page.amount::numeric(20, 4)::text, page.currency, page.to_account_id,
    page.to_amount::numeric(20, 4)::text, page.to_currency, page.merchant, page.description,
    page.occurred_at, page.created_at, page.base_amount::numeric(20, 4)::text, page.is_archived
  from page
  order by page.occurred_at desc, page.created_at desc, page.id desc
  limit v_limit + 1;
end;
$function$;

revoke all on function public.list_account_ledger_page(uuid, uuid, integer, date, timestamptz, uuid) from public, anon;
grant execute on function public.list_account_ledger_page(uuid, uuid, integer, date, timestamptz, uuid) to authenticated;

comment on function public.list_account_ledger_page(uuid, uuid, integer, date, timestamptz, uuid) is
  'Gate 9b-e-i — one keyset page of an account''s ledger, newest first, '
  'ordered by (occurred_at, created_at, id) desc. Money crosses as '
  'numeric(20,4)::text. Returns limit + 1 rows so the caller can detect '
  'truncation from a sentinel instead of a count. Both transfer legs are '
  'covered by a UNION ALL; the transactions_transfer_shape constraint '
  'guarantees no row can appear twice for one account. security invoker: '
  'RLS remains the isolation boundary.';
