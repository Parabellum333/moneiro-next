-- Gate 25: bounded, RLS-preserving reads for Documents/receipts.
-- These functions return only confirmed structured receipt data. Photos and
-- raw OCR remain absent from the schema and from every return surface.

create index receipts_household_page_idx
  on public.receipts (household_id, receipt_date desc, created_at desc, id desc);
create index receipts_household_active_page_idx
  on public.receipts (household_id, receipt_date desc, created_at desc, id desc)
  where not is_archived;
create index receipt_audit_events_page_idx
  on public.receipt_audit_events (receipt_id, created_at desc, id desc);

create or replace function public.list_receipts_page(
  p_household_id uuid,
  p_include_archived boolean default false,
  p_limit integer default 100,
  p_cursor_receipt_date date default null,
  p_cursor_created_at timestamptz default null,
  p_cursor_id uuid default null
)
returns table (
  id uuid,
  household_id uuid,
  transaction_id uuid,
  image_sha256 text,
  content_fingerprint text,
  merchant text,
  description text,
  receipt_date date,
  receipt_currency text,
  receipt_total text,
  subtotal text,
  tax text,
  discount text,
  tip text,
  account_currency text,
  account_charge_amount text,
  receipt_exchange_rate text,
  receipt_exchange_rate_origin text,
  receipt_fx_rate_id uuid,
  receipt_exchange_rate_date date,
  receipt_exchange_rate_provider text,
  ocr_locale text,
  possible_duplicate_confirmed boolean,
  is_archived boolean,
  created_by uuid,
  created_at timestamptz
)
language plpgsql security invoker set search_path = ''
as $$
begin
  if p_household_id is null then raise exception 'household id is required'; end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception using errcode = '22023', message = 'receipt page limit must be between 1 and 100';
  end if;
  if (p_cursor_receipt_date is null) <> (p_cursor_created_at is null)
     or (p_cursor_receipt_date is null) <> (p_cursor_id is null) then
    raise exception using errcode = '22023', message = 'receipt cursor must be complete';
  end if;

  if p_include_archived then
    return query
    select r.id, r.household_id, r.transaction_id, r.image_sha256,
      r.content_fingerprint, r.merchant, r.description, r.receipt_date,
      r.receipt_currency, r.receipt_total::text, r.subtotal::text, r.tax::text,
      r.discount::text, r.tip::text, r.account_currency,
      r.account_charge_amount::text, r.receipt_exchange_rate::text,
      r.receipt_exchange_rate_origin, r.receipt_fx_rate_id,
      r.receipt_exchange_rate_date, r.receipt_exchange_rate_provider,
      r.ocr_locale, r.possible_duplicate_confirmed, r.is_archived,
      r.created_by, r.created_at
    from public.receipts r
    where r.household_id = p_household_id
      and (p_cursor_receipt_date is null or
        (r.receipt_date, r.created_at, r.id) <
        (p_cursor_receipt_date, p_cursor_created_at, p_cursor_id))
    order by r.receipt_date desc, r.created_at desc, r.id desc
    limit p_limit + 1;
  else
    return query
    select r.id, r.household_id, r.transaction_id, r.image_sha256,
      r.content_fingerprint, r.merchant, r.description, r.receipt_date,
      r.receipt_currency, r.receipt_total::text, r.subtotal::text, r.tax::text,
      r.discount::text, r.tip::text, r.account_currency,
      r.account_charge_amount::text, r.receipt_exchange_rate::text,
      r.receipt_exchange_rate_origin, r.receipt_fx_rate_id,
      r.receipt_exchange_rate_date, r.receipt_exchange_rate_provider,
      r.ocr_locale, r.possible_duplicate_confirmed, r.is_archived,
      r.created_by, r.created_at
    from public.receipts r
    where r.household_id = p_household_id and not r.is_archived
      and (p_cursor_receipt_date is null or
        (r.receipt_date, r.created_at, r.id) <
        (p_cursor_receipt_date, p_cursor_created_at, p_cursor_id))
    order by r.receipt_date desc, r.created_at desc, r.id desc
    limit p_limit + 1;
  end if;
end;
$$;

create or replace function public.list_receipt_audit_events_page(
  p_household_id uuid,
  p_receipt_id uuid,
  p_limit integer default 50,
  p_cursor_created_at timestamptz default null,
  p_cursor_id uuid default null
)
returns table (
  id uuid,
  event_type text,
  actor uuid,
  detail jsonb,
  created_at timestamptz
)
language plpgsql security invoker set search_path = ''
as $$
begin
  if p_household_id is null or p_receipt_id is null then
    raise exception 'household id and receipt id are required';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception using errcode = '22023', message = 'receipt audit page limit must be between 1 and 100';
  end if;
  if (p_cursor_created_at is null) <> (p_cursor_id is null) then
    raise exception using errcode = '22023', message = 'receipt audit cursor must be complete';
  end if;

  return query
  select e.id, e.event_type, e.actor, e.detail, e.created_at
  from public.receipt_audit_events e
  where e.household_id = p_household_id and e.receipt_id = p_receipt_id
    and (p_cursor_created_at is null or
      (e.created_at, e.id) < (p_cursor_created_at, p_cursor_id))
  order by e.created_at desc, e.id desc
  limit p_limit + 1;
end;
$$;

revoke all on function public.list_receipts_page(uuid, boolean, integer, date, timestamptz, uuid)
  from public, anon;
revoke all on function public.list_receipt_audit_events_page(uuid, uuid, integer, timestamptz, uuid)
  from public, anon;
grant execute on function public.list_receipts_page(uuid, boolean, integer, date, timestamptz, uuid)
  to authenticated;
grant execute on function public.list_receipt_audit_events_page(uuid, uuid, integer, timestamptz, uuid)
  to authenticated;
