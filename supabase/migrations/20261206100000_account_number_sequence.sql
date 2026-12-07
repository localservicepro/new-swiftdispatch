-- Account numbers from the database, not the browser (change sheet row 196).
--
-- The Add customer form took the highest number it had loaded and added seven.
-- Two desks adding customers in the same minute were handed the same number,
-- and the second insert failed on the unique constraint. A sequence hands out
-- one number per call. The step of seven is the yard's own numbering, kept
-- so the new numbers follow on from the old.

do $$
declare
  m bigint;
begin
  select coalesce(max(account_number::bigint), 10800) into m
    from public.customers
   where account_number ~ '^[0-9]+$';
  execute format('create sequence if not exists public.account_number_seq increment by 7 start with %s', m + 7);
end $$;

create or replace function public.next_account_number()
returns text
language plpgsql
volatile
set search_path = public
as $$
declare
  n bigint;
begin
  -- Skip over anything that already exists: numbers typed in by hand, or
  -- handed out by the old client-side method before this went live.
  loop
    n := nextval('public.account_number_seq');
    exit when not exists (select 1 from public.customers where account_number = n::text);
  end loop;
  return n::text;
end;
$$;

grant execute on function public.next_account_number() to anon, authenticated;
