-- Merge two customer records into one (change sheet row 219).
--
-- The same business ends up on file twice — typed in once under the trading
-- name and once under the owner's name, or imported and then re-created at the
-- counter. Deleting one loses its orders; leaving both splits the history and
-- the statement. A merge moves everything the loser owns onto the survivor
-- and retires the loser the same way archiving does, so statements, invoices
-- and old order numbers go on reading.

alter table public.customers
  add column if not exists merged_into uuid references public.customers(id);

comment on column public.customers.merged_into is
  'Set when this record was merged into another. The row is archived at the same time; orders, quotes, payments, statements and credits were moved to the customer named here.';

create index if not exists customers_merged_into_idx
  on public.customers (merged_into)
  where merged_into is not null;

create or replace function public.merge_customers(p_loser uuid, p_survivor uuid, p_name text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  l public.customers%rowtype;
  s public.customers%rowtype;
begin
  if p_loser = p_survivor then
    raise exception 'A customer cannot be merged into itself';
  end if;

  select * into l from public.customers where id = p_loser for update;
  select * into s from public.customers where id = p_survivor for update;
  if l.id is null or s.id is null then
    raise exception 'Customer not found';
  end if;
  if l.merged_into is not null then
    raise exception 'That customer has already been merged into another record';
  end if;
  if s.merged_into is not null then
    raise exception 'Cannot merge into a record that was itself merged away';
  end if;

  -- Everything that points at the loser now points at the survivor.
  update public.orders           set customer_id = p_survivor where customer_id = p_loser;
  update public.quotes           set customer_id = p_survivor where customer_id = p_loser;
  update public.payments         set customer_id = p_survivor where customer_id = p_loser;
  update public.statements       set customer_id = p_survivor where customer_id = p_loser;
  update public.customer_credits set customer_id = p_survivor where customer_id = p_loser;
  update public.notes            set entity_id   = p_survivor where entity_type = 'customer' and entity_id = p_loser;

  -- Contacts come across unless the survivor already has the same person
  -- (same name and phone). Sites come across unless the same street is
  -- already saved; a moved site is never the default, the survivor keeps its own.
  update public.customer_contacts c
     set customer_id = p_survivor
   where c.customer_id = p_loser
     and not exists (
       select 1 from public.customer_contacts x
        where x.customer_id = p_survivor
          and lower(trim(x.name)) = lower(trim(c.name))
          and coalesce(x.phone, '') = coalesce(c.phone, ''));

  update public.customer_sites st
     set customer_id = p_survivor, is_default = false
   where st.customer_id = p_loser
     and not exists (
       select 1 from public.customer_sites x
        where x.customer_id = p_survivor
          and lower(trim(x.street)) = lower(trim(st.street)));

  -- Whatever was left on the loser was a duplicate of something the survivor has.
  delete from public.customer_contacts where customer_id = p_loser;
  delete from public.customer_sites    where customer_id = p_loser;

  -- The survivor keeps its own account number, tier, billing and terms (the
  -- office chose which record survives for exactly those). Money and holds
  -- combine; blanks fill from the loser.
  update public.customers
     set name              = coalesce(nullif(trim(p_name), ''), name),
         balance           = balance + l.balance,
         stop_credit       = stop_credit or l.stop_credit,
         credit_limit      = greatest(credit_limit, l.credit_limit),
         card_on_file      = card_on_file or l.card_on_file,
         abn               = coalesce(abn, l.abn),
         billing_street    = coalesce(billing_street, l.billing_street),
         billing_suburb_id = coalesce(billing_suburb_id, l.billing_suburb_id),
         myob_uid          = coalesce(myob_uid, l.myob_uid),
         customer_since    = least(customer_since, l.customer_since)
   where id = p_survivor;

  -- The loser is retired: out of every list and picker, no portal sign-in,
  -- the row kept so anything still holding its id resolves.
  update public.customers
     set archived_at    = coalesce(archived_at, now()),
         merged_into    = p_survivor,
         portal_enabled = false,
         portal_pin     = null,
         balance        = 0,
         stop_credit    = false
   where id = p_loser;
end;
$$;

grant execute on function public.merge_customers(uuid, uuid, text) to anon, authenticated;
