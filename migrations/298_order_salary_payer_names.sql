-- Show which employee a bill was paid from (orders settled from salary, 210).
--
-- order_salary_settlements is server-only, so the app could say "From salary"
-- but not whose salary. This read returns only the employee's name for each
-- requested order id: no amounts, balances, rates or ledgers. Anyone who can
-- read orders (the orders select policy from 092) may call it, matching who
-- already sees the "From salary" tender on those orders.
begin;
set local lock_timeout = '5s';

create or replace function public.get_order_salary_payers(requested_order_ids text[])
returns table(order_id text, employee_name text)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  if not public.current_staff_can_access_any(array['dashboard','tables','cashier','loyalty','expenses','reports','audit','settings']) then
    raise exception 'Order access is required' using errcode = '42501';
  end if;
  if coalesce(cardinality(requested_order_ids), 0) > 500 then
    raise exception 'Too many orders requested' using errcode = '22023';
  end if;

  return query
    select distinct ids.oid, coalesce(nullif(trim(p.employee_name), ''), '—')
    from public.order_salary_settlements s
    join public.employee_salary_profiles p on p.id = s.salary_profile_id
    cross join lateral unnest(s.order_ids) as ids(oid)
    where s.order_ids && requested_order_ids
      and ids.oid = any(requested_order_ids);
end;
$$;

revoke all on function public.get_order_salary_payers(text[]) from public, anon, authenticated;
grant execute on function public.get_order_salary_payers(text[]) to authenticated;

notify pgrst, 'reload schema';

commit;
