-- 1. One rule for an ingredient's cost price on a day: the latest usable Daily
--    Bazaar line dated on or before that day. An ingredient that is never
--    bought under its own name can be priced from the one it is made of
--    (bazaar_ingredient_price_sources), until it is bought itself. Mistyped
--    lines are corrected or left out by bazaar_cost_line_corrections; the
--    Daily Bazaar lines themselves are not edited. Current ingredient cost
--    prices (313), and with them current dish costs, follow the same rule.
-- 2. The price of every ingredient is saved per business day (Asia/Tashkent),
--    and the saved dish costs of that day's sales follow it. A nightly job
--    (04:30, cafe closed) refreshes every finished day until 4 full days after
--    it ended, then locks it: 74 of 76 purchases since November were entered
--    by then. A purchase entered late therefore counts for its own day; one
--    dated later never touches an earlier day; after the lock nothing changes.
--    A missed night heals itself: the next run uses only purchases entered
--    before each day's lock time.
-- 3. Owner-approved start: sales from 1 November 2026 to yesterday are
--    recalculated once in the same way. Days before it are never touched.
--
-- Paid order costs stay immutable everywhere else: guard_paid_order_items lets
-- through only a cost-only update made by the function below, and every change
-- keeps its old and new value in the audit tables. Each sold item keeps the
-- recipe amounts frozen with the sale. These keep their saved cost: items
-- without a tech card at the time of sale, variants whose cost was typed by
-- hand, ingredients without a usable bazaar price on that day, and anything
-- in a closed month. An included product without a recipe keeps its share.
--
-- Saved break-even days follow their sales. 1 and 15 November 2026 also lose the
-- typo costs 303 had already corrected on the items (33,966,000 and 13,886,100).
--
-- Never changed: selling prices, payments, service fees, salaries, closed
-- months, recipes, ingredient snapshots, Daily Bazaar lines.
--
-- Exact undo: scripts/one-off/undo-315-dish-cost-recalculation.sql. The start
-- batch is never applied twice, also after an undo.
-- Requires 263, 303 and 313. Apply while the cafe is closed.
begin;
set local lock_timeout = '5s';

do $requires$
begin
  if to_regprocedure('public.bazaar_purchase_unit_price(text,text,numeric,numeric)') is null then
    raise exception 'Apply migrations/313_bazaar_ingredient_cost_price.sql before 315';
  end if;
end;
$requires$;

create table if not exists public.bazaar_ingredient_price_sources (
  product_key text primary key references public.bazaar_product_catalog(product_key) on delete cascade,
  source_product_key text not null references public.bazaar_product_catalog(product_key) on delete cascade,
  reason text not null,
  created_at timestamptz not null default now(),
  check (product_key <> source_product_key)
);
create table if not exists public.bazaar_cost_line_corrections (
  product_key text not null,
  purchase_date date not null,
  quantity numeric not null,
  unit text not null,
  line_total numeric not null,
  -- The quantity to use instead of the typed one; null leaves the line out.
  use_quantity numeric check (use_quantity > 0),
  reason text not null,
  created_at timestamptz not null default now(),
  primary key (product_key, purchase_date, quantity, unit, line_total)
);
comment on table public.bazaar_cost_line_corrections is
  'Mistyped Daily Bazaar lines, matched by what was typed: a line corrected in the app is used as it stands.';

create table if not exists public.daily_ingredient_price_days (
  business_date date primary key,
  refreshed_at timestamptz not null default now(),
  locked_at timestamptz
);
create table if not exists public.daily_ingredient_cost_prices (
  business_date date not null references public.daily_ingredient_price_days(business_date),
  product_key text not null,
  product_name text not null,
  unit text not null,
  pieces_per_unit integer,
  unit_price numeric(14,4) not null check (unit_price > 0),
  purchase_date date not null check (purchase_date <= business_date),
  purchase_item_id uuid not null,
  source_product_key text not null,
  correction text,
  saved_at timestamptz not null default now(),
  primary key (business_date, product_key)
);
comment on table public.daily_ingredient_cost_prices is
  'Ingredient cost price of each finished Tashkent day and the Daily Bazaar line it came from. Fixed once the day is locked. Owners and admins only.';

alter table public.bazaar_ingredient_price_sources enable row level security;
revoke all on table public.bazaar_ingredient_price_sources from public, anon, authenticated, service_role;
grant select on table public.bazaar_ingredient_price_sources to authenticated, service_role;
drop policy if exists "admins_read_bazaar_ingredient_price_sources" on public.bazaar_ingredient_price_sources;
create policy "admins_read_bazaar_ingredient_price_sources" on public.bazaar_ingredient_price_sources
  for select to authenticated using ((select public.is_admin()));
alter table public.bazaar_cost_line_corrections enable row level security;
revoke all on table public.bazaar_cost_line_corrections from public, anon, authenticated, service_role;
grant select on table public.bazaar_cost_line_corrections to authenticated, service_role;
drop policy if exists "admins_read_bazaar_cost_line_corrections" on public.bazaar_cost_line_corrections;
create policy "admins_read_bazaar_cost_line_corrections" on public.bazaar_cost_line_corrections
  for select to authenticated using ((select public.is_admin()));
alter table public.daily_ingredient_price_days enable row level security;
revoke all on table public.daily_ingredient_price_days from public, anon, authenticated, service_role;
grant select on table public.daily_ingredient_price_days to authenticated, service_role;
drop policy if exists "admins_read_daily_ingredient_price_days" on public.daily_ingredient_price_days;
create policy "admins_read_daily_ingredient_price_days" on public.daily_ingredient_price_days
  for select to authenticated using ((select public.is_admin()));
alter table public.daily_ingredient_cost_prices enable row level security;
revoke all on table public.daily_ingredient_cost_prices from public, anon, authenticated, service_role;
grant select on table public.daily_ingredient_cost_prices to authenticated, service_role;
drop policy if exists "admins_read_daily_ingredient_cost_prices" on public.daily_ingredient_cost_prices;
create policy "admins_read_daily_ingredient_cost_prices" on public.daily_ingredient_cost_prices
  for select to authenticated using ((select public.is_admin()));

create or replace function public.protect_locked_ingredient_price_day()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_table_name = 'daily_ingredient_price_days' then
    if old.locked_at is not null then
      raise exception 'Ingredient prices of % are locked', old.business_date using errcode = '23514';
    end if;
  elsif exists (
    select 1 from public.daily_ingredient_price_days day
    where day.locked_at is not null
      and (day.business_date = case when tg_op = 'DELETE' then old.business_date else new.business_date end
        or (tg_op = 'UPDATE' and day.business_date = old.business_date))
  ) then
    raise exception 'Ingredient prices of a locked day cannot change' using errcode = '23514';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
drop trigger if exists protect_locked_ingredient_price_day on public.daily_ingredient_price_days;
create trigger protect_locked_ingredient_price_day
before update or delete on public.daily_ingredient_price_days
for each row execute function public.protect_locked_ingredient_price_day();
drop trigger if exists protect_locked_ingredient_prices on public.daily_ingredient_cost_prices;
create trigger protect_locked_ingredient_prices
before insert or update or delete on public.daily_ingredient_cost_prices
for each row execute function public.protect_locked_ingredient_price_day();

-- The cost price of an ingredient on a day, in p_unit, from purchases entered
-- before p_entered_before: its own latest usable line, else that of its source.
create or replace function public.bazaar_ingredient_cost_on(
  p_product_key text, p_unit text, p_day date, p_entered_before timestamptz
) returns table (unit_price numeric, purchase_date date, purchase_item_id uuid, source_product_key text, correction text)
language sql
stable
security definer
set search_path = public
as $$
  select price.value, purchase.purchase_date, line.id, line.product_key, fix.reason
  from (
    select p_product_key as product_key, 1 as rank
    union all
    select source.source_product_key, 2 from public.bazaar_ingredient_price_sources source where source.product_key = p_product_key
  ) candidate
  join public.bazaar_purchase_items line on line.product_key = candidate.product_key
  join public.bazaar_purchases purchase on purchase.id = line.purchase_id
  left join public.bazaar_cost_line_corrections fix
    on fix.product_key = line.product_key and fix.purchase_date = purchase.purchase_date
    and fix.quantity = line.quantity and fix.unit = line.unit and fix.line_total = line.line_total
  cross join lateral (
    select public.bazaar_purchase_unit_price(
      line.unit, p_unit, line.line_total::numeric,
      case when fix.product_key is null then line.quantity else fix.use_quantity end
    ) as value
  ) price
  where price.value is not null
    and purchase.purchase_date <= p_day
    and purchase.created_at < p_entered_before
  order by candidate.rank, purchase.purchase_date desc, purchase.created_at desc, line.sort_order desc, line.id desc
  limit 1;
$$;

-- 313's current cost price, by the same rule.
create or replace function public.bazaar_ingredient_latest_cost(p_product_key text, p_unit text)
returns table (unit_price numeric, purchase_date date, purchase_item_id uuid)
language sql
stable
security definer
set search_path = public
as $$
  select cost.unit_price, cost.purchase_date, cost.purchase_item_id
  from public.bazaar_ingredient_cost_on(p_product_key, p_unit, timezone('Asia/Tashkent', now())::date, 'infinity') cost;
$$;

-- Same as 313; an ingredient priced from another one follows its purchases.
create or replace function public.trigger_refresh_bazaar_ingredient_cost_price()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  touched text[];
  touched_key text;
begin
  if tg_table_name = 'bazaar_purchases' then
    select array_agg(distinct item.product_key) into touched
    from public.bazaar_purchase_items item where item.purchase_id = new.id;
  elsif tg_op = 'INSERT' then touched := array[new.product_key];
  elsif tg_op = 'DELETE' then touched := array[old.product_key];
  else touched := array[old.product_key, new.product_key];
  end if;
  for touched_key in
    select key from unnest(touched) key
    union
    select source.product_key from public.bazaar_ingredient_price_sources source where source.source_product_key = any(touched)
    order by 1
  loop
    perform public.refresh_bazaar_ingredient_cost_price(touched_key);
  end loop;
  return null;
end;
$$;

create table if not exists public.order_item_cost_batches (
  id uuid primary key,
  batch_no bigint generated always as identity unique,
  date_from date not null,
  date_to date not null check (date_to >= date_from),
  reason text not null,
  inputs jsonb not null,
  item_count integer not null default 0,
  cost_total_before bigint not null default 0,
  cost_total_after bigint not null default 0,
  applied_at timestamptz not null default now(),
  undone_at timestamptz
);

create table if not exists public.order_item_cost_batch_items (
  batch_id uuid not null references public.order_item_cost_batches(id),
  order_item_id uuid not null,
  order_id text not null,
  sold_on date not null,
  cost_before integer not null,
  cost_after integer not null,
  primary key (batch_id, order_item_id)
);

create table if not exists public.order_item_cost_batch_days (
  batch_id uuid not null references public.order_item_cost_batches(id),
  business_date date not null,
  cost_of_goods_before bigint not null,
  cost_of_goods_after bigint not null,
  net_profit_before bigint,
  net_profit_after bigint,
  break_even_before bigint,
  break_even_after bigint,
  target_history_before jsonb,
  primary key (batch_id, business_date)
);

alter table public.order_item_cost_batches enable row level security;
alter table public.order_item_cost_batch_items enable row level security;
alter table public.order_item_cost_batch_days enable row level security;
revoke all on table public.order_item_cost_batches from public, anon, authenticated, service_role;
revoke all on table public.order_item_cost_batch_items from public, anon, authenticated, service_role;
revoke all on table public.order_item_cost_batch_days from public, anon, authenticated, service_role;
grant select on table public.order_item_cost_batches to authenticated, service_role;
grant select on table public.order_item_cost_batch_items to authenticated, service_role;
grant select on table public.order_item_cost_batch_days to authenticated, service_role;

-- Owners and admins read the audit; nobody but the database owner writes it.
drop policy if exists "admins_read_cost_batches" on public.order_item_cost_batches;
create policy "admins_read_cost_batches" on public.order_item_cost_batches
  for select to authenticated using ((select public.is_admin()));
drop policy if exists "admins_read_cost_batch_items" on public.order_item_cost_batch_items;
create policy "admins_read_cost_batch_items" on public.order_item_cost_batch_items
  for select to authenticated using ((select public.is_admin()));
drop policy if exists "admins_read_cost_batch_days" on public.order_item_cost_batch_days;
create policy "admins_read_cost_batch_days" on public.order_item_cost_batch_days
  for select to authenticated using ((select public.is_admin()));

-- The live guard, plus one exception: a cost-only update made by the audited
-- recalculation (or its undo), which sets this transaction-local flag.
create or replace function public.guard_paid_order_items()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  parent_order_id text;
  parent_table_id text;
  parent_is_paid boolean;
begin
  if tg_op = 'UPDATE'
    and coalesce(current_setting('app.order_item_cost_recalculation', true), '') = 'on'
    and to_jsonb(new) - 'cost_price' = to_jsonb(old) - 'cost_price' then
    return new;
  end if;

  parent_order_id := case when tg_op = 'DELETE' then old.order_id else new.order_id end;

  select o.table_id
    into parent_table_id
    from public.orders o
   where o.id = parent_order_id;

  perform pg_advisory_xact_lock(hashtextextended(
    case
      when parent_table_id is not null then 'pos-table:' || parent_table_id
      else 'pos-order:' || parent_order_id
    end,
    0
  ));

  -- Lock the parent before checking it. Settlement takes the same advisory lock
  -- and row lock before reading items, so an item edit can only happen entirely
  -- before the fresh total or fail after the order becomes paid.
  select (
      o.payment_status = 'paid'
      or o.status in ('paid', 'completed')
      or o.paid_at is not null
    )
    into parent_is_paid
    from public.orders o
   where o.id = parent_order_id
   for update;

  if coalesce(parent_is_paid, false) then
    raise exception 'Items for paid order % are locked', parent_order_id
      using errcode = '23514';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

-- Reprices the sales paid on p_from..p_to from the saved daily prices, with an
-- audit row per changed item. Returns how many items changed. p_max_move stops
-- a run that would move the period's dish costs by more than that share.
create or replace function public.recalculate_order_item_costs(
  p_batch uuid, p_from date, p_to date, p_reason text, p_max_move numeric default null
) returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  expected integer;
  changed integer;
  v_day date;
begin
  drop table if exists pg_temp.recalc_items, pg_temp.recalc_chosen, pg_temp.recalc_fixed, pg_temp.recalc_rows, pg_temp.recalc_day_prices, pg_temp.recalc_result;

  -- Sold items: the paid-order rules of get_accounting_paid_order_summary.
  create temp table recalc_items on commit drop as
  select
    item.id,
    item.order_id,
    item.menu_item_id,
    item.selected_options,
    item.tech_card_component_snapshot as components,
    greatest(0, coalesce(item.quantity, 1)::numeric) as quantity,
    item.cost_price,
    -- The cost saved at the sale, before any recalculation; null when the cost
    -- was changed by something else since, and such an item is left alone.
    case when audited.last_cost is null then item.cost_price
      when audited.last_cost = item.cost_price then audited.first_cost end as sale_cost,
    timezone('Asia/Tashkent', coalesce(orders.paid_at, orders.created_at))::date as sold_on,
    snapshot.ingredients
  from public.order_items item
  join public.orders on orders.id = item.order_id
  left join public.order_item_tech_card_ingredient_snapshots snapshot on snapshot.order_item_id = item.id
  left join lateral (
    select (array_agg(audit.cost_before order by batch.batch_no))[1] as first_cost,
      (array_agg(audit.cost_after order by batch.batch_no desc))[1] as last_cost
    from public.order_item_cost_batch_items audit
    join public.order_item_cost_batches batch on batch.id = audit.batch_id
    where audit.order_item_id = item.id and batch.undone_at is null
  ) audited on true
  where orders.status::text is distinct from 'cancelled'
    and orders.payment_status::text is distinct from 'cancelled'
    and (orders.paid_at is not null or orders.payment_status::text = 'paid' or orders.status::text in ('paid', 'completed'))
    and timezone('Asia/Tashkent', coalesce(orders.paid_at, orders.created_at))::date between p_from and p_to
    and lower(coalesce(item.status::text, '')) <> 'cancelled'
    -- A closed month is never touched.
    and not exists (
      select 1 from public.accounting_month_closes closed
      where closed.month_start = date_trunc('month', timezone('Asia/Tashkent', coalesce(orders.paid_at, orders.created_at)))::date
    );

  -- A chosen variant whose cost is typed by hand (no recipe of its own) wins
  -- over the recipe, for a sold item and for an included product alike.
  create temp table recalc_chosen on commit drop as
  select distinct menu_item_id, options from (
    select menu_item_id, coalesce(selected_options, '{}'::jsonb) as options from recalc_items
    union all
    select component ->> 'menu_item_id', coalesce(component -> 'selected_options', '{}'::jsonb)
    from recalc_items cross join lateral jsonb_array_elements(coalesce(components, '[]'::jsonb)) component
  ) chosen;
  create temp table recalc_fixed on commit drop as
  select chosen.menu_item_id, chosen.options
  from recalc_chosen chosen
  join public.menu_item_costs cost on cost.menu_item_id = chosen.menu_item_id
  cross join lateral (
    select selection.value from jsonb_each_text(chosen.options) selection
    where (cost.variant_costs ->> selection.value) ~ '^[0-9]+$'
    order by selection.key limit 1
  ) variant
  where not exists (
    select 1 from public.menu_item_tech_cards card
    where card.menu_item_id = chosen.menu_item_id and card.variant_option_id = variant.value
  );

  create temp table recalc_rows on commit drop as
  select
    item.id,
    item.sold_on,
    row_value ->> 'snapshot_status' = 'captured' as captured,
    lower(btrim(row_value ->> 'name')) as name,
    row_value ->> 'product_key' as saved_key,
    row_value ->> 'unit' as unit,
    (row_value ->> 'quantity_per_portion')::numeric as quantity,
    (row_value ->> 'unit_price_uzs')::numeric as saved_price,
    exists (
      select 1 from jsonb_array_elements(coalesce(item.components, '[]'::jsonb)) component
      join recalc_fixed fixed on fixed.menu_item_id = component ->> 'menu_item_id'
        and fixed.options = coalesce(component -> 'selected_options', '{}'::jsonb)
      where component ->> 'menu_item_id' = row_value ->> 'source_menu_item_id'
    ) as fixed_component
  from recalc_items item
  cross join lateral jsonb_array_elements(item.ingredients) as rows(row_value);

  create index on recalc_rows (id);
  analyze recalc_rows;

  -- One price per ingredient name, unit and day. The name links to a single
  -- catalog ingredient as in 313; a renamed one is found by its saved key.
  create temp table recalc_day_prices on commit drop as
  select wanted.name, wanted.saved_key, wanted.unit, wanted.sold_on,
    direct.price
  from (select distinct name, saved_key, unit, sold_on from recalc_rows where captured) wanted
  left join lateral (
    select case
      when count(*) = 1 then min(catalog.product_key)
      -- Two ingredients with one name: only the saved key tells which.
      when count(*) > 1 then min(catalog.product_key) filter (where catalog.product_key = wanted.saved_key)
      else (select saved.product_key from public.bazaar_product_catalog saved where saved.product_key = wanted.saved_key)
    end as product_key
    from public.bazaar_product_catalog catalog
    where lower(btrim(catalog.product_name)) = wanted.name
  ) link on true
  left join lateral (
    select public.tech_card_unit_price_from_bazaar(saved.unit, saved.unit_price, wanted.unit, saved.pieces_per_unit) as price
    from public.daily_ingredient_cost_prices saved
    where saved.business_date = wanted.sold_on and saved.product_key = link.product_key
  ) direct on true;

  create temp table recalc_result on commit drop as
  select item.id, item.order_id, item.sold_on, item.cost_price as cost_before,
    case
      when totals.partial then round(greatest(0, item.sale_cost + totals.new_cost - totals.saved_cost))
      -- The saved cost did not come from this recipe: keep it.
      when abs(item.sale_cost - totals.saved_cost) > greatest(5, item.sale_cost * 0.001) then item.sale_cost
      else round(totals.new_cost)
    end::integer as cost_after
  from recalc_items item
  join lateral (
    select
      bool_or(not recipe.captured or recipe.fixed_component) as partial,
      coalesce(sum(recipe.quantity * recipe.saved_price) filter (where recipe.captured and not recipe.fixed_component), 0) as saved_cost,
      coalesce(sum(recipe.quantity * coalesce(day_price.price, recipe.saved_price)) filter (where recipe.captured and not recipe.fixed_component), 0) as new_cost,
      count(*) filter (where recipe.captured) as captured_rows
    from recalc_rows recipe
    left join recalc_day_prices day_price
      on day_price.name = recipe.name and day_price.unit = recipe.unit and day_price.sold_on = recipe.sold_on
      and day_price.saved_key is not distinct from recipe.saved_key
    where recipe.id = item.id
  ) totals on totals.captured_rows > 0
  where item.sale_cost is not null
    and not exists (
      select 1 from recalc_fixed fixed
      where fixed.menu_item_id = item.menu_item_id and fixed.options = coalesce(item.selected_options, '{}'::jsonb)
    );

  if p_max_move is not null and (
    select abs(sum(item.quantity * (result.cost_after - result.cost_before)))
      > p_max_move * (select sum(all_items.quantity * all_items.cost_price) from recalc_items all_items)
    from recalc_result result join recalc_items item on item.id = result.id
  ) then
    raise exception 'The recalculation moves dish costs by more than % percent: check the inputs', round(p_max_move * 100);
  end if;

  select count(*) into expected from recalc_result where cost_after <> cost_before;
  if expected = 0 then return 0; end if;

  insert into public.order_item_cost_batches (id, date_from, date_to, reason, inputs, item_count, cost_total_before, cost_total_after)
  select p_batch, p_from, p_to, p_reason,
    jsonb_build_object(
      'price_sources', (select coalesce(jsonb_agg(to_jsonb(source) order by source.product_key), '[]') from public.bazaar_ingredient_price_sources source),
      'line_corrections', (select coalesce(jsonb_agg(to_jsonb(fix) order by fix.product_key, fix.purchase_date), '[]') from public.bazaar_cost_line_corrections fix)
    ),
    expected,
    coalesce(round(sum(item.quantity * item.cost_price)), 0),
    coalesce(round(sum(item.quantity * coalesce(result.cost_after, item.cost_price))), 0)
  from recalc_items item left join recalc_result result on result.id = item.id;
  insert into public.order_item_cost_batch_items (batch_id, order_item_id, order_id, sold_on, cost_before, cost_after)
  select p_batch, id, order_id, sold_on, cost_before, cost_after from recalc_result where cost_after <> cost_before;

  perform set_config('app.order_item_cost_recalculation', 'on', true);
  update public.order_items item set cost_price = audit.cost_after
  from public.order_item_cost_batch_items audit
  where audit.batch_id = p_batch and item.id = audit.order_item_id and item.cost_price = audit.cost_before;
  get diagnostics changed = row_count;
  perform set_config('app.order_item_cost_recalculation', 'off', true);
  if changed <> expected then
    raise exception 'Some order item costs changed meanwhile; nothing was saved';
  end if;

  -- Saved break-even days of these sales: same formula as dailyBreakEven.js.
  -- Days saved without a cost stay without one.
  insert into public.order_item_cost_batch_days (
    batch_id, business_date, cost_of_goods_before, cost_of_goods_after, net_profit_before, net_profit_after,
    break_even_before, break_even_after, target_history_before
  )
  select p_batch, day.business_date, day.cost_of_goods_uzs, goods.cost,
    day.net_profit_uzs, day.net_profit_uzs + day.cost_of_goods_uzs - goods.cost,
    day.break_even_income_uzs,
    case when day.cafe_income_uzs > 0 and 1 - goods.cost::numeric / day.cafe_income_uzs - day.tax_rate_pct / 100 > 0
      then round(day.fixed_costs_uzs / (1 - goods.cost::numeric / day.cafe_income_uzs - day.tax_rate_pct / 100)) end,
    (select to_jsonb(history) from public.business_break_even_target_history history where history.effective_from = day.business_date)
  from public.daily_break_even_snapshots day
  cross join lateral (
    select coalesce(sum(order_cost.cost), 0)::bigint as cost from (
      select round(sum(item.quantity * greatest(0, sold.cost_price))) as cost
      from recalc_items item join public.order_items sold on sold.id = item.id
      where item.sold_on = day.business_date group by item.order_id
    ) order_cost
  ) goods
  where day.business_date in (select sold_on from recalc_result where cost_after <> cost_before)
    and day.cost_of_goods_uzs is not null
    and day.cost_of_goods_uzs <> goods.cost;
  update public.daily_break_even_snapshots day
  set cost_of_goods_uzs = audit.cost_of_goods_after,
      net_profit_uzs = audit.net_profit_after,
      break_even_income_uzs = audit.break_even_after
  from public.order_item_cost_batch_days audit
  where audit.batch_id = p_batch and day.business_date = audit.business_date;
  for v_day in select business_date from public.order_item_cost_batch_days where batch_id = p_batch order by 1 loop
    perform public.apply_daily_break_even(v_day);
  end loop;
  return changed;
end;
$$;

-- Saves the prices of every finished day from p_from that is not locked,
-- reprices those days' sales, then locks the days whose 4 days have passed.
create or replace function public.refresh_dish_costs_since(
  p_from date, p_batch uuid, p_reason text, p_all_known_purchases boolean default false, p_max_move numeric default null
) returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now constant timestamp := timezone('Asia/Tashkent', now());
  v_to constant date := v_now::date - 1;
  v_day date;
  v_entered_before timestamptz;
  changed integer;
begin
  for v_day in select day::date from generate_series(p_from, v_to, interval '1 day') day loop
    insert into public.daily_ingredient_price_days (business_date) values (v_day) on conflict do nothing;
    continue when exists (
      select 1 from public.accounting_month_closes where month_start = date_trunc('month', v_day)::date
    ) and exists (select 1 from public.daily_ingredient_cost_prices where business_date = v_day);
    v_entered_before := case when p_all_known_purchases then 'infinity'
      else (v_day + 5)::timestamp at time zone 'Asia/Tashkent' end;
    with fresh as materialized (
      select catalog.product_key, catalog.product_name, catalog.unit, catalog.pieces_per_unit, cost.*
      from public.bazaar_product_catalog catalog
      cross join lateral public.bazaar_ingredient_cost_on(catalog.product_key, catalog.unit, v_day, v_entered_before) cost
    ), gone as (
      delete from public.daily_ingredient_cost_prices saved
      where saved.business_date = v_day
        and not exists (select 1 from fresh where fresh.product_key = saved.product_key)
    )
    insert into public.daily_ingredient_cost_prices as saved (
      business_date, product_key, product_name, unit, pieces_per_unit, unit_price, purchase_date, purchase_item_id, source_product_key, correction
    )
    select v_day, product_key, product_name, unit, pieces_per_unit, unit_price, purchase_date, purchase_item_id, source_product_key, correction
    from fresh
    on conflict (business_date, product_key) do update
    set product_name = excluded.product_name, unit = excluded.unit, pieces_per_unit = excluded.pieces_per_unit,
        unit_price = excluded.unit_price, purchase_date = excluded.purchase_date, purchase_item_id = excluded.purchase_item_id,
        source_product_key = excluded.source_product_key, correction = excluded.correction, saved_at = now()
    where (saved.product_name, saved.unit, saved.pieces_per_unit, saved.unit_price, saved.purchase_date, saved.purchase_item_id, saved.source_product_key, saved.correction)
      is distinct from (excluded.product_name, excluded.unit, excluded.pieces_per_unit, excluded.unit_price, excluded.purchase_date, excluded.purchase_item_id, excluded.source_product_key, excluded.correction);
  end loop;

  changed := public.recalculate_order_item_costs(p_batch, p_from, v_to, p_reason, p_max_move);
  update public.daily_ingredient_price_days
  set refreshed_at = now(),
      locked_at = case when (business_date + 5)::timestamp <= v_now then now() end
  where business_date between p_from and v_to and locked_at is null;
  return changed;
end;
$$;

-- The nightly job. Does nothing before the start batch or after its undo.
create or replace function public.refresh_open_dish_cost_days()
returns integer
language plpgsql
security definer
set search_path = public
set lock_timeout = '5s'
as $$
declare
  v_from date;
begin
  perform pg_advisory_xact_lock(hashtextextended('order-item-cost-batch', 0));
  if not exists (
    select 1 from public.order_item_cost_batches
    where id = '31500000-0000-4000-8000-000000000001' and undone_at is null
  ) then
    return 0;
  end if;
  select max(business_date) + 1 into v_from from public.daily_ingredient_price_days where locked_at is not null;
  return public.refresh_dish_costs_since(v_from, gen_random_uuid(), 'Nightly refresh of the days not locked yet');
end;
$$;

revoke all on function public.protect_locked_ingredient_price_day() from public, anon, authenticated, service_role;
revoke all on function public.guard_paid_order_items() from public, anon, authenticated, service_role;
revoke all on function public.bazaar_ingredient_cost_on(text, text, date, timestamptz) from public, anon, authenticated, service_role;
revoke all on function public.bazaar_ingredient_latest_cost(text, text) from public, anon, authenticated, service_role;
revoke all on function public.trigger_refresh_bazaar_ingredient_cost_price() from public, anon, authenticated, service_role;
revoke all on function public.recalculate_order_item_costs(uuid, date, date, text, numeric) from public, anon, authenticated, service_role;
revoke all on function public.refresh_dish_costs_since(date, uuid, text, boolean, numeric) from public, anon, authenticated, service_role;
revoke all on function public.refresh_open_dish_cost_days() from public, anon, authenticated, service_role;

do $start$
declare
  c_batch constant uuid := '31500000-0000-4000-8000-000000000001';
  c_from constant date := date '2026-11-01';
  v_key text;
begin
  perform pg_advisory_xact_lock(hashtextextended('order-item-cost-batch', 0));
  if exists (select 1 from public.order_item_cost_batches where id = c_batch) then return; end if;
  if exists (
    select 1 from public.accounting_month_closes
    where month_start >= c_from
  ) then
    raise exception 'A month inside the recalculation is closed';
  end if;

  -- INPUTS ------------------------------------------------------------------
  insert into public.bazaar_ingredient_price_sources (product_key, source_product_key, reason)
  select meat, 'go''sht', 'Never bought under its own name; owner chose the Go''sht price (24 December 2026)'
  from unnest(array['go''sht shashlik farsh', 'bon file go''sht']) meat;
  insert into public.bazaar_cost_line_corrections (product_key, purchase_date, quantity, unit, line_total, use_quantity, reason) values
    ('tuxum', '2026-08-20', 3, 'pcs', 135000, 90, '3 pieces for 135 000: taken as 3 trays of 30 eggs (default until the owner says otherwise)'),
    ('sliva', '2026-11-21', 2, 'kg', 157000, null, 'Line note says Slivka: cream entered under plums'),
    ('bedona tuxum', '2026-10-23', 1, 'pcs', 55000, null, '1 piece for 55 000: tray size unknown, the previous purchase is used');
  ----------------------------------------------------------------------------

  -- Current cost prices, recipe rows and dish costs follow (313).
  for v_key in
    select product_key from public.bazaar_ingredient_price_sources
    union select product_key from public.bazaar_cost_line_corrections order by 1
  loop
    perform public.refresh_bazaar_ingredient_cost_price(v_key);
  end loop;

  if public.refresh_dish_costs_since(c_from, c_batch,
    'Dish costs of past sales follow the Daily Bazaar price of the day (owner request, December 2026)', true, 0.15) = 0 then
    raise exception 'Nothing was recalculated';
  end if;

  -- 04:30 in Tashkent.
  if to_regnamespace('cron') is not null then
    perform cron.schedule('zar-kebab-daily-dish-costs', '30 23 * * *', 'select public.refresh_open_dish_cost_days();');
  else
    raise notice 'pg_cron is not enabled: schedule public.refresh_open_dish_cost_days() daily at 23:30 UTC';
  end if;
end;
$start$;

notify pgrst, 'reload schema';

commit;
