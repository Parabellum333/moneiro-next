-- Track C, CI-C5 — the "To review" inbox.
--
-- A transaction that arrived from an import or a receipt, or an income/expense
-- with no category, waits in the inbox until someone marks it reviewed. The
-- mark lives in its own table so the transactions contract is untouched: one
-- row per reviewed transaction, same household, written by a member who can
-- write. Removing the mark puts the transaction back in the inbox. A review
-- mark never changes an amount, a category or a balance.

create table public.transaction_reviews (
  transaction_id uuid primary key,
  household_id uuid not null references public.households (id) on delete cascade,
  reviewed_by uuid default auth.uid() references auth.users (id) on delete set null,
  reviewed_at timestamptz not null default now(),
  constraint transaction_reviews_transaction_household_fk
    foreign key (transaction_id, household_id)
    references public.transactions (id, household_id) on delete cascade
);

comment on table public.transaction_reviews is
  'Track C, CI-C5 — marks a transaction as reviewed in the To review inbox. Never money.';

create index transaction_reviews_household_idx on public.transaction_reviews (household_id);

alter table public.transaction_reviews enable row level security;

create policy transaction_reviews_select on public.transaction_reviews for select to authenticated
  using (exists (select 1 from public.household_members m
    where m.household_id = transaction_reviews.household_id and m.user_id = (select auth.uid())));

create policy transaction_reviews_insert on public.transaction_reviews for insert to authenticated
  with check (
    reviewed_by = (select auth.uid())
    and exists (select 1 from public.household_members m
      where m.household_id = transaction_reviews.household_id and m.user_id = (select auth.uid())
        and m.role in ('owner', 'admin', 'member')));

create policy transaction_reviews_delete on public.transaction_reviews for delete to authenticated
  using (exists (select 1 from public.household_members m
    where m.household_id = transaction_reviews.household_id and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'member')));

revoke all on public.transaction_reviews from anon;
grant select, insert, delete on public.transaction_reviews to authenticated;
