-- "How they settle" gains Cash on delivery (row 233). A handful of customers
-- only ever pay the driver in cash; marking them so makes a new order settle
-- C.O.D without anyone picking it, the way an account customer's settles on
-- account. Not an account: no terms, no statement.
alter table public.customers
  add column if not exists cod_default boolean not null default false;
