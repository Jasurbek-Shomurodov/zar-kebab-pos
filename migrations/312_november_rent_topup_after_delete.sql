-- One-time data fix asked for by the owner (Jasurbek, 18 Dec 2026): he deleted
-- the 30 Nov entry of 6 828 300 that 310 had moved from Taxes to Rent, so the
-- November rent top-up from 310 now covers the whole gap to the 24 000 000 plan:
-- 24 000 000 - 9 375 000 (12 Nov) = 14 625 000. The amount change is announced
-- in the Investor group by the 309 trigger ("Расход изменён").

begin;
set local lock_timeout = '5s';

select set_config('request.jwt.claim.sub', 'fbe3368d-630b-4ff2-8a5e-af2c03743f22', true);
select set_config('request.jwt.claims', '{"sub":"fbe3368d-630b-4ff2-8a5e-af2c03743f22","role":"authenticated"}', true);

update public.expenses
   set amount = 14625000,
       description = 'Доплата до плана: аренда за ноябрь 2026 (план 24 000 000, внесено 9 375 000)'
 where id = '809e90bc-e290-4f5b-9d25-38d3beb157f3'
   and amount = 7796700
   and not exists (select 1 from public.expenses where id = '91257c9f-981b-45cb-9ced-3f3019ec8449');

commit;
