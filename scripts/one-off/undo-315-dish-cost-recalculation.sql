-- Exact undo of migration 315, including every nightly refresh since: puts back
-- each dish cost saved at the sale, the break-even days and target, and the
-- current ingredient prices, and stops the nightly job. Run only with the
-- owner's OK, as the database owner, while the cafe is closed.
-- It refuses to run (and changes nothing) when a value was changed by something
-- else after 315. A second run does nothing. The audit rows and the saved daily
-- prices stay. Items of orders deleted since are skipped.
begin;
set local lock_timeout = '5s';

do $undo$
declare
  v_keys text[];
  v_key text;
  v_target_before bigint;
begin
  perform pg_advisory_xact_lock(hashtextextended('order-item-cost-batch', 0));
  if not exists (
    select 1 from public.order_item_cost_batches where id = '31500000-0000-4000-8000-000000000001' and undone_at is null
  ) then return; end if;

  if exists (
    select 1 from public.accounting_month_closes closed
    join public.order_item_cost_batch_items audit on date_trunc('month', audit.sold_on)::date = closed.month_start
    join public.order_item_cost_batches batch on batch.id = audit.batch_id and batch.undone_at is null
  ) then
    raise exception 'A month with recalculated sales is closed: reopen it first; nothing was undone';
  end if;

  create temp table undo_items on commit drop as
  select audit.order_item_id,
    (array_agg(audit.cost_before order by batch.batch_no))[1] as cost_before,
    (array_agg(audit.cost_after order by batch.batch_no desc))[1] as cost_after
  from public.order_item_cost_batch_items audit
  join public.order_item_cost_batches batch on batch.id = audit.batch_id and batch.undone_at is null
  group by 1;
  create temp table undo_days on commit drop as
  select audit.business_date, min(batch.batch_no) as first_batch,
    (array_agg(to_jsonb(audit) order by batch.batch_no))[1] as first,
    (array_agg(to_jsonb(audit) order by batch.batch_no desc))[1] as last
  from public.order_item_cost_batch_days audit
  join public.order_item_cost_batches batch on batch.id = audit.batch_id and batch.undone_at is null
  group by 1;

  if exists (
    select 1 from undo_items audit join public.order_items item on item.id = audit.order_item_id
    where item.cost_price is distinct from audit.cost_after
  ) or exists (
    select 1 from undo_days audit
    left join public.daily_break_even_snapshots day on day.business_date = audit.business_date
    where (day.cost_of_goods_uzs, day.net_profit_uzs, day.break_even_income_uzs) is distinct from
      ((audit.last ->> 'cost_of_goods_after')::bigint, (audit.last ->> 'net_profit_after')::bigint, (audit.last ->> 'break_even_after')::bigint)
  ) then
    raise exception 'A value changed after migration 315; nothing was undone';
  end if;

  perform set_config('app.order_item_cost_recalculation', 'on', true);
  update public.order_items item set cost_price = audit.cost_before
  from undo_items audit
  where item.id = audit.order_item_id and item.cost_price is distinct from audit.cost_before;
  perform set_config('app.order_item_cost_recalculation', 'off', true);

  -- The current target follows the newest day with one, unless it was typed since.
  select break_even_income_uzs into v_target_before from public.daily_break_even_snapshots
  where break_even_income_uzs is not null order by business_date desc limit 1;
  -- A break-even day is saved at 08:00, possibly after a refresh already
  -- changed its sales. Start from its value before its own first audit (or its
  -- value now) and take back what earlier refreshes had put into it.
  create temp table undo_day_values on commit drop as
  select day.business_date, audit.first,
    coalesce((audit.first ->> 'cost_of_goods_before')::bigint, day.cost_of_goods_uzs) + coalesce(earlier.moved, 0) as cost,
    coalesce((audit.first ->> 'net_profit_before')::bigint, day.net_profit_uzs) - coalesce(earlier.moved, 0) as profit,
    coalesce(earlier.moved, 0) as moved
  from public.daily_break_even_snapshots day
  left join undo_days audit on audit.business_date = day.business_date
  left join lateral (
    select sum(order_cost.moved) as moved from (
      select round(sum(item.quantity * greatest(0, coalesce(history.original, item.cost_price))))
        - round(sum(item.quantity * greatest(0, coalesce(history.at_start, history.original, item.cost_price)))) as moved
      from public.order_items item
      left join lateral (
        select (array_agg(change.cost_before order by batch.batch_no))[1] as original,
          (array_agg(change.cost_after order by batch.batch_no desc)
            filter (where audit.first_batch is null or batch.batch_no < audit.first_batch))[1] as at_start
        from public.order_item_cost_batch_items change
        join public.order_item_cost_batches batch on batch.id = change.batch_id and batch.undone_at is null
        where change.order_item_id = item.id
      ) history on true
      where lower(coalesce(item.status::text, '')) <> 'cancelled'
        and item.order_id in (
          select change.order_id from public.order_item_cost_batch_items change
          join public.order_item_cost_batches batch on batch.id = change.batch_id and batch.undone_at is null
          where change.sold_on = day.business_date
        )
      group by item.order_id
    ) order_cost
  ) earlier on true
  where day.cost_of_goods_uzs is not null
    and (audit.business_date is not null or coalesce(earlier.moved, 0) <> 0);
  update public.daily_break_even_snapshots day
  set cost_of_goods_uzs = value.cost,
      net_profit_uzs = value.profit,
      break_even_income_uzs = case
        when value.moved = 0 then (value.first ->> 'break_even_before')::bigint
        when day.cafe_income_uzs > 0 and 1 - value.cost::numeric / day.cafe_income_uzs - day.tax_rate_pct / 100 > 0
          then round(day.fixed_costs_uzs / (1 - value.cost::numeric / day.cafe_income_uzs - day.tax_rate_pct / 100))
      end
  from undo_day_values value where day.business_date = value.business_date;
  perform set_config('zar.break_even_from_snapshot', 'on', true);
  update public.business_settings settings
  set average_daily_break_even_income_uzs = newest.break_even_income_uzs
  from (
    select break_even_income_uzs from public.daily_break_even_snapshots
    where break_even_income_uzs is not null order by business_date desc limit 1
  ) newest
  where settings.id = 'default'
    and settings.average_daily_break_even_income_uzs = v_target_before
    and settings.average_daily_break_even_income_uzs is distinct from newest.break_even_income_uzs;
  perform set_config('zar.break_even_from_snapshot', 'off', true);

  delete from public.business_break_even_target_history history
  using undo_days audit where history.effective_from = audit.business_date;
  insert into public.business_break_even_target_history
  select (jsonb_populate_record(null::public.business_break_even_target_history, first -> 'target_history_before')).*
  from undo_days where jsonb_typeof(first -> 'target_history_before') = 'object';
  update public.business_break_even_target_history history set amount_uzs = day.break_even_income_uzs
  from undo_day_values value join public.daily_break_even_snapshots day on day.business_date = value.business_date
  where value.moved <> 0 and history.effective_from = value.business_date and day.break_even_income_uzs is not null;

  update public.order_item_cost_batches set undone_at = now() where undone_at is null;

  -- Current ingredient prices, recipe rows and dish costs return to 313's own.
  select array_agg(product_key order by product_key) into v_keys from (
    select product_key from public.bazaar_ingredient_price_sources
    union select product_key from public.bazaar_cost_line_corrections
  ) keys;
  delete from public.bazaar_ingredient_price_sources;
  delete from public.bazaar_cost_line_corrections;
  foreach v_key in array coalesce(v_keys, '{}') loop
    perform public.refresh_bazaar_ingredient_cost_price(v_key);
  end loop;

  if to_regnamespace('cron') is not null then
    perform cron.unschedule(jobid) from cron.job where jobname = 'zar-kebab-daily-dish-costs';
  end if;
end;
$undo$;

commit;
