-- One-time data entry asked for by the owner (Jasurbek, 30 Dec 2026: "add every
-- month since september 5mln uzs as a catering income. every place"): one
-- Catering income row (322) of 5 000 000 UZS for each of September, October,
-- November and December 2026. Dated the month's last day, December on the day
-- it was asked for (30 Dec), paid in cash. It is earned income, so it raises
-- profit and "Left". Income rows send no "Новый расход" message.
--
-- September is closed, so this runs the owner's own steps, as 311 and 323 did:
-- reopen September (the latest closed month; Investor "month reopened" alert),
-- add the row, and close it again with the salary figures stored in its
-- previous close (alert "month closed"). September owner profit must rise by
-- exactly 5 000 000, or everything rolls back. If any catering row already exists in these months it
-- stops with an error instead of adding a second one.

begin;
set local lock_timeout = '5s';

-- Act as the owner for this transaction only (auth.uid() reads these settings).
select set_config('request.jwt.claim.sub', 'fbe3368d-630b-4ff2-8a5e-af2c03743f22', true);
select set_config('request.jwt.claims', '{"sub":"fbe3368d-630b-4ff2-8a5e-af2c03743f22","role":"authenticated"}', true);

do $$
declare
  v_salary bigint;
  v_breakdown jsonb;
  v_profit_before bigint;
  v_profit_after bigint;
begin
  if exists (
    select 1 from public.expenses
     where entry_type = 'income' and category = 'catering_income'
       and expense_date between '2026-09-01' and '2026-12-31'
  ) then
    raise exception 'Catering income for September to December 2026 is already recorded; check it before adding more';
  end if;
  if exists (select 1 from public.accounting_month_closes where month_start > '2026-09-01')
     or not exists (select 1 from public.accounting_month_closes where month_start = '2026-09-01') then
    raise exception 'Expected September 2026 to be the latest closed month';
  end if;

  select salary_earned, salary_breakdown, owner_profit
    into v_salary, v_breakdown, v_profit_before
    from public.accounting_month_closes where month_start = '2026-09-01';

  perform public.reopen_accounting_month(
    '2026-09-01',
    'Добавлен доход от кейтеринга за сентябрь 2026: 5 000 000',
    gen_random_uuid()
  );

  insert into public.expenses
    (entry_type, expense_date, category, payment_method, amount, vendor, description, created_by, created_by_name)
  select 'income', v.expense_date::date, 'catering_income', 'cash', 5000000, '', v.description,
         'fbe3368d-630b-4ff2-8a5e-af2c03743f22', 'Jasurbek Shomurodov'
    from (values
      ('2026-09-30', 'Доход от кейтеринга за сентябрь 2026'),
      ('2026-10-31', 'Доход от кейтеринга за октябрь 2026'),
      ('2026-11-30', 'Доход от кейтеринга за ноябрь 2026'),
      ('2026-12-30', 'Доход от кейтеринга за декабрь 2026')
    ) as v(expense_date, description);

  perform public.close_accounting_month('2026-09-01', v_salary, v_breakdown, gen_random_uuid());

  select owner_profit into v_profit_after
    from public.accounting_month_closes where month_start = '2026-09-01';
  if v_profit_after is distinct from v_profit_before + 5000000 then
    raise exception 'September owner profit changed from % to %, expected exactly +5 000 000', v_profit_before, v_profit_after;
  end if;
end;
$$;

commit;
