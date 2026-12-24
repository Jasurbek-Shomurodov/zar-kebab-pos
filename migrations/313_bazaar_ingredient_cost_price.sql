-- Each ingredient now has two prices.
--
--   Estimate price: bazaar_product_catalog.normal_unit_price, typed by admins
--     in Ingredients (unchanged).
--   Cost price: cost_unit_price, the unit price of the ingredient's latest
--     Daily Bazaar line by purchase date (paid total / quantity), with the
--     date and line it came from. Only this migration's functions write it.
--
-- Whenever a Daily Bazaar purchase is saved, edited, re-dated or deleted, the
-- cost price of every ingredient it touched is re-read from the latest line
-- that remains, at the end of the transaction. A backdated purchase therefore
-- never overrides a newer one, and deleting the newest falls back to the one
-- before it.
--
-- Tech Card ingredient rows are priced from the cost price when there is one
-- and from the estimate otherwise (same name link and unit conversion as
-- 227/228/239). The price is set by the database on every row write, so a
-- recipe can no longer be saved with a stale or hand-made price. The existing
-- cost sync (183/236/280) then refreshes the protected current dish costs.
--
-- Rules:
--   * A line bought in a unit that cannot be converted to the ingredient's
--     unit (only g<->kg and ml<->l convert) is skipped.
--   * An ingredient that was never bought keeps cost price NULL and its
--     recipes keep the estimate.
--   * A purchase dated after today (Tashkent) is not used until a later
--     purchase save of that ingredient finds its date reached.
--   * A Daily Bazaar save is never refused because a dish would now cost more
--     than its selling price: the 280 check is skipped for that transaction
--     only. Such a dish shows a negative margin on its Tech Card and in the
--     Financial analysis cost checks once sold.
--   * Because a dish may now already be over its price, the strict 280 check
--     (recipe, estimate, manual cost edits) refuses only a change that raises
--     a dish's cost above its price; a dish that was already over and did not
--     get more expensive no longer blocks unrelated edits. A selling-price
--     edit is refused only for a card whose own price is lowered below cost.
--
-- Paid order cost_price and sold-item ingredient snapshots are untouched:
-- only current and future costs change.
-- Requires 239 and 280.
begin;
set local lock_timeout = '5s';

do $requires$
begin
  if to_regprocedure('public.tech_card_unit_price_from_bazaar(text,numeric,text,integer)') is null then
    raise exception 'Apply migrations/239_bazaar_ingredient_pieces_per_unit.sql before 313';
  end if;
  if to_regprocedure('public.raise_tech_card_cost_overruns(text[])') is null then
    raise exception 'Apply migrations/280_tech_card_cost_within_price.sql before 313';
  end if;
end;
$requires$;

alter table public.bazaar_product_catalog
  add column if not exists cost_unit_price numeric(14,4),
  add column if not exists cost_price_date date,
  add column if not exists cost_purchase_item_id uuid;

alter table public.bazaar_product_catalog
  drop constraint if exists bazaar_product_catalog_cost_price_check;
alter table public.bazaar_product_catalog
  add constraint bazaar_product_catalog_cost_price_check check (
    (cost_unit_price is null and cost_price_date is null and cost_purchase_item_id is null)
    or (cost_unit_price > 0 and cost_price_date is not null and cost_purchase_item_id is not null)
  );

-- Unit price of one purchase line in the ingredient's own unit; NULL when the
-- line's unit cannot be converted or the result is not a usable price.
create or replace function public.bazaar_purchase_unit_price(
  item_unit text, catalog_unit text, line_total numeric, quantity numeric
) returns numeric
language sql
immutable
set search_path = public
as $$
  with units(unit, dimension, base) as (
    values ('g', 'mass', 1::numeric), ('kg', 'mass', 1000), ('ml', 'volume', 1), ('l', 'volume', 1000)
  ), priced as (
    select case
      when coalesce(quantity, 0) <= 0 or coalesce(line_total, 0) <= 0 then null
      when lower(btrim(item_unit)) = lower(btrim(catalog_unit)) then round(line_total / quantity, 4)
      else (
        select round(line_total / quantity * target.base / origin.base, 4)
        from units origin
        join units target on target.dimension = origin.dimension
        where origin.unit = lower(btrim(item_unit)) and target.unit = lower(btrim(catalog_unit))
      )
    end as value
  )
  select case when value > 0 and value < 10000000000 then value end from priced;
$$;

-- The latest usable Daily Bazaar line of an ingredient.
create or replace function public.bazaar_ingredient_latest_cost(p_product_key text, p_unit text)
returns table (unit_price numeric, purchase_date date, purchase_item_id uuid)
language sql
stable
security definer
set search_path = public
as $$
  select price.value, purchase.purchase_date, item.id
  from public.bazaar_purchase_items item
  join public.bazaar_purchases purchase on purchase.id = item.purchase_id
  cross join lateral (
    select public.bazaar_purchase_unit_price(item.unit, p_unit, item.line_total::numeric, item.quantity) as value
  ) price
  where item.product_key = p_product_key
    and price.value is not null
    and purchase.purchase_date <= (now() at time zone 'Asia/Tashkent')::date
  order by purchase.purchase_date desc, purchase.created_at desc, item.sort_order desc, item.id desc
  limit 1;
$$;

-- Cost price columns are written only by refresh_bazaar_ingredient_cost_price.
-- A unit change re-reads them, because the price is per unit.
create or replace function public.protect_bazaar_catalog_cost_price()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  latest record;
begin
  if coalesce(current_setting('app.bazaar_cost_price_sync', true), '') = 'on' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.cost_unit_price is not null or new.cost_price_date is not null or new.cost_purchase_item_id is not null then
      raise exception 'Ingredient cost price is set from Daily Bazaar purchases only'
        using errcode = '42501', hint = 'BAZAAR_COST_PRICE_READ_ONLY';
    end if;
  elsif (new.cost_unit_price, new.cost_price_date, new.cost_purchase_item_id)
    is distinct from (old.cost_unit_price, old.cost_price_date, old.cost_purchase_item_id) then
    raise exception 'Ingredient cost price is set from Daily Bazaar purchases only'
      using errcode = '42501', hint = 'BAZAAR_COST_PRICE_READ_ONLY';
  end if;
  if tg_op = 'INSERT' or new.unit is distinct from old.unit then
    select * into latest from public.bazaar_ingredient_latest_cost(new.product_key, new.unit);
    new.cost_unit_price := latest.unit_price;
    new.cost_price_date := latest.purchase_date;
    new.cost_purchase_item_id := latest.purchase_item_id;
  end if;
  return new;
end;
$$;

-- Named to run after guard_bazaar_product_catalog_identity, which may restore the unit.
drop trigger if exists protect_bazaar_catalog_cost_price on public.bazaar_product_catalog;
create trigger protect_bazaar_catalog_cost_price
before insert or update on public.bazaar_product_catalog
for each row execute function public.protect_bazaar_catalog_cost_price();

create or replace function public.refresh_bazaar_ingredient_cost_price(p_product_key text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  catalog_unit text;
  latest record;
begin
  select catalog.unit into catalog_unit
  from public.bazaar_product_catalog catalog
  where catalog.product_key = p_product_key
  for update;
  if not found then return; end if;

  select * into latest from public.bazaar_ingredient_latest_cost(p_product_key, catalog_unit);

  -- Until this transaction ends, the dish cost sync reports nothing as an error (see header).
  perform set_config('app.tech_card_cost_overrun_tolerated', 'on', true);
  perform set_config('app.bazaar_cost_price_sync', 'on', true);
  update public.bazaar_product_catalog catalog
  set cost_unit_price = latest.unit_price,
      cost_price_date = latest.purchase_date,
      cost_purchase_item_id = latest.purchase_item_id
  where catalog.product_key = p_product_key
    and (catalog.cost_unit_price, catalog.cost_price_date, catalog.cost_purchase_item_id)
      is distinct from (latest.unit_price, latest.purchase_date, latest.purchase_item_id);
  perform set_config('app.bazaar_cost_price_sync', 'off', true);
end;
$$;

create or replace function public.trigger_refresh_bazaar_ingredient_cost_price()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  touched_key text;
begin
  if tg_table_name = 'bazaar_purchases' then
    for touched_key in
      select distinct item.product_key from public.bazaar_purchase_items item
      where item.purchase_id = new.id order by 1
    loop
      perform public.refresh_bazaar_ingredient_cost_price(touched_key);
    end loop;
    return null;
  end if;
  if tg_op in ('UPDATE', 'DELETE') then
    perform public.refresh_bazaar_ingredient_cost_price(old.product_key);
  end if;
  if tg_op = 'INSERT' or (tg_op = 'UPDATE' and new.product_key is distinct from old.product_key) then
    perform public.refresh_bazaar_ingredient_cost_price(new.product_key);
  end if;
  return null;
end;
$$;

-- Deferred: a purchase edit deletes and re-inserts its lines, and only the
-- final state of the transaction may set a price.
drop trigger if exists bazaar_purchase_items_refresh_cost_price on public.bazaar_purchase_items;
create constraint trigger bazaar_purchase_items_refresh_cost_price
after insert or update or delete on public.bazaar_purchase_items
deferrable initially deferred
for each row execute function public.trigger_refresh_bazaar_ingredient_cost_price();

drop trigger if exists bazaar_purchases_refresh_cost_price on public.bazaar_purchases;
create constraint trigger bazaar_purchases_refresh_cost_price
after update on public.bazaar_purchases
deferrable initially deferred
for each row when (old.purchase_date is distinct from new.purchase_date)
execute function public.trigger_refresh_bazaar_ingredient_cost_price();

-- Same as 239, priced from the cost price when there is one. A zero price
-- (legacy ingredient without estimate or purchase) leaves the row price alone.
create or replace function public.sync_tech_card_ingredients_from_bazaar_catalog()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  old_name text := lower(btrim(old.product_name));
  new_name text := lower(btrim(new.product_name));
  effective_price numeric := nullif(coalesce(new.cost_unit_price, new.normal_unit_price::numeric), 0);
begin
  if (old.normal_unit_price, old.product_name, old.unit, old.pieces_per_unit, old.cost_unit_price)
    is not distinct from (new.normal_unit_price, new.product_name, new.unit, new.pieces_per_unit, new.cost_unit_price) then
    return new;
  end if;
  -- An ambiguous name cannot identify which catalog price a recipe uses.
  if exists (
    select 1 from public.bazaar_product_catalog other
    where other.product_key <> new.product_key
      and lower(btrim(other.product_name)) in (old_name, new_name)
  ) then
    return new;
  end if;

  update public.menu_item_tech_card_ingredients ingredient
  set unit_price_uzs = coalesce(
        public.tech_card_unit_price_from_bazaar(new.unit, effective_price, ingredient.unit, new.pieces_per_unit),
        ingredient.unit_price_uzs
      ),
      name = btrim(new.product_name),
      updated_at = now()
  where lower(btrim(ingredient.name)) = old_name
    and (ingredient.unit_price_uzs, ingredient.name) is distinct from (
      coalesce(
        public.tech_card_unit_price_from_bazaar(new.unit, effective_price, ingredient.unit, new.pieces_per_unit),
        ingredient.unit_price_uzs
      ),
      btrim(new.product_name)
    );

  return new;
end;
$$;

drop trigger if exists bazaar_catalog_sync_tech_card_ingredients on public.bazaar_product_catalog;
create trigger bazaar_catalog_sync_tech_card_ingredients
after update of normal_unit_price, product_name, unit, pieces_per_unit, cost_unit_price on public.bazaar_product_catalog
for each row execute function public.sync_tech_card_ingredients_from_bazaar_catalog();

-- A recipe row named after exactly one catalog ingredient always carries that
-- ingredient's price, whatever the client sent. Unlinked names, incompatible
-- units and zero prices keep the submitted price, as before.
create or replace function public.apply_bazaar_price_to_tech_card_ingredient()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  catalog_price numeric;
begin
  select public.tech_card_unit_price_from_bazaar(
    min(catalog.unit),
    nullif(min(coalesce(catalog.cost_unit_price, catalog.normal_unit_price::numeric)), 0),
    new.unit,
    min(catalog.pieces_per_unit)
  )
  into catalog_price
  from public.bazaar_product_catalog catalog
  where lower(btrim(catalog.product_name)) = lower(btrim(new.name))
  having count(*) = 1;

  if catalog_price is not null then
    new.unit_price_uzs := catalog_price;
  end if;
  return new;
end;
$$;

drop trigger if exists tech_card_ingredients_apply_bazaar_price on public.menu_item_tech_card_ingredients;
create trigger tech_card_ingredients_apply_bazaar_price
before insert or update of name, unit, unit_price_uzs on public.menu_item_tech_card_ingredients
for each row execute function public.apply_bazaar_price_to_tech_card_ingredient();

-- Same as 280, except that a Daily Bazaar price refresh never fails the
-- purchase save (its transaction skips the two closing checks), and that the
-- cost-within-price check reports only dishes this sync made more expensive.
create or replace function public.sync_menu_item_tech_card_real_costs_for(p_menu_item_ids text[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  affected text[];
  pass integer;
  changed_count integer;
  previous_costs jsonb;
  overruns jsonb;
begin
  if p_menu_item_ids is null or cardinality(p_menu_item_ids) = 0 then return; end if;

  with recursive closure(menu_item_id) as (
    select distinct seed from unnest(p_menu_item_ids) seed where coalesce(seed, '') <> ''
    union
    select component.menu_item_id
    from public.menu_item_tech_card_components component
    join closure on closure.menu_item_id = component.component_menu_item_id
  )
  select coalesce(array_agg(menu_item_id), '{}') into affected from closure;
  if cardinality(affected) = 0 then return; end if;

  -- Cost writes inside this function must not recursively schedule another sync.
  perform set_config('app.tech_card_cost_sync_running', 'on', true);

  select coalesce(jsonb_object_agg(item_cost.menu_item_id,
    jsonb_build_object('base', item_cost.cost_price, 'variants', item_cost.variant_costs)), '{}'::jsonb)
  into previous_costs
  from public.menu_item_costs item_cost
  where item_cost.menu_item_id = any(affected);

  update public.menu_item_costs item_cost
  set cost_source = 'manual', updated_at = now()
  where item_cost.menu_item_id = any(affected)
    and item_cost.cost_source = 'tech_card'
    and not exists (
      select 1 from public.menu_item_tech_cards card
      where card.menu_item_id = item_cost.menu_item_id and card.variant_option_id = ''
    );

  -- One pass per dependency level at most; stop as soon as costs converge.
  for pass in 0..cardinality(affected) loop
    insert into public.menu_item_costs (menu_item_id, cost_price, variant_costs, cost_source, updated_at)
    select
      item.id,
      coalesce(base.cost_price, existing.cost_price, 0)::integer,
      coalesce(existing.variant_costs, '{}'::jsonb) || coalesce(variants.costs, '{}'::jsonb),
      case when base.cost_price is not null then 'tech_card' else coalesce(existing.cost_source, 'manual') end,
      now()
    from public.menu_items item
    left join public.menu_item_costs existing on existing.menu_item_id = item.id
    left join lateral (
      select public.calculate_menu_item_variant_tech_card_real_cost(item.id, '') as cost_price
      where exists (
        select 1 from public.menu_item_tech_cards card
        where card.menu_item_id = item.id and card.variant_option_id = ''
      )
    ) base on true
    left join lateral (
      select jsonb_object_agg(card.variant_option_id, calculated.cost_price) as costs
      from public.menu_item_tech_cards card
      cross join lateral (
        select public.calculate_menu_item_variant_tech_card_real_cost(card.menu_item_id, card.variant_option_id) as cost_price
      ) calculated
      where card.menu_item_id = item.id and card.variant_option_id <> ''
        and calculated.cost_price is not null
    ) variants on true
    where item.id = any(affected)
      and (base.cost_price is not null or variants.costs is not null)
    on conflict (menu_item_id) do update set
      cost_price = excluded.cost_price,
      variant_costs = excluded.variant_costs,
      cost_source = excluded.cost_source,
      updated_at = excluded.updated_at
    where (menu_item_costs.cost_price, menu_item_costs.variant_costs, menu_item_costs.cost_source)
      is distinct from (excluded.cost_price, excluded.variant_costs, excluded.cost_source);
    get diagnostics changed_count = row_count;
    exit when changed_count = 0;
  end loop;

  if coalesce(current_setting('app.tech_card_cost_overrun_tolerated', true), '') <> 'on' then
    if exists (
      select 1 from public.menu_item_tech_cards card
      where card.menu_item_id = any(affected)
        and public.calculate_menu_item_variant_tech_card_real_cost(card.menu_item_id, card.variant_option_id) is null
    ) then
      raise exception 'Every included menu item must have a real cost';
    end if;

    -- A dish this change made more expensive (directly or through included
    -- dishes) must still cost less than or equal to what it sells for. A dish
    -- a Daily Bazaar price already left over its price is not reported again
    -- unless its cost rose.
    select coalesce(jsonb_agg(overrun order by overrun ->> 'menu_item_id', overrun ->> 'variant_option_id'), '[]'::jsonb)
    into overruns
    from jsonb_array_elements(public.tech_card_cost_overruns(affected)) overrun
    cross join lateral (
      select case
        when coalesce(overrun ->> 'variant_option_id', '') = ''
          then previous_costs -> (overrun ->> 'menu_item_id') ->> 'base'
        else previous_costs -> (overrun ->> 'menu_item_id') -> 'variants' ->> (overrun ->> 'variant_option_id')
      end as cost
    ) previous
    where coalesce(previous.cost, '') !~ '^[0-9]+(\.[0-9]+)?$'
      or (overrun ->> 'cost')::numeric > previous.cost::numeric;
    if jsonb_array_length(overruns) > 0 then
      raise exception 'Tech card cost is higher than the selling price'
        using errcode = 'P0001', detail = overruns::text, hint = 'TECH_CARD_COST_EXCEEDS_PRICE';
    end if;
  end if;
  perform set_config('app.tech_card_cost_sync_running', 'off', true);
end;
$$;

-- tech_card_selling_price (280) for a given row image, so the price guard can
-- compare a card's selling price before and after an update.
create or replace function public.tech_card_selling_price_of(
  item_price numeric, item_option_groups jsonb, target_variant_option_id text
) returns numeric
language sql
immutable
set search_path = public
as $$
  select case
    when coalesce(target_variant_option_id, '') = '' then item_price
    else (
      select case
        when coalesce(option_value ->> 'price', '') ~ '^[0-9]+(\.[0-9]+)?$' and (option_value ->> 'price')::numeric > 0
          then (option_value ->> 'price')::numeric
        else item_price + case
          when coalesce(option_value ->> 'price_delta', '') ~ '^-?[0-9]+(\.[0-9]+)?$' then (option_value ->> 'price_delta')::numeric
          else 0 end
      end
      from jsonb_array_elements(case when jsonb_typeof(item_option_groups) = 'array' then item_option_groups else '[]'::jsonb end) option_group
      cross join lateral jsonb_array_elements(case when jsonb_typeof(option_group -> 'options') = 'array' then option_group -> 'options' else '[]'::jsonb end) option_value
      where option_value ->> 'id' = target_variant_option_id
      limit 1
    )
  end;
$$;

-- Same as 280, except that only a card whose own selling price went down (or
-- whose option is new) is refused: a dish a Daily Bazaar price left over its
-- price must stay correctable, and its other prices editable.
create or replace function public.guard_menu_item_price_above_tech_card_cost()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  overruns jsonb;
begin
  if new.deleted_at is null
    and (old.price is distinct from new.price
      or public.menu_item_option_price_signature(old.option_groups)
        is distinct from public.menu_item_option_price_signature(new.option_groups)) then
    select coalesce(jsonb_agg(overrun order by overrun ->> 'variant_option_id'), '[]'::jsonb)
    into overruns
    from jsonb_array_elements(public.tech_card_cost_overruns(array[new.id])) overrun
    cross join lateral (
      select public.tech_card_selling_price_of(old.price::numeric, old.option_groups, overrun ->> 'variant_option_id') as price
    ) previous
    where previous.price is null
      or (overrun ->> 'price')::numeric < previous.price;
    if jsonb_array_length(overruns) > 0 then
      raise exception 'Tech card cost is higher than the selling price'
        using errcode = 'P0001', detail = overruns::text, hint = 'TECH_CARD_COST_EXCEEDS_PRICE';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.tech_card_selling_price_of(numeric, jsonb, text) from public, anon, authenticated;
revoke all on function public.guard_menu_item_price_above_tech_card_cost() from public, anon, authenticated;
revoke all on function public.bazaar_purchase_unit_price(text, text, numeric, numeric) from public, anon, authenticated;
revoke all on function public.bazaar_ingredient_latest_cost(text, text) from public, anon, authenticated;
revoke all on function public.protect_bazaar_catalog_cost_price() from public, anon, authenticated;
revoke all on function public.refresh_bazaar_ingredient_cost_price(text) from public, anon, authenticated;
revoke all on function public.trigger_refresh_bazaar_ingredient_cost_price() from public, anon, authenticated;
revoke all on function public.sync_tech_card_ingredients_from_bazaar_catalog() from public, anon, authenticated;
revoke all on function public.apply_bazaar_price_to_tech_card_ingredient() from public, anon, authenticated;
revoke all on function public.sync_menu_item_tech_card_real_costs_for(text[]) from public, anon, authenticated;

-- Fill the cost price of every ingredient from the purchase history. Recipe
-- rows and current dish costs follow through the triggers above.
do $backfill$
declare
  ingredient_key text;
begin
  for ingredient_key in select product_key from public.bazaar_product_catalog order by product_key loop
    perform public.refresh_bazaar_ingredient_cost_price(ingredient_key);
  end loop;
end;
$backfill$;

commit;
