-- The business runs on Melbourne time. The two date columns that default to
-- "today" took the server's day (UTC), which is yesterday's date in Melbourne
-- until 10 or 11am; they now take Melbourne's. The session timezone is left alone on
-- purpose: changing it would alter how timestamps are serialised to the app.
alter table public.customers
  alter column customer_since set default (now() at time zone 'Australia/Melbourne')::date;
alter table public.order_returns
  alter column return_date set default (now() at time zone 'Australia/Melbourne')::date;
