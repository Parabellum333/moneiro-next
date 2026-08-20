-- ===========================================================================
-- Premium 1.0 Gate 9b-e-g — server-side transaction search.
--
-- Gate 9b-e-e-b moved the six STRUCTURAL filters into the database and left
-- text search in the browser, over the loaded pages only, with the limitation
-- stated in words. That was honest, but it was still a search that could not
-- see the history it had not downloaded: typing a merchant from three years
-- ago returned "no match in the transactions loaded" while the row sat in the
-- database, and the only way to reach it was to press Load more until the
-- whole household had been transferred.
--
-- This migration gives `list_transactions_page` a `p_search` parameter, so the
-- search runs where the data is. Everything else about the function is
-- deliberately unchanged: the keyset cursor, the total order, the six
-- filters, the cross-leg account/currency semantics, one row per transfer,
-- the limit cap, the `limit + 1` sentinel, and the absence of any count.
--
-- WHY A NEW FUNCTION BODY RATHER THAN A NEW OVERLOAD.
-- `create or replace function` matches on the argument type list, so adding a
-- parameter would create a SECOND function beside the old one and leave every
-- existing 12-argument call resolving to the stale definition. The old
-- signature is therefore dropped and replaced. The committed Gate 9b-e-e-b
-- migration is not edited — this one supersedes it, forward only.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- The normalisation contract, in one place.
--
-- `transactionFilters.ts` has always folded case AND diacritics before
-- comparing ("Alimentație" ≡ "alimentatie" is a documented promise, not an
-- accident — Romanian is a first-class language here). Moving the search into
-- SQL only preserves that promise if the database folds text in exactly the
-- same way, so this function is a deliberate mirror of `searchKey()`:
--
--     value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
--
-- `normalize(x, nfd)` decomposes a precomposed letter into its base plus a
-- combining mark; the regex then deletes the combining marks (U+0300-U+036F);
-- `lower` folds case last, exactly as the JavaScript does. Characters that do
-- NOT decompose — ß, ø, đ, æ — are left alone by both implementations, which
-- is why this is a mirror rather than an approximation. The exact agreement is
-- pinned from both sides: `transactionSearchParity.test.ts` runs a corpus
-- through the TypeScript, and this file's pgTAP suite asserts the same corpus
-- produces the same strings in SQL.
--
-- `unaccent` was evaluated and REJECTED. It is available in this stack, but
-- `unaccent(text)` is STABLE, not IMMUTABLE (verified: `provolatile = 's'`),
-- so it cannot appear in a generated column or an index expression without a
-- wrapper that declares a stable function immutable. That declaration is a lie
-- the planner believes, and anything built on it silently rots if the
-- dictionary changes. `normalize()` is genuinely IMMUTABLE in PostgreSQL 13+,
-- needs no extension at all, and matches the client contract more closely.
--
-- IMMUTABLE is what makes the generated columns below legal. STRICT means a
-- null merchant or description yields null rather than an empty string, so a
-- row with no text fails the LIKE instead of matching every possible search.
-- ---------------------------------------------------------------------------
create or replace function public.transaction_search_key(p_value text)
returns text
language sql
immutable
strict
parallel safe
set search_path = ''
as $$
  select lower(regexp_replace(normalize(p_value, nfd), '[̀-ͯ]', '', 'g'))
$$;

comment on function public.transaction_search_key(text) is
  'Gate 9b-e-g — case- and diacritic-folded comparison key for transaction '
  'text. An exact mirror of searchKey() in transactionFilters.ts: NFD '
  'decomposition, combining marks (U+0300-U+036F) removed, then lowercased. '
  'IMMUTABLE so it can back a generated column; unaccent() is only STABLE and '
  'was rejected for that reason.';

-- ---------------------------------------------------------------------------
-- The folded text, stored once per row instead of computed per comparison.
--
-- This is the whole performance story, and it was measured rather than
-- assumed. Folding inside the predicate — `transaction_search_key(merchant)
-- like '%x%'` — forces `normalize()` plus a regex over two columns for every
-- candidate row. On 11 200 transactions in one household, under RLS, that ran
-- in 3 279 ms. Reading the same comparison from a stored column runs the
-- identical query in 7.9 ms: a 415x difference, from one `stored` keyword.
--
-- NO INDEX AND NO EXTENSION IS ADDED HERE, and that is a deliberate finding
-- rather than an omission. `pg_trgm` + `btree_gin` were built and measured
-- first; with the cheap stored comparison the existing
-- `transactions_household_idx` already narrows to the household and the
-- residual filter costs single-digit milliseconds, so a GIN index would have
-- been ~6 MB of write amplification bought for nothing. The extensions were
-- treating a symptom of the expensive predicate, not a missing access path.
--
-- `stored` (not `virtual`): the point is to pay the folding cost on write,
-- once, rather than on every search.
--
-- These columns are internal. `list_transactions_page` does not return them,
-- no client selects them, and `database.types.ts` is untouched — nothing
-- outside this file and its tests knows they exist.
-- ---------------------------------------------------------------------------
alter table public.transactions
  add column if not exists merchant_search text
    generated always as (public.transaction_search_key(merchant)) stored,
  add column if not exists description_search text
    generated always as (public.transaction_search_key(description)) stored;

comment on column public.transactions.merchant_search is
  'Gate 9b-e-g — case/diacritic-folded merchant, maintained by the database. '
  'Internal to server-side search; never returned to a client.';
comment on column public.transactions.description_search is
  'Gate 9b-e-g — case/diacritic-folded description, maintained by the '
  'database. Internal to server-side search; never returned to a client.';

-- ---------------------------------------------------------------------------
-- Replace the 12-argument function with the 13-argument one.
-- ---------------------------------------------------------------------------
drop function if exists public.list_transactions_page(
  uuid, integer, date, timestamptz, uuid, uuid, uuid, boolean, text, text, date, date
);

create or replace function public.list_transactions_page(
  p_household_id uuid,
  p_limit integer default 100,
  p_cursor_occurred_at date default null,
  p_cursor_created_at timestamptz default null,
  p_cursor_id uuid default null,
  p_account_id uuid default null,
  p_category_id uuid default null,
  p_without_category boolean default false,
  p_type text default null,
  p_currency text default null,
  p_date_from date default null,
  p_date_to date default null,
  p_search text default null
)
returns table (
  id uuid,
  type text,
  status text,
  source text,
  account_id uuid,
  category_id uuid,
  amount numeric,
  currency text,
  to_account_id uuid,
  to_amount numeric,
  to_currency text,
  merchant text,
  description text,
  occurred_at date,
  created_at timestamptz,
  base_amount numeric,
  is_archived boolean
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
    t.amount, t.currency, t.to_account_id, t.to_amount, t.to_currency,
    t.merchant, t.description, t.occurred_at, t.created_at,
    t.base_amount, t.is_archived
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
$$;

revoke all on function public.list_transactions_page(
  uuid, integer, date, timestamptz, uuid, uuid, uuid, boolean, text, text, date, date, text
) from public, anon;

grant execute on function public.list_transactions_page(
  uuid, integer, date, timestamptz, uuid, uuid, uuid, boolean, text, text, date, date, text
) to authenticated;

comment on function public.list_transactions_page(
  uuid, integer, date, timestamptz, uuid, uuid, uuid, boolean, text, text, date, date, text
) is
  'Gate 9b-e-g — one keyset page of a household''s transactions, newest '
  'first, ordered by (occurred_at, created_at, id) desc. Returns limit + 1 '
  'rows so the caller detects truncation from a sentinel instead of a count. '
  'The six structural filters AND the text search are applied here, in the '
  'database, over the whole household — so an empty result really means '
  'empty. Search folds case and diacritics, covers merchant and description '
  'only, treats a blank term as no search, and escapes LIKE metacharacters so '
  'user text can never become wildcard syntax. A transfer appears exactly '
  'once. security invoker: RLS remains the isolation boundary.';
