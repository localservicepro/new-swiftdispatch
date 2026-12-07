-- Batch 4: custom rates per customer (row 229), portal visibility for
-- products and categories (row 240), auto-emailed invoices (row 238).

-- What a customer sees in their portal: a product or a whole category can be
-- kept off it without being made inactive for the counter.
alter table public.products add column if not exists portal_hidden boolean not null default false;
alter table public.product_categories add column if not exists portal_hidden boolean not null default false;

-- Agreed rates. A row here is the price this customer pays for the product,
-- in place of the list price and any special. The delivery override is a flat
-- fee per delivery in place of the suburb rate; null means the suburb rate.
create table if not exists public.customer_prices (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  price numeric(10,2) not null check (price >= 0),
  created_at timestamptz not null default now(),
  unique (customer_id, product_id)
);
alter table public.customer_prices enable row level security;
drop policy if exists "app access" on public.customer_prices;
create policy "app access" on public.customer_prices for all to anon, authenticated using (true) with check (true);
alter table public.customers add column if not exists delivery_fee_override numeric(10,2) check (delivery_fee_override is null or delivery_fee_override >= 0);

-- Invoices emailed when the order is finished, for customers who asked.
alter table public.customers add column if not exists email_invoices boolean not null default false;
alter table public.orders add column if not exists invoice_emailed_at timestamptz;
alter table public.email_settings drop constraint if exists email_settings_key_check;
alter table public.email_settings add constraint email_settings_key_check
  check (key in ('confirm','status','receipt','pin','statement','invoice'));
insert into public.email_settings (key, enabled) values ('invoice', true) on conflict (key) do nothing;

do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='customer_prices') then
    execute 'alter publication supabase_realtime add table public.customer_prices';
  end if;
end $$;
