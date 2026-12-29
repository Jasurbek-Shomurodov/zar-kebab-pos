-- One-time data fix asked for by the owner (Jasurbek, 29 Dec 2026: "Remove this
-- since we added new entry for sept in December"): the 30 Sep 2026 rent top-up
-- of 8 350 000 added by 311 is removed, because the real September rent payment
-- was recorded on 29 Dec 2026 (9 375 000, "Сент ойида тулов килинмаганлиги учун
-- йил охирида тулов килинди").
--
-- September is closed, so this runs the owner's own steps, as 311 did: reopen
-- September (the latest closed month; Investor "month reopened" alert), delete
-- the top-up (307 trigger sends "Расход удалён"), and close September again
-- with the salary figures stored in its previous close (alert "month closed").
-- Re-running is a no-op.

begin;
set local lock_timeout = '5s';

select set_config('request.jwt.claim.sub', 'fbe3368d-630b-4ff2-8a5e-af2c03743f22', true);
select set_config('request.jwt.claims', '{"sub":"fbe3368d-630b-4ff2-8a5e-af2c03743f22","role":"authenticated"}', true);

do $$
declare
  v_salary bigint;
  v_breakdown jsonb;
begin
  if not exists (select 1 from public.expenses where id = '6c4d2e21-6bd4-49dd-b690-711773b8020b') then
    raise notice 'September rent top-up already removed; nothing to do';
    return;
  end if;
  if exists (select 1 from public.accounting_month_closes where month_start > '2026-09-01')
     or not exists (select 1 from public.accounting_month_closes where month_start = '2026-09-01') then
    raise exception 'Expected September 2026 to be the latest closed month';
  end if;

  select salary_earned, salary_breakdown into v_salary, v_breakdown
    from public.accounting_month_closes where month_start = '2026-09-01';

  perform public.reopen_accounting_month(
    '2026-09-01',
    'Убрана доплата аренды за сентябрь 8 350 000: оплата за сентябрь внесена 29 декабря 2026',
    gen_random_uuid()
  );

  delete from public.expenses
   where id = '6c4d2e21-6bd4-49dd-b690-711773b8020b'
     and amount = 8350000
     and description like 'Доплата до плана: аренда за сентябрь 2026%';

  perform public.close_accounting_month('2026-09-01', v_salary, v_breakdown, gen_random_uuid());
end;
$$;

commit;
