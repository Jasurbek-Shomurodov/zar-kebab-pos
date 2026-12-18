-- One-time data fix asked for by the owner (Jasurbek, 18 Dec 2026: "fill those
-- months too", "do it yourself"): bring the recorded rent and utilities of the
-- closed months June to September 2026 up to the Settings plan (rent
-- 24 000 000, utilities 8 500 000 a month), the same way 310 did for October
-- and November.
--
-- Closed months refuse new expenses, so this runs the owner's own steps:
--   1. reopen September, August, July, June (newest first, as the RPC requires;
--      each queues the usual "month reopened" Investor alert);
--   2. add the top-ups, dated the month's last day, labelled "Доплата до плана";
--   3. close June, July, August, September again with the salary earned and the
--      per-employee breakdown stored in their previous close (salary did not
--      change; only expenses did). Each queues the usual "month closed" alert.
-- The new closes follow the current rule (296): staff meals are information
-- only, so they are no longer subtracted, and October no longer carries the
-- one-time meal correction for these four months. The total over June to
-- October is the same except for the top-ups.
--
-- Written as the owner, with "Expenses for earlier months" (308) switched on.
-- New-expense Investor messages are sent from the owner's Mac afterwards.

begin;
set local lock_timeout = '5s';

select set_config('request.jwt.claim.sub', 'fbe3368d-630b-4ff2-8a5e-af2c03743f22', true);
select set_config('request.jwt.claims', '{"sub":"fbe3368d-630b-4ff2-8a5e-af2c03743f22","role":"authenticated"}', true);

do $$
declare
  v_month date;
  v_reason constant text := 'Доплата аренды и коммунальных до плана (24 000 000 и 8 500 000 в месяц)';
begin
  if not public.past_month_expense_entry_open() then
    raise exception 'The owner switch "Expenses for earlier months" must be on';
  end if;
  if exists (select 1 from public.expenses where description like 'Доплата до плана:%' and expense_date < '2026-10-01') then
    raise notice 'June to September top-ups already added; nothing to do';
    return;
  end if;
  if (select count(*) from public.accounting_month_closes
       where month_start between '2026-06-01' and '2026-09-01') <> 4
     or exists (select 1 from public.accounting_month_closes where month_start > '2026-09-01') then
    raise exception 'Expected exactly June to September 2026 closed';
  end if;

  create temp table previous_closes on commit drop as
    select month_start, salary_earned, salary_breakdown
      from public.accounting_month_closes
     where month_start between '2026-06-01' and '2026-09-01';

  foreach v_month in array array['2026-09-01','2026-08-01','2026-07-01','2026-06-01']::date[] loop
    perform public.reopen_accounting_month(v_month, v_reason, gen_random_uuid());
  end loop;

  insert into public.expenses
    (entry_type, expense_date, category, payment_method, amount, vendor, description, created_by, created_by_name)
  select 'expense', v.expense_date::date, v.category, 'terminal', v.amount, '', v.description,
         'fbe3368d-630b-4ff2-8a5e-af2c03743f22', 'Jasurbek Shomurodov'
    from (values
      ('2026-06-30', 'rent',      18000000, 'Доплата до плана: аренда за июнь 2026 (план 24 000 000, внесено 6 000 000)'),
      ('2026-06-30', 'utilities',  8500000, 'Доплата до плана: коммунальные за июнь 2026 (план 8 500 000, внесено 0)'),
      ('2026-07-31', 'utilities',  8500000, 'Доплата до плана: коммунальные за июль 2026 (план 8 500 000, внесено 0)'),
      ('2026-08-31', 'rent',      14625000, 'Доплата до плана: аренда за август 2026 (план 24 000 000, внесено 9 375 000)'),
      ('2026-08-31', 'utilities',  5496800, 'Доплата до плана: коммунальные за август 2026 (план 8 500 000, внесено 3 003 200)'),
      ('2026-09-30', 'rent',       8350000, 'Доплата до плана: аренда за сентябрь 2026 (план 24 000 000, внесено 15 650 000)')
    ) as v(expense_date, category, amount, description);

  foreach v_month in array array['2026-06-01','2026-07-01','2026-08-01','2026-09-01']::date[] loop
    perform public.close_accounting_month(
      v_month,
      (select salary_earned from previous_closes where month_start = v_month),
      (select salary_breakdown from previous_closes where month_start = v_month),
      gen_random_uuid()
    );
  end loop;
end;
$$;

commit;
