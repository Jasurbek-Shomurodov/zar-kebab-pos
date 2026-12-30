-- Owner profit results run on from month to month, starting with September 2026
-- (Jasurbek, 31 Dec 2026).
-- Each month keeps its own profit. The Investor "month closed" alert also shows
-- what came from the months before it and what goes on to the next one.
--
-- `carried_in` is the sum of owner profit of the closed months from September 2026
-- up to this one, losses included, investor support left out. Earlier months
-- (June to August) carry nothing and get null. Months close strictly in order and only
-- the latest can be reopened, so it is final when the alert is queued. The
-- pages work the same figure out from the closes (`ownerProfit.js`). No close,
-- balance or saved alert is changed.

create or replace function public.queue_accounting_month_closed_notification()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_carried_in bigint;
begin
  if new.month_start >= date '2026-09-01' then
    select coalesce(sum(c.owner_profit), 0) into v_carried_in
      from public.accounting_month_closes c
     where c.month_start >= date '2026-09-01' and c.month_start < new.month_start;
  end if;

  insert into public.ingredient_investor_notifications(product_key, event_type, snapshot)
  values (
    'month:' || to_char(new.month_start, 'YYYY-MM'),
    'month_closed',
    public.accounting_month_close_json(new) || jsonb_build_object(
      'event_type', 'month_closed',
      'actor_name', coalesce(nullif(btrim(new.closed_by_name), ''), 'Система'),
      'changed_at', new.closed_at,
      'carried_in', v_carried_in,
      'carried_out', v_carried_in + new.owner_profit
    )
  );
  return new;
end;
$$;

revoke all on function public.queue_accounting_month_closed_notification() from public, anon, authenticated;
