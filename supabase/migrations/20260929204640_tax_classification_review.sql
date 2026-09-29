-- Gate 49 — organizer review workflow. Not a legal classifier.
--
-- A transaction starts unknown. A writable member may record an organizer
-- label (reviewed) or replace that label (overridden). The read function
-- returns the stored state, or unknown when no row exists. It never derives
-- a class from amount, merchant, category, or jurisdiction. No rates, no
-- legal conclusions, no external transmission. service_role has no grant.

create table public.tax_classification_reviews (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  transaction_id uuid not null,
  pack_id uuid not null references public.tax_packs (id) on delete restrict,
  state text not null default 'unknown'
    check (state in ('unknown', 'reviewed', 'overridden')),
  label text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tax_classification_reviews_txn_household_fk
    foreign key (transaction_id, household_id)
    references public.transactions (id, household_id) on delete cascade,
  constraint tax_classification_reviews_uk
    unique (household_id, transaction_id, pack_id),
  constraint tax_classification_reviews_label_check check (
    (state = 'unknown' and label is null)
    or (
      state in ('reviewed', 'overridden')
      and label is not null
      and char_length(label) between 1 and 80
    )
  )
);

comment on table public.tax_classification_reviews is
  'Gate 49 — organizer review state per transaction and pack. Unknown until a person records a label. Not a legal class.';

create index tax_classification_reviews_household_idx
  on public.tax_classification_reviews (household_id);

alter table public.tax_classification_reviews
  add constraint tax_classification_reviews_id_household_uk unique (id, household_id);

create table public.tax_classification_events (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null,
  review_id uuid not null,
  event_type text not null check (event_type in ('opened', 'reviewed', 'overridden')),
  from_state text,
  to_state text not null check (to_state in ('unknown', 'reviewed', 'overridden')),
  actor uuid not null references auth.users (id) on delete restrict,
  detail jsonb not null default '{}'
    check (jsonb_typeof(detail) = 'object' and pg_column_size(detail) <= 2048),
  created_at timestamptz not null default now(),
  constraint tax_classification_events_review_household_fk
    foreign key (review_id, household_id)
    references public.tax_classification_reviews (id, household_id) on delete cascade
);

comment on table public.tax_classification_events is
  'Gate 49 — append-only provenance for organizer review changes.';

create index tax_classification_events_review_idx
  on public.tax_classification_events (review_id, created_at);

create or replace function public.guard_tax_review_rpc_only()
  returns trigger
  language plpgsql
  security invoker
  set search_path = ''
as $$
begin
  if current_setting('app.tax_ctx', true) is distinct from 'on' then
    raise exception 'tax review tables are written only through tax review RPCs';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

revoke all on function public.guard_tax_review_rpc_only() from public, anon, authenticated;

create or replace function public.forbid_tax_review_event_mutation()
  returns trigger
  language plpgsql
  security invoker
  set search_path = ''
as $$
begin
  raise exception 'tax review events are append-only';
end;
$$;

revoke all on function public.forbid_tax_review_event_mutation() from public, anon, authenticated;

create trigger tax_classification_reviews_set_updated_at
  before update on public.tax_classification_reviews
  for each row execute function public.set_updated_at();

create trigger tax_classification_reviews_forbid_household_change
  before update on public.tax_classification_reviews
  for each row execute function public.forbid_household_change();

create trigger tax_classification_reviews_rpc_only
  before insert or update or delete on public.tax_classification_reviews
  for each row execute function public.guard_tax_review_rpc_only();

create trigger tax_classification_events_rpc_only
  before insert on public.tax_classification_events
  for each row execute function public.guard_tax_review_rpc_only();

create trigger tax_classification_events_append_only
  before update or delete on public.tax_classification_events
  for each row execute function public.forbid_tax_review_event_mutation();

alter table public.tax_classification_reviews enable row level security;
alter table public.tax_classification_events enable row level security;

revoke all on table public.tax_classification_reviews from anon, authenticated;
revoke all on table public.tax_classification_events from anon, authenticated;
grant select, insert, update on table public.tax_classification_reviews to authenticated;
grant select, insert on table public.tax_classification_events to authenticated;

create policy tax_classification_reviews_select
  on public.tax_classification_reviews for select
  to authenticated
  using (exists (
    select 1 from public.household_members m
    where m.household_id = tax_classification_reviews.household_id
      and m.user_id = (select auth.uid())
  ));

create policy tax_classification_reviews_insert
  on public.tax_classification_reviews for insert
  to authenticated
  with check (exists (
    select 1 from public.household_members m
    where m.household_id = tax_classification_reviews.household_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')
  ));

create policy tax_classification_reviews_update
  on public.tax_classification_reviews for update
  to authenticated
  using (exists (
    select 1 from public.household_members m
    where m.household_id = tax_classification_reviews.household_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')
  ))
  with check (exists (
    select 1 from public.household_members m
    where m.household_id = tax_classification_reviews.household_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')
  ));

create policy tax_classification_events_select
  on public.tax_classification_events for select
  to authenticated
  using (exists (
    select 1 from public.household_members m
    where m.household_id = tax_classification_events.household_id
      and m.user_id = (select auth.uid())
  ));

create policy tax_classification_events_insert
  on public.tax_classification_events for insert
  to authenticated
  with check (exists (
    select 1 from public.household_members m
    where m.household_id = tax_classification_events.household_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')
  ));

-- Stored state, or unknown when no row exists. Never derived from money data.
create or replace function public.classify_tax_review(
  p_household_id uuid,
  p_transaction_id uuid,
  p_pack_id uuid
) returns text
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_state text;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.household_members m
    where m.household_id = p_household_id and m.user_id = v_uid
  ) then
    raise exception 'not a member of this household' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.transactions t
    where t.id = p_transaction_id and t.household_id = p_household_id
  ) then
    raise exception 'transaction is not in this household';
  end if;
  select r.state into v_state
  from public.tax_classification_reviews r
  where r.household_id = p_household_id
    and r.transaction_id = p_transaction_id
    and r.pack_id = p_pack_id;
  return coalesce(v_state, 'unknown');
end;
$$;

revoke all on function public.classify_tax_review(uuid, uuid, uuid) from public, anon;
grant execute on function public.classify_tax_review(uuid, uuid, uuid) to authenticated;

create or replace function public.open_tax_classification(
  p_household_id uuid,
  p_transaction_id uuid,
  p_pack_id uuid
) returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.household_members m
    where m.household_id = p_household_id and m.user_id = v_uid
      and m.role in ('owner', 'admin', 'member')
  ) then
    raise exception 'not a writable member of this household' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.transactions t
    where t.id = p_transaction_id and t.household_id = p_household_id
  ) then
    raise exception 'transaction is not in this household';
  end if;
  if not exists (select 1 from public.tax_packs p where p.id = p_pack_id) then
    raise exception 'pack not found';
  end if;

  select r.id into v_id
  from public.tax_classification_reviews r
  where r.household_id = p_household_id
    and r.transaction_id = p_transaction_id
    and r.pack_id = p_pack_id;
  if v_id is not null then
    return v_id;
  end if;

  perform set_config('app.tax_ctx', 'on', true);
  insert into public.tax_classification_reviews (household_id, transaction_id, pack_id, state)
  values (p_household_id, p_transaction_id, p_pack_id, 'unknown')
  returning id into v_id;
  insert into public.tax_classification_events
    (household_id, review_id, event_type, from_state, to_state, actor, detail)
  values
    (p_household_id, v_id, 'opened', null, 'unknown', v_uid, '{}'::jsonb);
  perform set_config('app.tax_ctx', 'off', true);
  return v_id;
end;
$$;

revoke all on function public.open_tax_classification(uuid, uuid, uuid) from public, anon;
grant execute on function public.open_tax_classification(uuid, uuid, uuid) to authenticated;

create or replace function public.review_tax_classification(
  p_review_id uuid,
  p_label text
) returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.tax_classification_reviews;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_label is null or char_length(btrim(p_label)) not between 1 and 80 then
    raise exception 'label must be 1 to 80 characters';
  end if;
  select * into v_row from public.tax_classification_reviews where id = p_review_id;
  if v_row.id is null then
    raise exception 'review not found';
  end if;
  if not exists (
    select 1 from public.household_members m
    where m.household_id = v_row.household_id and m.user_id = v_uid
      and m.role in ('owner', 'admin', 'member')
  ) then
    raise exception 'not a writable member of this household' using errcode = '42501';
  end if;
  if v_row.state <> 'unknown' then
    raise exception 'review is only allowed from unknown';
  end if;

  perform set_config('app.tax_ctx', 'on', true);
  update public.tax_classification_reviews
  set state = 'reviewed', label = btrim(p_label)
  where id = v_row.id;
  insert into public.tax_classification_events
    (household_id, review_id, event_type, from_state, to_state, actor, detail)
  values (
    v_row.household_id, v_row.id, 'reviewed', v_row.state, 'reviewed', v_uid,
    jsonb_build_object('label', btrim(p_label))
  );
  perform set_config('app.tax_ctx', 'off', true);
end;
$$;

revoke all on function public.review_tax_classification(uuid, text) from public, anon;
grant execute on function public.review_tax_classification(uuid, text) to authenticated;

create or replace function public.override_tax_classification(
  p_review_id uuid,
  p_label text,
  p_reason text
) returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.tax_classification_reviews;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_label is null or char_length(btrim(p_label)) not between 1 and 80 then
    raise exception 'label must be 1 to 80 characters';
  end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 1 and 200 then
    raise exception 'reason must be 1 to 200 characters';
  end if;
  select * into v_row from public.tax_classification_reviews where id = p_review_id;
  if v_row.id is null then
    raise exception 'review not found';
  end if;
  if not exists (
    select 1 from public.household_members m
    where m.household_id = v_row.household_id and m.user_id = v_uid
      and m.role in ('owner', 'admin', 'member')
  ) then
    raise exception 'not a writable member of this household' using errcode = '42501';
  end if;
  if v_row.state not in ('reviewed', 'overridden') then
    raise exception 'override is only allowed from reviewed or overridden';
  end if;

  perform set_config('app.tax_ctx', 'on', true);
  update public.tax_classification_reviews
  set state = 'overridden', label = btrim(p_label)
  where id = v_row.id;
  insert into public.tax_classification_events
    (household_id, review_id, event_type, from_state, to_state, actor, detail)
  values (
    v_row.household_id, v_row.id, 'overridden', v_row.state, 'overridden', v_uid,
    jsonb_build_object('label', btrim(p_label), 'reason', btrim(p_reason))
  );
  perform set_config('app.tax_ctx', 'off', true);
end;
$$;

revoke all on function public.override_tax_classification(uuid, text, text) from public, anon;
grant execute on function public.override_tax_classification(uuid, text, text) to authenticated;
