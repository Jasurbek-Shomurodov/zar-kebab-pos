-- One-time data fix asked for by the owner (Jasurbek, 18 Dec 2026): bring the
-- recorded rent and utilities of the open months up to the Settings plan
-- (rent 24 000 000, utilities 8 500 000 a month).
--
-- 1. The 30 Nov 2026 entry "Ноябр ойи пуллик арендаси..." (6 828 300, Дилрабо)
--    was filed as Taxes; it is November rent. The 309 trigger announces the
--    change in the Investor group.
-- 2. Top-ups, dated the month's last day and labelled as plan top-ups:
--      October 2026 utilities 6 763 000 (1 737 000 recorded)
--      November 2026 rent      7 796 700 (16 203 300 recorded after step 1)
--      November 2026 utilities 8 500 000 (none recorded)
--    Each queues the usual "Новый расход" Investor delivery (144); the sender
--    is run once from the owner's Mac after this migration.
--
-- Written as the owner, who has "Expenses for earlier months" (308) switched
-- on, so the three-day rule and every other guard still apply. Closed months
-- (June to September) and December (still running) are not touched. Re-running
-- is a no-op.

begin;
set local lock_timeout = '5s';

-- Act as the owner for this transaction only (auth.uid() reads these settings).
select set_config('request.jwt.claim.sub', 'fbe3368d-630b-4ff2-8a5e-af2c03743f22', true);
select set_config('request.jwt.claims', '{"sub":"fbe3368d-630b-4ff2-8a5e-af2c03743f22","role":"authenticated"}', true);

do $$
begin
  if not public.past_month_expense_entry_open() then
    raise exception 'The owner switch "Expenses for earlier months" must be on';
  end if;
end;
$$;

update public.expenses
   set category = 'rent'
 where id = '91257c9f-981b-45cb-9ced-3f3019ec8449'
   and category = 'tax'
   and amount = 6828300
   and expense_date = '2026-11-30';

insert into public.expenses
  (entry_type, expense_date, category, payment_method, amount, vendor, description, created_by, created_by_name)
select 'expense', v.expense_date::date, v.category, 'terminal', v.amount, '', v.description,
       'fbe3368d-630b-4ff2-8a5e-af2c03743f22', 'Jasurbek Shomurodov'
  from (values
    ('2026-10-31', 'utilities', 6763000, 'Доплата до плана: коммунальные за октябрь 2026 (план 8 500 000, внесено 1 737 000)'),
    ('2026-11-30', 'rent',      7796700, 'Доплата до плана: аренда за ноябрь 2026 (план 24 000 000, внесено 16 203 300)'),
    ('2026-11-30', 'utilities', 8500000, 'Доплата до плана: коммунальные за ноябрь 2026 (план 8 500 000, внесено 0)')
  ) as v(expense_date, category, amount, description)
 where not exists (
   select 1 from public.expenses e
    where e.description = v.description and e.expense_date = v.expense_date::date
 );

commit;
