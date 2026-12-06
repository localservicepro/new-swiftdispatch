-- Batch 3: the customer model as the yard asked for it (rows 152, 193, 230,
-- 237) and the self-service intake page from the 24 Nov meeting.

-- Sole trader goes. The office said a sole trader and a person are the same
-- thing to them, so the eight on file become people. The enum value stays so
-- nothing old breaks; the app just stops offering it.
update public.customers set entity = 'Individual' where entity = 'Sole trader';

-- Some customers trade under a different name from the one on the invoice.
-- Searchable wherever a customer is looked up (row 230).
alter table public.customers add column if not exists trading_as text;

-- Some companies refuse to pay an invoice with no purchase order on it. With
-- this on, Create order asks for a PO before it goes through (row 237).
alter table public.customers add column if not exists po_required boolean not null default false;

-- Opening an account is an office decision, not a shop one (row 193). Only a
-- team member with this on can set a customer to account terms. A super admin
-- always can, so nobody is locked out on the day it lands; the app reads the
-- flag off the team list it already loads, so sign-in does not change.
alter table public.team_members add column if not exists can_open_accounts boolean not null default false;


-- Self-service intake. A customer at the counter (or on a link the yard
-- texts them) fills in their own details in their own language and is given
-- a short reference code; the desk types the code into the new-customer form
-- and everything is already there.
create table if not exists public.customer_intakes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  kind text not null default 'person' check (kind in ('person','company')),
  name text not null,
  phone text,
  email text,
  company text,
  trading_as text,
  abn text,
  street text,
  suburb text,
  notes text,
  language text,
  created_at timestamptz not null default now(),
  -- Set when the desk turns it into a customer.
  used_at timestamptz,
  customer_id uuid references public.customers(id) on delete set null
);

alter table public.customer_intakes enable row level security;
-- The desk reads and marks them used like any other operational table. There
-- is deliberately no insert policy: the public page goes through
-- submit_intake, which checks what it is given.
create policy "app read" on public.customer_intakes for select to anon, authenticated using (true);
create policy "app update" on public.customer_intakes for update to anon, authenticated using (true) with check (true);

-- Six characters from an alphabet with no 0/O or 1/I, shown as ABC-123.
create or replace function public.new_intake_code()
returns text language plpgsql volatile set search_path = public as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  c text;
begin
  loop
    c := '';
    for i in 1..6 loop
      c := c || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.customer_intakes where code = c);
  end loop;
  return c;
end $$;

create or replace function public.submit_intake(p jsonb)
returns text language plpgsql volatile security definer set search_path = public as $$
declare
  v_code text;
  v_name text := left(btrim(coalesce(p->>'name', '')), 120);
  v_phone text := left(btrim(coalesce(p->>'phone', '')), 40);
  v_email text := left(btrim(coalesce(p->>'email', '')), 120);
  v_kind text := case when p->>'kind' = 'company' then 'company' else 'person' end;
begin
  if v_name = '' then raise exception 'name required'; end if;
  if v_phone = '' and v_email = '' then raise exception 'phone or email required'; end if;
  v_code := public.new_intake_code();
  insert into public.customer_intakes (code, kind, name, phone, email, company, trading_as, abn, street, suburb, notes, language)
  values (
    v_code, v_kind, v_name,
    nullif(v_phone, ''), nullif(v_email, ''),
    nullif(left(btrim(coalesce(p->>'company', '')), 120), ''),
    nullif(left(btrim(coalesce(p->>'trading_as', '')), 120), ''),
    nullif(left(btrim(coalesce(p->>'abn', '')), 20), ''),
    nullif(left(btrim(coalesce(p->>'street', '')), 200), ''),
    nullif(left(btrim(coalesce(p->>'suburb', '')), 80), ''),
    nullif(left(btrim(coalesce(p->>'notes', '')), 500), ''),
    nullif(left(btrim(coalesce(p->>'language', '')), 10), '')
  );
  return v_code;
end $$;

grant execute on function public.submit_intake(jsonb) to anon, authenticated;
