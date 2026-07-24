-- Etapa 4C — a verified receipt becomes an accounting transaction, atomically.
-- Only STRUCTURED, user-confirmed data is stored: never the photo, an object
-- URL/blob/base64, the raw OCR text or its evidence. Money is numeric (never
-- float); the receipt→account and account→base rates are kept SEPARATELY and
-- carry full provenance. Every table has RLS, explicit Data-API grants, no
-- DELETE from clients, an immutable household_id, and writes flow ONLY through
-- the RPCs (a session-context guard blocks direct data-API writes). No SECURITY
-- DEFINER anywhere.

-- ===========================================================================
-- 1. receipts — one confirmed receipt, 1:1 with its expense transaction.
-- ===========================================================================
create table public.receipts (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  transaction_id uuid not null references public.transactions (id) on delete restrict,

  -- Dedup / audit fingerprints (never the image itself).
  image_sha256 text not null check (image_sha256 ~ '^[0-9a-f]{64}$'),
  content_fingerprint text not null check (char_length(content_fingerprint) between 8 and 200),

  merchant text check (merchant is null or char_length(merchant) <= 160),
  description text check (description is null or char_length(description) <= 500),
  receipt_date date not null,
  receipt_currency text not null check (receipt_currency ~ '^[A-Z]{3}$'),
  receipt_total numeric(20, 4) not null check (receipt_total > 0),
  subtotal numeric(20, 4) check (subtotal is null or subtotal >= 0),
  tax numeric(20, 4) check (tax is null or tax >= 0),
  discount numeric(20, 4) check (discount is null or discount >= 0),
  tip numeric(20, 4) check (tip is null or tip >= 0),

  -- The account leg: the receipt total converted into (or actually charged in)
  -- the account currency. This equals the transaction amount.
  account_currency text not null check (account_currency ~ '^[A-Z]{3}$'),
  account_charge_amount numeric(20, 4) not null check (account_charge_amount > 0),

  -- receipt → account FX snapshot (kept SEPARATE from the transaction's
  -- account → base snapshot). IDENTITY when the currencies match.
  receipt_exchange_rate numeric(30, 12) check (receipt_exchange_rate is null or receipt_exchange_rate > 0),
  receipt_exchange_rate_origin text check (receipt_exchange_rate_origin is null or receipt_exchange_rate_origin in
    ('NBM', 'ECB', 'FRANKFURTER_BLEND', 'BANK_ACTUAL', 'MANUAL', 'IDENTITY')),
  receipt_fx_rate_id uuid references public.fx_rates (id) on delete set null,
  receipt_exchange_rate_date date,
  receipt_exchange_rate_provider text check (receipt_exchange_rate_provider is null or char_length(receipt_exchange_rate_provider) <= 60),

  ocr_locale text check (ocr_locale is null or char_length(ocr_locale) <= 40),
  client_request_id uuid not null,
  possible_duplicate_confirmed boolean not null default false,
  is_archived boolean not null default false,
  created_by uuid not null references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint receipts_same_currency_identity check (
    receipt_currency <> account_currency
    or (receipt_exchange_rate_origin is null or receipt_exchange_rate_origin = 'IDENTITY')
  ),
  -- Composite key so children can enforce same-household by FK.
  constraint receipts_id_household_uk unique (id, household_id),
  constraint receipts_transaction_uk unique (transaction_id),
  constraint receipts_client_request_uk unique (client_request_id)
);
-- One ACTIVE receipt per image per household — the exact-duplicate guarantee.
create unique index receipts_household_image_active_uk
  on public.receipts (household_id, image_sha256) where is_archived = false;
create index receipts_household_idx on public.receipts (household_id);
create index receipts_transaction_idx on public.receipts (transaction_id);
create index receipts_fx_rate_idx on public.receipts (receipt_fx_rate_id);
create index receipts_household_date_idx on public.receipts (household_id, receipt_date desc);
create index receipts_fingerprint_idx on public.receipts (household_id, content_fingerprint) where is_archived = false;

comment on table public.receipts is 'Etapa 4C — confirmed receipt data (never the photo or raw OCR), 1:1 with an expense transaction.';

-- ===========================================================================
-- 2. receipt_items — confirmed line items (max 200 per receipt).
-- ===========================================================================
create table public.receipt_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null,
  receipt_id uuid not null,
  position int not null check (position >= 0 and position < 200),
  description text not null check (char_length(description) between 1 and 200),
  quantity numeric(20, 4) check (quantity is null or quantity >= 0),
  unit_price numeric(20, 4) check (unit_price is null or unit_price >= 0),
  line_total numeric(20, 4) check (line_total is null or line_total >= 0),
  created_at timestamptz not null default now(),
  constraint receipt_items_receipt_household_fk
    foreign key (receipt_id, household_id) references public.receipts (id, household_id) on delete cascade,
  constraint receipt_items_position_uk unique (receipt_id, position)
);
create index receipt_items_receipt_idx on public.receipt_items (receipt_id);
create index receipt_items_household_idx on public.receipt_items (household_id);

-- ===========================================================================
-- 3. receipt_audit_events — append-only trail (create / edit / archive / restore).
-- ===========================================================================
create table public.receipt_audit_events (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null,
  receipt_id uuid not null,
  event_type text not null check (event_type in ('created', 'edited', 'archived', 'restored')),
  actor uuid not null references auth.users (id) on delete restrict,
  detail jsonb not null default '{}'
    check (jsonb_typeof(detail) = 'object' and pg_column_size(detail) <= 2048),
  created_at timestamptz not null default now(),
  constraint receipt_audit_receipt_household_fk
    foreign key (receipt_id, household_id) references public.receipts (id, household_id) on delete cascade
);
create index receipt_audit_receipt_idx on public.receipt_audit_events (receipt_id, created_at);
create index receipt_audit_household_idx on public.receipt_audit_events (household_id);

-- ===========================================================================
-- 4. Triggers: updated_at, immutable household_id, RPC-only write guard.
-- ===========================================================================
create trigger receipts_set_updated_at before update on public.receipts
  for each row execute function public.set_updated_at();
create trigger receipts_forbid_household_change before update on public.receipts
  for each row execute function public.forbid_household_change();
create trigger receipt_items_forbid_household_change before update on public.receipt_items
  for each row execute function public.forbid_household_change();

-- Writes to the receipt tables are allowed only from the receipt RPCs, which set
-- a transaction-local context flag. Direct data-API writes are refused even
-- though the grants exist (SECURITY INVOKER keeps RLS in force for reads).
create or replace function public.guard_receipt_rpc_only()
  returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if current_setting('app.receipt_ctx', true) is distinct from 'on' then
    raise exception 'receipt tables are written only through the receipt RPCs';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
revoke all on function public.guard_receipt_rpc_only() from public, anon, authenticated;
create trigger receipts_rpc_only before insert or update on public.receipts
  for each row execute function public.guard_receipt_rpc_only();
create trigger receipt_items_rpc_only before insert or update or delete on public.receipt_items
  for each row execute function public.guard_receipt_rpc_only();
create trigger receipt_audit_rpc_only before insert or update on public.receipt_audit_events
  for each row execute function public.guard_receipt_rpc_only();

-- ===========================================================================
-- 5. RLS + explicit Data-API grants (new tables are NOT auto-exposed).
--    Members SELECT; owner/admin/member may write, but only via the RPC path
--    (the guard above). Viewers are read-only. anon gets nothing. No DELETE.
-- ===========================================================================
alter table public.receipts enable row level security;
alter table public.receipt_items enable row level security;
alter table public.receipt_audit_events enable row level security;

revoke all on table public.receipts from anon, authenticated;
revoke all on table public.receipt_items from anon, authenticated;
revoke all on table public.receipt_audit_events from anon, authenticated;
grant select, insert, update on table public.receipts to authenticated;
grant select, insert, update, delete on table public.receipt_items to authenticated;
grant select, insert on table public.receipt_audit_events to authenticated;

-- receipts ------------------------------------------------------------------
create policy receipts_select on public.receipts
  for select to authenticated
  using (exists (
    select 1 from public.household_members m
    where m.household_id = receipts.household_id and m.user_id = (select auth.uid())
  ));
create policy receipts_insert on public.receipts
  for insert to authenticated
  with check (exists (
    select 1 from public.household_members m
    where m.household_id = receipts.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')
  ));
create policy receipts_update on public.receipts
  for update to authenticated
  using (exists (
    select 1 from public.household_members m
    where m.household_id = receipts.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')
  ))
  with check (exists (
    select 1 from public.household_members m
    where m.household_id = receipts.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')
  ));

-- receipt_items -------------------------------------------------------------
create policy receipt_items_select on public.receipt_items
  for select to authenticated
  using (exists (
    select 1 from public.household_members m
    where m.household_id = receipt_items.household_id and m.user_id = (select auth.uid())
  ));
create policy receipt_items_insert on public.receipt_items
  for insert to authenticated
  with check (exists (
    select 1 from public.household_members m
    where m.household_id = receipt_items.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')
  ));
create policy receipt_items_update on public.receipt_items
  for update to authenticated
  using (exists (
    select 1 from public.household_members m
    where m.household_id = receipt_items.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')
  ))
  with check (exists (
    select 1 from public.household_members m
    where m.household_id = receipt_items.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')
  ));
create policy receipt_items_delete on public.receipt_items
  for delete to authenticated
  using (exists (
    select 1 from public.household_members m
    where m.household_id = receipt_items.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')
  ));

-- receipt_audit_events (append-only: SELECT for members, INSERT for writers) --
create policy receipt_audit_select on public.receipt_audit_events
  for select to authenticated
  using (exists (
    select 1 from public.household_members m
    where m.household_id = receipt_audit_events.household_id and m.user_id = (select auth.uid())
  ));
create policy receipt_audit_insert on public.receipt_audit_events
  for insert to authenticated
  with check (exists (
    select 1 from public.household_members m
    where m.household_id = receipt_audit_events.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')
  ));

-- ===========================================================================
-- 6. record_receipt_expense — atomically create the expense transaction, the
--    receipt, its items and the audit event. Idempotent (client_request_id),
--    concurrency-safe, validates FX snapshots + the charge formula exactly, and
--    handles exact + possible duplicates. Returns {receipt_id, transaction_id,
--    duplicate}.
-- ===========================================================================
create or replace function public.record_receipt_expense(
  p_client_request_id uuid,
  p_account_id uuid,
  p_category_id uuid,
  p_status text,
  p_note text,
  p_merchant text,
  p_description text,
  p_receipt_date date,
  p_receipt_currency text,
  p_receipt_total text,
  p_subtotal text,
  p_tax text,
  p_discount text,
  p_tip text,
  p_account_charge_amount text,
  p_account_decimals int,
  p_receipt_rate text,
  p_receipt_rate_origin text,
  p_receipt_fx_rate_id uuid,
  p_receipt_rate_date date,
  p_receipt_provider text,
  p_base_rate text,
  p_base_rate_origin text,
  p_base_fx_rate_id uuid,
  p_base_rate_date date,
  p_base_provider text,
  p_image_sha256 text,
  p_content_fingerprint text,
  p_ocr_locale text,
  p_possible_duplicate_confirmed boolean,
  p_items jsonb
) returns jsonb
  language plpgsql
  security invoker
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_acct public.accounts;
  v_household uuid;
  v_dec int := least(4, greatest(0, coalesce(p_account_decimals, 2)));
  v_total numeric(20, 4) := p_receipt_total::numeric(20, 4);
  v_charge numeric(20, 4) := p_account_charge_amount::numeric(20, 4);
  v_rc_rate numeric(30, 12);
  v_rc_origin text;
  v_snap numeric(30, 12);
  v_txn uuid;
  v_receipt uuid;
  v_existing_receipt uuid;
  v_existing_txn uuid;
  v_item jsonb;
  v_pos int := 0;
  v_count int := 0;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;

  -- Fast idempotency path (a plain retry returns the same ids).
  select id, transaction_id into v_existing_receipt, v_existing_txn
    from public.receipts where client_request_id = p_client_request_id;
  if v_existing_receipt is not null then
    return jsonb_build_object('receipt_id', v_existing_receipt, 'transaction_id', v_existing_txn, 'duplicate', 'idempotent');
  end if;

  -- Lock the account: serializes concurrent inserts for the same account and
  -- re-checks idempotency + exact duplicate under the lock.
  select * into v_acct from public.accounts where id = p_account_id for update;
  if v_acct.id is null then raise exception 'account not found'; end if;
  v_household := v_acct.household_id;

  if not exists (
    select 1 from public.household_members m
    where m.household_id = v_household and m.user_id = v_uid
      and m.role in ('owner', 'admin', 'member')
  ) then
    raise exception 'not a writable member of this household';
  end if;
  if v_acct.is_archived then raise exception 'account is archived'; end if;

  -- Re-check idempotency under the lock.
  select id, transaction_id into v_existing_receipt, v_existing_txn
    from public.receipts where client_request_id = p_client_request_id;
  if v_existing_receipt is not null then
    return jsonb_build_object('receipt_id', v_existing_receipt, 'transaction_id', v_existing_txn, 'duplicate', 'idempotent');
  end if;

  -- Exact duplicate: same image already recorded (active) → reuse it, no new row.
  select id, transaction_id into v_existing_receipt, v_existing_txn
    from public.receipts
    where household_id = v_household and image_sha256 = p_image_sha256 and is_archived = false;
  if v_existing_receipt is not null then
    return jsonb_build_object('receipt_id', v_existing_receipt, 'transaction_id', v_existing_txn, 'duplicate', 'exact');
  end if;

  -- Possible duplicate: same merchant/date/currency/total fingerprint. Needs an
  -- explicit confirmation to proceed (two real purchases can share a total).
  if not coalesce(p_possible_duplicate_confirmed, false) and exists (
    select 1 from public.receipts
    where household_id = v_household and content_fingerprint = p_content_fingerprint and is_archived = false
  ) then
    raise exception 'possible_duplicate_requires_confirmation';
  end if;

  -- Category (optional) must be an expense category of this household.
  if p_category_id is not null then
    if not exists (
      select 1 from public.categories c
      where c.id = p_category_id and c.household_id = v_household and c.kind = 'expense'
    ) then
      raise exception 'category is not an expense category of this household';
    end if;
  end if;

  if p_status is null or p_status not in ('pending', 'cleared') then
    raise exception 'invalid status';
  end if;
  if v_total <= 0 or v_charge <= 0 then raise exception 'amounts must be positive'; end if;
  if p_receipt_currency !~ '^[A-Z]{3}$' then raise exception 'invalid receipt currency'; end if;

  -- receipt → account FX (validated exactly; never invented).
  if p_receipt_currency = v_acct.currency then
    if v_charge <> v_total then raise exception 'same-currency charge must equal the receipt total'; end if;
    v_rc_origin := 'IDENTITY';
    v_rc_rate := 1;
    if p_receipt_fx_rate_id is not null then raise exception 'identity carries no fx snapshot'; end if;
  else
    v_rc_origin := p_receipt_rate_origin;
    if v_rc_origin is null then raise exception 'a cross-currency receipt needs a rate origin'; end if;
    if v_rc_origin in ('NBM', 'ECB', 'FRANKFURTER_BLEND') then
      if p_receipt_fx_rate_id is null then raise exception 'a provider receipt rate needs a linked fx_rate'; end if;
      select rate into v_snap from public.fx_rates where id = p_receipt_fx_rate_id;
      if v_snap is null then raise exception 'linked receipt fx_rate not found'; end if;
      v_rc_rate := p_receipt_rate::numeric(30, 12);
      if round(v_snap, 8) is distinct from round(v_rc_rate, 8) then
        raise exception 'receipt rate does not match the linked snapshot';
      end if;
      if v_charge <> round((v_total * v_rc_rate)::numeric, v_dec) then
        raise exception 'charge does not match total x rate';
      end if;
    elsif v_rc_origin = 'BANK_ACTUAL' then
      if p_receipt_fx_rate_id is not null then raise exception 'a bank rate carries no fx snapshot'; end if;
      -- The charged amount is authoritative; the effective rate is derived exactly.
      v_rc_rate := round((v_charge / v_total)::numeric, 12);
    elsif v_rc_origin = 'MANUAL' then
      if p_receipt_fx_rate_id is not null then raise exception 'a manual rate carries no fx snapshot'; end if;
      v_rc_rate := p_receipt_rate::numeric(30, 12);
      if v_rc_rate <= 0 then raise exception 'a manual rate must be positive'; end if;
      if v_charge <> round((v_total * v_rc_rate)::numeric, v_dec) then
        raise exception 'charge does not match total x rate';
      end if;
    else
      raise exception 'invalid receipt rate origin';
    end if;
  end if;

  -- The write path is now open (guarded tables).
  perform set_config('app.receipt_ctx', 'on', true);

  -- Expense transaction (account currency). The account → base snapshot uses the
  -- existing 3C.6 columns + their guard; same-currency stays 1:1 via the trigger.
  insert into public.transactions (
    household_id, type, status, source, account_id, category_id,
    amount, currency, occurred_at, merchant, description, client_request_id,
    exchange_rate, exchange_rate_origin, fx_rate_id, exchange_rate_date, exchange_rate_provider
  ) values (
    v_household, 'expense', p_status, 'receipt', p_account_id, p_category_id,
    v_charge, v_acct.currency, p_receipt_date, p_merchant, p_note, p_client_request_id,
    case when p_base_rate is null then null else p_base_rate::numeric(20, 8) end,
    p_base_rate_origin, p_base_fx_rate_id, p_base_rate_date, p_base_provider
  ) returning id into v_txn;

  insert into public.receipts (
    household_id, transaction_id, image_sha256, content_fingerprint,
    merchant, description, receipt_date, receipt_currency, receipt_total,
    subtotal, tax, discount, tip, account_currency, account_charge_amount,
    receipt_exchange_rate, receipt_exchange_rate_origin, receipt_fx_rate_id,
    receipt_exchange_rate_date, receipt_exchange_rate_provider,
    ocr_locale, client_request_id, possible_duplicate_confirmed, created_by
  ) values (
    v_household, v_txn, p_image_sha256, p_content_fingerprint,
    p_merchant, p_description, p_receipt_date, p_receipt_currency, v_total,
    nullif(p_subtotal, '')::numeric(20, 4), nullif(p_tax, '')::numeric(20, 4),
    nullif(p_discount, '')::numeric(20, 4), nullif(p_tip, '')::numeric(20, 4),
    v_acct.currency, v_charge,
    v_rc_rate, v_rc_origin, p_receipt_fx_rate_id, p_receipt_rate_date, p_receipt_provider,
    p_ocr_locale, p_client_request_id, coalesce(p_possible_duplicate_confirmed, false), v_uid
  ) returning id into v_receipt;

  -- Line items (bounded; nothing invented).
  for v_item in select value from jsonb_array_elements(coalesce(p_items, '[]'::jsonb))
  loop
    v_count := v_count + 1;
    if v_count > 200 then raise exception 'a receipt cannot have more than 200 items'; end if;
    insert into public.receipt_items (
      household_id, receipt_id, position, description, quantity, unit_price, line_total
    ) values (
      v_household, v_receipt, v_pos, left(coalesce(v_item->>'description', ''), 200),
      nullif(v_item->>'quantity', '')::numeric(20, 4),
      nullif(v_item->>'unit_price', '')::numeric(20, 4),
      nullif(v_item->>'line_total', '')::numeric(20, 4)
    );
    v_pos := v_pos + 1;
  end loop;

  insert into public.receipt_audit_events (household_id, receipt_id, event_type, actor, detail)
  values (v_household, v_receipt, 'created', v_uid,
    jsonb_build_object('transaction_id', v_txn, 'charge', v_charge, 'origin', v_rc_origin));

  return jsonb_build_object('receipt_id', v_receipt, 'transaction_id', v_txn, 'duplicate', 'none');
exception when unique_violation then
  -- A concurrent call with the same request id won the race: return its ids.
  select id, transaction_id into v_existing_receipt, v_existing_txn
    from public.receipts where client_request_id = p_client_request_id;
  if v_existing_receipt is not null then
    return jsonb_build_object('receipt_id', v_existing_receipt, 'transaction_id', v_existing_txn, 'duplicate', 'idempotent');
  end if;
  raise;
end;
$$;
revoke all on function public.record_receipt_expense(uuid, uuid, uuid, text, text, text, text, date, text, text, text, text, text, text, text, int, text, text, uuid, date, text, text, text, uuid, date, text, text, text, text, boolean, jsonb) from public, anon;
grant execute on function public.record_receipt_expense(uuid, uuid, uuid, text, text, text, text, date, text, text, text, text, text, text, text, int, text, text, uuid, date, text, text, text, uuid, date, text, text, text, text, boolean, jsonb) to authenticated;

-- ===========================================================================
-- 7. update_receipt_expense — edit the safe fields of a receipt and its
--    transaction atomically. A reconciled transaction is refused. Never touches
--    currencies, the account or the FX snapshot (those define the money).
-- ===========================================================================
create or replace function public.update_receipt_expense(
  p_receipt_id uuid,
  p_category_id uuid,
  p_status text,
  p_note text,
  p_merchant text,
  p_description text,
  p_receipt_date date,
  p_subtotal text,
  p_tax text,
  p_discount text,
  p_tip text,
  p_items jsonb
) returns void
  language plpgsql
  security invoker
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_r public.receipts;
  v_item jsonb;
  v_pos int := 0;
  v_count int := 0;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  select * into v_r from public.receipts where id = p_receipt_id for update;
  if v_r.id is null then raise exception 'receipt not found'; end if;
  if not exists (
    select 1 from public.household_members m
    where m.household_id = v_r.household_id and m.user_id = v_uid
      and m.role in ('owner', 'admin', 'member')
  ) then
    raise exception 'not a writable member of this household';
  end if;
  if v_r.is_archived then raise exception 'an archived receipt cannot be edited'; end if;
  -- A reconciled transaction cannot be modified (also enforced by the txn guard).
  if exists (
    select 1 from public.reconciliation_items ri
    join public.account_reconciliations rr on rr.id = ri.reconciliation_id
    where ri.transaction_id = v_r.transaction_id and ri.is_archived = false and rr.status = 'completed'
  ) then
    raise exception 'a reconciled receipt cannot be edited';
  end if;
  if p_status is null or p_status not in ('pending', 'cleared') then
    raise exception 'invalid status';
  end if;
  if p_category_id is not null and not exists (
    select 1 from public.categories c
    where c.id = p_category_id and c.household_id = v_r.household_id and c.kind = 'expense'
  ) then
    raise exception 'category is not an expense category of this household';
  end if;

  perform set_config('app.receipt_ctx', 'on', true);

  update public.receipts set
    merchant = p_merchant,
    description = p_description,
    receipt_date = p_receipt_date,
    subtotal = nullif(p_subtotal, '')::numeric(20, 4),
    tax = nullif(p_tax, '')::numeric(20, 4),
    discount = nullif(p_discount, '')::numeric(20, 4),
    tip = nullif(p_tip, '')::numeric(20, 4)
  where id = p_receipt_id;

  -- The transaction's editable, non-financial fields (occurred_at is guarded for
  -- a reconciled transaction — already refused above).
  update public.transactions set
    category_id = p_category_id,
    status = p_status,
    merchant = p_merchant,
    description = p_note,
    occurred_at = p_receipt_date
  where id = v_r.transaction_id;

  -- Replace the line items (position-stable).
  delete from public.receipt_items where receipt_id = p_receipt_id;
  for v_item in select value from jsonb_array_elements(coalesce(p_items, '[]'::jsonb))
  loop
    v_count := v_count + 1;
    if v_count > 200 then raise exception 'a receipt cannot have more than 200 items'; end if;
    insert into public.receipt_items (household_id, receipt_id, position, description, quantity, unit_price, line_total)
    values (v_r.household_id, p_receipt_id, v_pos, left(coalesce(v_item->>'description', ''), 200),
      nullif(v_item->>'quantity', '')::numeric(20, 4),
      nullif(v_item->>'unit_price', '')::numeric(20, 4),
      nullif(v_item->>'line_total', '')::numeric(20, 4));
    v_pos := v_pos + 1;
  end loop;

  insert into public.receipt_audit_events (household_id, receipt_id, event_type, actor, detail)
  values (v_r.household_id, p_receipt_id, 'edited', v_uid, jsonb_build_object('status', p_status));
end;
$$;
revoke all on function public.update_receipt_expense(uuid, uuid, text, text, text, text, date, text, text, text, text, jsonb) from public, anon;
grant execute on function public.update_receipt_expense(uuid, uuid, text, text, text, text, date, text, text, text, text, jsonb) to authenticated;

-- ===========================================================================
-- 8. archive_receipt / restore_receipt — reverse or reinstate a receipt and its
--    transaction atomically. A reconciled transaction refuses archival (the txn
--    guard). Restore is allowed only when the invariants still hold (active
--    account, no active exact duplicate). No physical delete.
-- ===========================================================================
create or replace function public.archive_receipt(p_receipt_id uuid)
  returns void language plpgsql security invoker set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_r public.receipts;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  select * into v_r from public.receipts where id = p_receipt_id for update;
  if v_r.id is null then raise exception 'receipt not found'; end if;
  if not exists (
    select 1 from public.household_members m
    where m.household_id = v_r.household_id and m.user_id = v_uid
      and m.role in ('owner', 'admin', 'member')
  ) then
    raise exception 'not a writable member of this household';
  end if;
  if v_r.is_archived then return; end if; -- already archived (idempotent)

  perform set_config('app.receipt_ctx', 'on', true);
  -- Archiving the transaction of a reconciled receipt raises in the txn guard.
  update public.transactions set is_archived = true where id = v_r.transaction_id;
  update public.receipts set is_archived = true where id = p_receipt_id;
  insert into public.receipt_audit_events (household_id, receipt_id, event_type, actor)
  values (v_r.household_id, p_receipt_id, 'archived', v_uid);
end;
$$;
revoke all on function public.archive_receipt(uuid) from public, anon;
grant execute on function public.archive_receipt(uuid) to authenticated;

create or replace function public.restore_receipt(p_receipt_id uuid)
  returns void language plpgsql security invoker set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_r public.receipts;
  v_acct public.accounts;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  select * into v_r from public.receipts where id = p_receipt_id for update;
  if v_r.id is null then raise exception 'receipt not found'; end if;
  if not exists (
    select 1 from public.household_members m
    where m.household_id = v_r.household_id and m.user_id = v_uid
      and m.role in ('owner', 'admin', 'member')
  ) then
    raise exception 'not a writable member of this household';
  end if;
  if not v_r.is_archived then return; end if; -- already active (idempotent)

  select a.* into v_acct from public.accounts a
    join public.transactions t on t.account_id = a.id where t.id = v_r.transaction_id;
  if v_acct.id is null then raise exception 'account not found'; end if;
  if v_acct.is_archived then raise exception 'the account is archived — restore it first'; end if;
  -- Another active receipt may now hold this image (would break the unique index).
  if exists (
    select 1 from public.receipts
    where household_id = v_r.household_id and image_sha256 = v_r.image_sha256
      and is_archived = false and id <> p_receipt_id
  ) then
    raise exception 'an active receipt already exists for this image';
  end if;

  perform set_config('app.receipt_ctx', 'on', true);
  update public.receipts set is_archived = false where id = p_receipt_id;
  update public.transactions set is_archived = false where id = v_r.transaction_id;
  insert into public.receipt_audit_events (household_id, receipt_id, event_type, actor)
  values (v_r.household_id, p_receipt_id, 'restored', v_uid);
end;
$$;
revoke all on function public.restore_receipt(uuid) from public, anon;
grant execute on function public.restore_receipt(uuid) to authenticated;
