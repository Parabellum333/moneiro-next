-- Compute the effective transfer rate in the database (exact numeric, never
-- client-side float). For a transfer, exchange_rate = to_amount / amount, so
-- both legs' amounts and the effective rate are always kept together.
-- SECURITY INVOKER, fixed empty search_path, not executable as an API endpoint.
create or replace function public.set_transfer_rate()
  returns trigger
  language plpgsql
  security invoker
  set search_path = ''
as $$
begin
  if new.type = 'transfer'
     and new.amount is not null and new.to_amount is not null
     and new.amount <> 0 then
    new.exchange_rate := (new.to_amount / new.amount)::numeric(20, 8);
  end if;
  return new;
end;
$$;

revoke all on function public.set_transfer_rate() from public;
revoke all on function public.set_transfer_rate() from anon;
revoke all on function public.set_transfer_rate() from authenticated;

create trigger transactions_set_transfer_rate
  before insert or update on public.transactions
  for each row execute function public.set_transfer_rate();
