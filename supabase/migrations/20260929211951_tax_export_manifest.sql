-- Gate 50 — versioned export manifest and reproducible audit trail.
--
-- A manifest snapshots one pack for one household: every in-year transaction
-- with its stored review state, exact amount text, and currency, ordered by
-- transaction id. Content is hashed (sha256 over canonical json) so any
-- rebuild over unchanged inputs reproduces the identical hash. Money crosses
-- as exact decimal text only — no floats, no recomputation. The manifest
-- never leaves the database here: no sending, no external call.

create extension if not exists pgcrypto;

create table public.tax_export_manifests (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  pack_id uuid not null references public.tax_packs (id) on delete restrict,
  version integer not null,
  content_sha256 text not null check (content_sha256 ~ '^[0-9a-f]{64}$'),
  item_count integer not null check (item_count >= 0),
  pack_version integer not null,
  created_by uuid not null references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint tax_export_manifests_uk unique (household_id, pack_id, version)
);

comment on table public.tax_export_manifests is
  'Gate 50 — versioned snapshot header per household and pack. Content hash makes rebuilds comparable.';

alter table public.tax_export_manifests
  add constraint tax_export_manifests_id_household_uk unique (id, household_id);

create table public.tax_export_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null,
  manifest_id uuid not null,
  transaction_id uuid not null,
  review_state text not null check (review_state in ('unknown', 'reviewed', 'overridden', 'unopened')),
  review_label text,
  amount_text text not null,
  currency text not null,
  occurred_on date not null,
  created_at timestamptz not null default now(),
  constraint tax_export_items_manifest_household_fk
    foreign key (manifest_id, household_id)
    references public.tax_export_manifests (id, household_id) on delete cascade,
  constraint tax_export_items_txn_household_fk
    foreign key (transaction_id, household_id)
    references public.transactions (id, household_id) on delete cascade,
  constraint tax_export_items_uk unique (manifest_id, transaction_id)
);

comment on table public.tax_export_items is
  'Gate 50 — per-transaction snapshot rows. amount_text is the exact stored decimal, never recomputed.';

create index tax_export_manifests_household_idx
  on public.tax_export_manifests (household_id);
create index tax_export_items_manifest_idx
  on public.tax_export_items (manifest_id);

create or replace function public.guard_tax_export_rpc_only()
  returns trigger
  language plpgsql
  security invoker
  set search_path = ''
as $$
begin
  if current_setting('app.tax_ctx', true) is distinct from 'on' then
    raise exception 'tax export tables are written only through tax export RPCs';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

revoke all on function public.guard_tax_export_rpc_only() from public, anon, authenticated;

create or replace function public.forbid_tax_export_mutation()
  returns trigger
  language plpgsql
  security invoker
  set search_path = ''
as $$
begin
  raise exception 'tax export rows are immutable once written';
end;
$$;

revoke all on function public.forbid_tax_export_mutation() from public, anon, authenticated;

create trigger tax_export_manifests_rpc_only
  before insert on public.tax_export_manifests
  for each row execute function public.guard_tax_export_rpc_only();
create trigger tax_export_items_rpc_only
  before insert on public.tax_export_items
  for each row execute function public.guard_tax_export_rpc_only();
create trigger tax_export_manifests_immutable
  before update or delete on public.tax_export_manifests
  for each row execute function public.forbid_tax_export_mutation();
create trigger tax_export_items_immutable
  before update or delete on public.tax_export_items
  for each row execute function public.forbid_tax_export_mutation();

alter table public.tax_export_manifests enable row level security;
alter table public.tax_export_items enable row level security;

revoke all on table public.tax_export_manifests from anon, authenticated;
revoke all on table public.tax_export_items from anon, authenticated;
grant select, insert on table public.tax_export_manifests to authenticated;
grant select, insert on table public.tax_export_items to authenticated;

create policy tax_export_manifests_select
  on public.tax_export_manifests for select
  to authenticated
  using (exists (
    select 1 from public.household_members m
    where m.household_id = tax_export_manifests.household_id
      and m.user_id = (select auth.uid())
  ));
create policy tax_export_manifests_insert
  on public.tax_export_manifests for insert
  to authenticated
  with check (exists (
    select 1 from public.household_members m
    where m.household_id = tax_export_manifests.household_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')
  ));
create policy tax_export_items_select
  on public.tax_export_items for select
  to authenticated
  using (exists (
    select 1 from public.household_members m
    where m.household_id = tax_export_items.household_id
      and m.user_id = (select auth.uid())
  ));
create policy tax_export_items_insert
  on public.tax_export_items for insert
  to authenticated
  with check (exists (
    select 1 from public.household_members m
    where m.household_id = tax_export_items.household_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')
  ));

-- Builds one versioned snapshot. Deterministic: same inputs, same hash.
create or replace function public.create_tax_export_manifest(
  p_household_id uuid,
  p_pack_id uuid
) returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_pack public.tax_packs;
  v_version int;
  v_manifest uuid;
  v_count int;
  v_payload jsonb;
  v_hash text;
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
  select * into v_pack from public.tax_packs where id = p_pack_id;
  if v_pack.id is null then
    raise exception 'pack not found';
  end if;

  select coalesce(max(version), 0) + 1 into v_version
  from public.tax_export_manifests
  where household_id = p_household_id and pack_id = p_pack_id;

  select jsonb_agg(to_jsonb(s) order by s.transaction_id) into v_payload
  from (
    select t.id::text as transaction_id,
           coalesce(r.state, 'unopened') as review_state,
           r.label as review_label,
           t.amount::text as amount_text,
           t.currency as currency,
           t.occurred_at::text as occurred_on
    from public.transactions t
    left join public.tax_classification_reviews r
      on r.household_id = t.household_id
     and r.transaction_id = t.id
     and r.pack_id = p_pack_id
    where t.household_id = p_household_id
      and extract(year from t.occurred_at) = v_pack.tax_year
      and t.is_archived = false
  ) s;
  v_payload := coalesce(v_payload, '[]'::jsonb);
  v_hash := encode(extensions.digest(convert_to(v_payload::text, 'UTF8'), 'sha256'), 'hex');

  perform set_config('app.tax_ctx', 'on', true);
  insert into public.tax_export_manifests
    (household_id, pack_id, version, content_sha256, item_count, pack_version, created_by)
  select p_household_id, p_pack_id, v_version, v_hash,
         jsonb_array_length(v_payload), v_pack.version, v_uid
  returning id into v_manifest;

  insert into public.tax_export_items
    (household_id, manifest_id, transaction_id, review_state, review_label,
     amount_text, currency, occurred_on)
  select p_household_id, v_manifest,
         (x->>'transaction_id')::uuid, x->>'review_state', nullif(x->>'review_label', ''),
         x->>'amount_text', x->>'currency', (x->>'occurred_on')::date
  from jsonb_array_elements(v_payload) x;
  perform set_config('app.tax_ctx', 'off', true);

  select count(*)::int into v_count
  from public.tax_export_items where manifest_id = v_manifest;
  if v_count <> jsonb_array_length(v_payload) then
    raise exception 'manifest item count mismatch';
  end if;
  return v_manifest;
end;
$$;

revoke all on function public.create_tax_export_manifest(uuid, uuid) from public, anon;
grant execute on function public.create_tax_export_manifest(uuid, uuid) to authenticated;
