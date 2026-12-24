-- Stock write-offs: goods that are missing, spoiled or damaged.
--
-- A write-off is its own record, never an expenses row. The goods were paid
-- for when they were bought (Daily Bazaar and other purchases are expensed on
-- the purchase day), so every cash figure (Accounting, Reports net income,
-- Monthly estimate, Owner profit) already contains them: writing the loss as
-- another expense would count the same money twice, and it would fire the
-- expense audit, date-window and Investor triggers. Figures built on the cost
-- of what was sold (Dashboard net profit, Financial analysis gross profit, the
-- daily Investor report) contain nothing for goods that were never sold, so
-- those subtract the write-off value.
--
--   * Ingredient: quantity in the ingredient's own unit and its value. The
--     unit cost is the cost price of the latest Daily Bazaar purchase (313)
--     when there is one and the estimate price otherwise. Ingredient stock is
--     not tracked, so nothing is deducted.
--   * Menu product: quantity and value from the protected product or variant
--     cost, and the shelf count of that product or variant goes down in the
--     same transaction, exactly as a paid order lowers it (106/154). A count
--     of zero means the product is not counted: the loss is recorded and the
--     count is left alone. More than the count is refused.
--   * The name, unit, unit cost and value are frozen on the row.
--   * Cancelling keeps the row and puts back the count that was taken.
--   * Dates: today and the three days before (Tashkent), never in a month
--     closed as owner profit; a closed month's write-off cannot be cancelled.
--   * Writes go through write_off_stock and cancel_stock_write_off only
--     (owner or admin with Ingredients access). The caller makes the id, so a
--     repeat of the same request changes nothing.
--   * Each write-off and each cancellation queues one immutable Investor
--     message on the shared queue (189).
--
-- Deploy the Telegram sender that renders stock_written_off and
-- stock_write_off_cancelled before applying. Requires 186, 189 and 257.
begin;
set local lock_timeout = '5s';

do $requires$
begin
  if to_regprocedure('public.current_staff_can_manage_bazaar_ingredients()') is null then
    raise exception 'Apply migrations/186_ingredients_feature_and_movement.sql before 314';
  end if;
  if to_regclass('public.ingredient_investor_notifications') is null then
    raise exception 'Apply migrations/189_ingredient_investor_notifications.sql before 314';
  end if;
  if to_regprocedure('public.accounting_closed_through()') is null then
    raise exception 'Apply migrations/257_owner_profit_month_close.sql before 314';
  end if;
end;
$requires$;

create table if not exists public.stock_write_offs (
  id uuid primary key,
  write_off_date date not null,
  kind text not null check (kind in ('ingredient', 'product')),
  product_key text,
  menu_item_id text,
  variant_group_id text not null default '',
  variant_option_id text not null default '',
  item_names jsonb not null check (jsonb_typeof(item_names) = 'object'),
  variant_names jsonb not null default '{}'::jsonb check (jsonb_typeof(variant_names) = 'object'),
  quantity numeric(14,3) not null check (quantity > 0 and quantity <= 1000000),
  unit text not null,
  unit_cost numeric(14,4) not null check (unit_cost >= 0),
  total_value bigint not null check (total_value >= 0),
  cost_source text not null check (cost_source in ('bazaar', 'estimate', 'product', 'variant')),
  reason text not null check (reason in ('missing', 'spoiled', 'damaged', 'other')),
  note text not null default '' check (char_length(note) <= 500),
  stock_deducted integer not null default 0 check (stock_deducted >= 0),
  parent_stock_deducted integer not null default 0 check (parent_stock_deducted >= 0),
  created_by uuid references auth.users(id) on delete set null,
  created_by_name text not null default '',
  created_at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancelled_by uuid references auth.users(id) on delete set null,
  cancelled_by_name text not null default '',
  cancel_note text not null default '' check (char_length(cancel_note) <= 500),
  constraint stock_write_offs_target check (
    (kind = 'ingredient' and product_key is not null and menu_item_id is null
      and variant_group_id = '' and variant_option_id = '')
    or (kind = 'product' and menu_item_id is not null and product_key is null)
  )
);

create index if not exists stock_write_offs_date_idx on public.stock_write_offs (write_off_date);

-- Read and written only through the functions below; the Telegram cron reads
-- with the service role.
alter table public.stock_write_offs enable row level security;
revoke all on public.stock_write_offs from public, anon, authenticated;
-- The daily Telegram report reads the day's total with the service role: grant
-- it explicitly instead of relying on the project's default privileges.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select on public.stock_write_offs to service_role;
  end if;
end $$;

alter table public.ingredient_investor_notifications
  drop constraint if exists ingredient_investor_notifications_event_type_check;
alter table public.ingredient_investor_notifications
  add constraint ingredient_investor_notifications_event_type_check
  check (event_type in ('created', 'updated', 'archived', 'restored', 'month_closed', 'month_reopened',
    'menu_price_changed', 'inventory_added', 'inventory_count_changed', 'expense_deleted', 'expense_updated',
    'stock_written_off', 'stock_write_off_cancelled'));

-- The shelf count of one variant, or NULL when the product has no such variant.
create or replace function public.menu_item_variant_stock(p_option_groups jsonb, p_group_id text, p_option_id text)
returns integer
language sql
immutable
set search_path = public
as $$
  select case when coalesce(option_value ->> 'stock_count', '') ~ '^[0-9]+$'
    then (option_value ->> 'stock_count')::integer else 0 end
  from jsonb_array_elements(case when jsonb_typeof(p_option_groups) = 'array' then p_option_groups else '[]'::jsonb end) option_group
  cross join lateral jsonb_array_elements(
    case when jsonb_typeof(option_group -> 'options') = 'array' then option_group -> 'options' else '[]'::jsonb end
  ) option_value
  where option_group ->> 'id' = p_group_id and option_value ->> 'id' = p_option_id
  limit 1;
$$;

-- option_groups with one variant's shelf count set to p_stock; everything else untouched.
create or replace function public.menu_item_set_variant_stock(
  p_option_groups jsonb, p_group_id text, p_option_id text, p_stock integer
) returns jsonb
language sql
immutable
set search_path = public
as $$
  select coalesce(jsonb_agg(
    case when option_group ->> 'id' = p_group_id and jsonb_typeof(option_group -> 'options') = 'array'
      then jsonb_set(option_group, '{options}', (
        select coalesce(jsonb_agg(
          case when option_value ->> 'id' = p_option_id
            then jsonb_set(option_value, '{stock_count}', to_jsonb(greatest(p_stock, 0)), true)
            else option_value end
          order by option_position), '[]'::jsonb)
        from jsonb_array_elements(option_group -> 'options') with ordinality as options(option_value, option_position)
      ), true)
      else option_group end
    order by group_position), '[]'::jsonb)
  from jsonb_array_elements(p_option_groups) with ordinality as option_groups(option_group, group_position);
$$;

-- One write-off as the app reads it.
create or replace function public.stock_write_off_json(p_row public.stock_write_offs)
returns jsonb
language sql
stable
set search_path = public
as $$
  select jsonb_build_object(
    'id', p_row.id,
    'write_off_date', p_row.write_off_date,
    'kind', p_row.kind,
    'product_key', p_row.product_key,
    'menu_item_id', p_row.menu_item_id,
    'variant_group_id', p_row.variant_group_id,
    'variant_option_id', p_row.variant_option_id,
    'item_names', p_row.item_names,
    'variant_names', p_row.variant_names,
    'quantity', p_row.quantity,
    'unit', p_row.unit,
    'unit_cost', p_row.unit_cost,
    'total_value', p_row.total_value,
    'cost_source', p_row.cost_source,
    'reason', p_row.reason,
    'note', p_row.note,
    'stock_deducted', p_row.stock_deducted,
    'parent_stock_deducted', p_row.parent_stock_deducted,
    'created_by_name', p_row.created_by_name,
    'created_at', p_row.created_at,
    'cancelled_at', p_row.cancelled_at,
    'cancelled_by_name', p_row.cancelled_by_name,
    'cancel_note', p_row.cancel_note
  );
$$;

create or replace function public.queue_stock_write_off_investor_notification(
  p_row public.stock_write_offs, p_event_type text
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_month_start date := date_trunc('month', p_row.write_off_date)::date;
begin
  insert into public.ingredient_investor_notifications(product_key, event_type, snapshot)
  values ('write_off:' || p_row.id, p_event_type, public.stock_write_off_json(p_row) || jsonb_build_object(
    'event_type', p_event_type,
    'actor_name', case when p_event_type = 'stock_write_off_cancelled'
      then p_row.cancelled_by_name else p_row.created_by_name end,
    'month_total', (
      select coalesce(sum(w.total_value), 0) from public.stock_write_offs w
      where w.cancelled_at is null
        and w.write_off_date >= v_month_start
        and w.write_off_date < (v_month_start + interval '1 month')::date
    ),
    'changed_at', now()
  ));
end;
$$;

create or replace function public.write_off_stock(
  p_id uuid,
  p_kind text,
  p_write_off_date date,
  p_quantity numeric,
  p_reason text,
  p_note text default '',
  p_product_key text default null,
  p_menu_item_id text default null,
  p_variant_group_id text default '',
  p_variant_option_id text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Tashkent')::date;
  v_closed_through date := public.accounting_closed_through();
  v_note text := btrim(coalesce(p_note, ''));
  v_group_id text := coalesce(p_variant_group_id, '');
  v_option_id text := coalesce(p_variant_option_id, '');
  v_quantity numeric(14,3) := round(p_quantity, 3);
  v_existing public.stock_write_offs%rowtype;
  v_row public.stock_write_offs%rowtype;
  v_catalog record;
  v_item record;
  v_actor_name text;
  v_unit_cost numeric(14,4);
  v_cost_source text;
  v_unit text;
  v_item_names jsonb;
  v_variant_names jsonb := '{}'::jsonb;
  v_variant jsonb;
  v_has_variants boolean;
  v_count integer;
  v_whole integer;
  v_stock_deducted integer := 0;
  v_parent_deducted integer := 0;
begin
  if public.current_staff_can_manage_bazaar_ingredients() is not true then
    raise exception 'Only an owner or admin with Ingredients access can write off stock' using errcode = '42501';
  end if;
  if p_id is null then
    raise exception 'A write-off id is required' using errcode = '22023';
  end if;
  if p_kind is null or p_kind not in ('ingredient', 'product') then
    raise exception 'A write-off is for an ingredient or a menu product' using errcode = '22023';
  end if;
  if p_reason is null or p_reason not in ('missing', 'spoiled', 'damaged', 'other') then
    raise exception 'A write-off reason is required' using errcode = '22023';
  end if;
  if char_length(v_note) > 500 then
    raise exception 'A write-off note can be at most 500 characters' using errcode = '22023';
  end if;
  if v_quantity is null or v_quantity <= 0 or v_quantity > 1000000 then
    raise exception 'A write-off quantity must be more than zero' using errcode = '22023', hint = 'WRITE_OFF_QUANTITY_INVALID';
  end if;

  -- One request at a time per id, so a double tap cannot take the count twice.
  perform pg_advisory_xact_lock(hashtextextended('stock_write_off:' || p_id::text, 0));
  select * into v_existing from public.stock_write_offs where id = p_id;
  if found then
    if (v_existing.kind, v_existing.write_off_date, v_existing.quantity, v_existing.reason,
        v_existing.product_key, v_existing.menu_item_id, v_existing.variant_group_id, v_existing.variant_option_id)
      is distinct from (p_kind, p_write_off_date, v_quantity, p_reason,
        case when p_kind = 'ingredient' then p_product_key end,
        case when p_kind = 'product' then p_menu_item_id end,
        case when p_kind = 'product' then v_group_id else '' end,
        case when p_kind = 'product' then v_option_id else '' end) then
      raise exception 'This write-off id was already used for another write-off' using errcode = '22023';
    end if;
    return public.stock_write_off_json(v_existing);
  end if;

  if p_write_off_date is null or p_write_off_date > v_today or p_write_off_date < v_today - 3 then
    raise exception 'A write-off can be dated today or one of the three days before'
      using errcode = '22023', hint = 'WRITE_OFF_DATE_OUT_OF_RANGE';
  end if;
  if v_closed_through is not null and p_write_off_date <= v_closed_through then
    raise exception 'accounting_month_closed: % is closed as owner profit and cannot change',
      to_char(p_write_off_date, 'YYYY-MM') using errcode = '22007', hint = 'WRITE_OFF_MONTH_CLOSED';
  end if;

  select coalesce(nullif(btrim(full_name), ''), nullif(btrim(email), ''), '')
    into v_actor_name from public.profiles where id = auth.uid();

  if p_kind = 'ingredient' then
    select c.product_key, c.product_name, c.unit,
      nullif((to_jsonb(c) ->> 'cost_unit_price')::numeric, 0) as cost_unit_price,
      c.normal_unit_price::numeric as normal_unit_price
    into v_catalog
    from public.bazaar_product_catalog c
    where c.product_key = p_product_key;
    if not found then
      raise exception 'This ingredient was not found' using errcode = '22023', hint = 'WRITE_OFF_ITEM_NOT_FOUND';
    end if;
    v_unit := v_catalog.unit;
    v_unit_cost := coalesce(v_catalog.cost_unit_price, v_catalog.normal_unit_price, 0);
    v_cost_source := case when v_catalog.cost_unit_price is not null then 'bazaar' else 'estimate' end;
    v_item_names := jsonb_build_object('uz', v_catalog.product_name, 'ru', v_catalog.product_name, 'en', v_catalog.product_name);
  else
    select i.id, i.name_uz, i.name_ru, i.name_en, i.stock_count, i.option_groups,
      coalesce(i.sale_unit, 'piece') as sale_unit
    into v_item
    from public.menu_items i
    where i.id = p_menu_item_id and i.deleted_at is null
    for update;
    if not found then
      raise exception 'This menu product was not found' using errcode = '22023', hint = 'WRITE_OFF_ITEM_NOT_FOUND';
    end if;
    v_unit := v_item.sale_unit;
    v_item_names := jsonb_build_object('uz', v_item.name_uz, 'ru', v_item.name_ru, 'en', v_item.name_en);

    v_has_variants := exists (
      select 1
      from jsonb_array_elements(case when jsonb_typeof(v_item.option_groups) = 'array' then v_item.option_groups else '[]'::jsonb end) option_group
      where jsonb_typeof(option_group -> 'options') = 'array' and jsonb_array_length(option_group -> 'options') > 0
    );
    if v_has_variants and v_option_id = '' then
      raise exception 'Choose which variant is written off' using errcode = '22023', hint = 'WRITE_OFF_VARIANT_REQUIRED';
    end if;
    if v_option_id <> '' then
      select option_value into v_variant
      from jsonb_array_elements(case when jsonb_typeof(v_item.option_groups) = 'array' then v_item.option_groups else '[]'::jsonb end) option_group
      cross join lateral jsonb_array_elements(
        case when jsonb_typeof(option_group -> 'options') = 'array' then option_group -> 'options' else '[]'::jsonb end
      ) option_value
      where option_group ->> 'id' = v_group_id and option_value ->> 'id' = v_option_id
      limit 1;
      if v_variant is null then
        raise exception 'This variant was not found' using errcode = '22023', hint = 'WRITE_OFF_ITEM_NOT_FOUND';
      end if;
      v_variant_names := jsonb_build_object(
        'uz', coalesce(v_variant ->> 'label_uz', v_variant ->> 'label', ''),
        'ru', coalesce(v_variant ->> 'label_ru', v_variant ->> 'label', ''),
        'en', coalesce(v_variant ->> 'label_en', v_variant ->> 'label', '')
      );
    else
      v_group_id := '';
    end if;

    select
      case when v_option_id <> '' and coalesce(c.variant_costs ->> v_option_id, '') ~ '^[0-9]+(\.[0-9]+)?$'
        then (c.variant_costs ->> v_option_id)::numeric else c.cost_price::numeric end,
      case when v_option_id <> '' and coalesce(c.variant_costs ->> v_option_id, '') ~ '^[0-9]+(\.[0-9]+)?$'
        then 'variant' else 'product' end
    into v_unit_cost, v_cost_source
    from public.menu_item_costs c where c.menu_item_id = v_item.id;
    v_unit_cost := coalesce(v_unit_cost, 0);
    v_cost_source := coalesce(v_cost_source, 'product');

    -- Shelf counts are whole pieces; a product sold by weight has no count.
    if v_item.sale_unit = 'piece' then
      if v_quantity <> trunc(v_quantity) then
        raise exception 'A product counted in pieces is written off in whole pieces'
          using errcode = '22023', hint = 'WRITE_OFF_QUANTITY_INVALID';
      end if;
      v_whole := v_quantity::integer;
      v_count := case when v_option_id <> ''
        then coalesce(public.menu_item_variant_stock(v_item.option_groups, v_group_id, v_option_id), 0)
        else coalesce(v_item.stock_count, 0) end;
      if v_count > 0 and v_whole > v_count then
        raise exception 'Only % on the shelf', v_count
          using errcode = '22023', hint = 'WRITE_OFF_EXCEEDS_STOCK', detail = v_count::text;
      end if;
      if v_option_id <> '' then
        if v_count > 0 then
          v_stock_deducted := v_whole;
        end if;
        -- A sale lowers the product count along with the variant count; so does a loss.
        v_parent_deducted := least(coalesce(v_item.stock_count, 0), v_whole);
      elsif v_count > 0 then
        v_parent_deducted := v_whole;
      end if;
      if v_stock_deducted > 0 or v_parent_deducted > 0 then
        update public.menu_items
        set stock_count = stock_count - v_parent_deducted,
            option_groups = case when v_stock_deducted > 0
              then public.menu_item_set_variant_stock(option_groups, v_group_id, v_option_id, v_count - v_stock_deducted)
              else option_groups end
        where id = v_item.id;
      end if;
    end if;
  end if;

  insert into public.stock_write_offs (
    id, write_off_date, kind, product_key, menu_item_id, variant_group_id, variant_option_id,
    item_names, variant_names, quantity, unit, unit_cost, total_value, cost_source, reason, note,
    stock_deducted, parent_stock_deducted, created_by, created_by_name
  ) values (
    p_id, p_write_off_date, p_kind,
    case when p_kind = 'ingredient' then p_product_key end,
    case when p_kind = 'product' then p_menu_item_id end,
    case when p_kind = 'product' then v_group_id else '' end,
    case when p_kind = 'product' then v_option_id else '' end,
    v_item_names, v_variant_names, v_quantity, v_unit, v_unit_cost,
    round(v_quantity * v_unit_cost)::bigint, v_cost_source, p_reason, v_note,
    v_stock_deducted, v_parent_deducted, auth.uid(), coalesce(v_actor_name, '')
  )
  returning * into v_row;

  perform public.queue_stock_write_off_investor_notification(v_row, 'stock_written_off');
  return public.stock_write_off_json(v_row);
end;
$$;

-- Cancel a write-off: the row stays as history and the count it took comes back.
create or replace function public.cancel_stock_write_off(p_id uuid, p_note text default '')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_closed_through date := public.accounting_closed_through();
  v_note text := btrim(coalesce(p_note, ''));
  v_row public.stock_write_offs%rowtype;
  v_item record;
  v_actor_name text;
  v_variant_stock integer;
begin
  if public.current_staff_can_manage_bazaar_ingredients() is not true then
    raise exception 'Only an owner or admin with Ingredients access can cancel a write-off' using errcode = '42501';
  end if;
  if p_id is null then
    raise exception 'A write-off id is required' using errcode = '22023';
  end if;
  if char_length(v_note) > 500 then
    raise exception 'A note can be at most 500 characters' using errcode = '22023';
  end if;

  select * into v_row from public.stock_write_offs where id = p_id for update;
  if not found then
    raise exception 'This write-off was not found' using errcode = '22023', hint = 'WRITE_OFF_NOT_FOUND';
  end if;
  if v_row.cancelled_at is not null then
    return public.stock_write_off_json(v_row);
  end if;
  if v_closed_through is not null and v_row.write_off_date <= v_closed_through then
    raise exception 'accounting_month_closed: % is closed as owner profit and cannot change',
      to_char(v_row.write_off_date, 'YYYY-MM') using errcode = '22007', hint = 'WRITE_OFF_MONTH_CLOSED';
  end if;

  if v_row.kind = 'product' and (v_row.stock_deducted > 0 or v_row.parent_stock_deducted > 0) then
    select i.id, i.stock_count, i.option_groups into v_item
    from public.menu_items i where i.id = v_row.menu_item_id for update;
    if found then
      v_variant_stock := case when v_row.stock_deducted > 0
        then public.menu_item_variant_stock(v_item.option_groups, v_row.variant_group_id, v_row.variant_option_id) end;
      update public.menu_items
      set stock_count = stock_count + v_row.parent_stock_deducted,
          option_groups = case when v_variant_stock is not null
            then public.menu_item_set_variant_stock(
              option_groups, v_row.variant_group_id, v_row.variant_option_id, v_variant_stock + v_row.stock_deducted)
            else option_groups end
      where id = v_item.id;
    end if;
  end if;

  select coalesce(nullif(btrim(full_name), ''), nullif(btrim(email), ''), '')
    into v_actor_name from public.profiles where id = auth.uid();

  update public.stock_write_offs
  set cancelled_at = now(), cancelled_by = auth.uid(), cancelled_by_name = coalesce(v_actor_name, ''), cancel_note = v_note
  where id = p_id
  returning * into v_row;

  perform public.queue_stock_write_off_investor_notification(v_row, 'stock_write_off_cancelled');
  return public.stock_write_off_json(v_row);
end;
$$;

-- The write-off page: every write-off in the range, cancelled ones included,
-- newest first, with the total of those that stand.
create or replace function public.get_stock_write_offs(p_date_from date, p_date_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if public.current_staff_can_manage_bazaar_ingredients() is not true then
    raise exception 'Only an owner or admin with Ingredients access can read write-offs' using errcode = '42501';
  end if;
  if p_date_from is null or p_date_to is null or p_date_to < p_date_from or p_date_to - p_date_from > 366 then
    raise exception 'Ask for a range of at most 366 days' using errcode = '22023';
  end if;

  return jsonb_build_object(
    'total', coalesce((
      select sum(w.total_value) from public.stock_write_offs w
      where w.cancelled_at is null and w.write_off_date between p_date_from and p_date_to
    ), 0),
    'write_offs', coalesce((
      select jsonb_agg(public.stock_write_off_json(w) order by w.write_off_date desc, w.created_at desc, w.id)
      from public.stock_write_offs w
      where w.write_off_date between p_date_from and p_date_to
    ), '[]'::jsonb)
  );
end;
$$;

-- Money pages: the value of standing write-offs in a range, in total and per
-- day. No item names, quantities or unit costs.
create or replace function public.get_stock_write_off_totals(p_date_from date, p_date_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not (
    coalesce(public.current_staff_can_access_any(array['dashboard', 'expenses', 'reports', 'financial_analysis']), false)
    or public.current_staff_can_manage_bazaar_ingredients()
  ) then
    raise exception 'Cost access is required' using errcode = '42501';
  end if;
  if p_date_from is null or p_date_to is null or p_date_to < p_date_from or p_date_to - p_date_from > 3700 then
    raise exception 'Ask for a valid date range' using errcode = '22023';
  end if;

  return (
    with days as (
      select w.write_off_date, sum(w.total_value)::bigint as total, count(*)::integer as write_off_count
      from public.stock_write_offs w
      where w.cancelled_at is null and w.write_off_date between p_date_from and p_date_to
      group by w.write_off_date
    )
    select jsonb_build_object(
      'total', coalesce(sum(days.total), 0),
      'count', coalesce(sum(days.write_off_count), 0),
      'days', coalesce(jsonb_agg(jsonb_build_object('date', days.write_off_date, 'total', days.total)
        order by days.write_off_date), '[]'::jsonb)
    )
    from days
  );
end;
$$;

revoke all on function public.menu_item_variant_stock(jsonb, text, text) from public, anon, authenticated;
revoke all on function public.menu_item_set_variant_stock(jsonb, text, text, integer) from public, anon, authenticated;
revoke all on function public.stock_write_off_json(public.stock_write_offs) from public, anon, authenticated;
revoke all on function public.queue_stock_write_off_investor_notification(public.stock_write_offs, text) from public, anon, authenticated;
revoke all on function public.write_off_stock(uuid, text, date, numeric, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.write_off_stock(uuid, text, date, numeric, text, text, text, text, text, text) to authenticated;
revoke all on function public.cancel_stock_write_off(uuid, text) from public, anon, authenticated;
grant execute on function public.cancel_stock_write_off(uuid, text) to authenticated;
revoke all on function public.get_stock_write_offs(date, date) from public, anon, authenticated;
grant execute on function public.get_stock_write_offs(date, date) to authenticated;
revoke all on function public.get_stock_write_off_totals(date, date) from public, anon, authenticated;
grant execute on function public.get_stock_write_off_totals(date, date) to authenticated;

notify pgrst, 'reload schema';

commit;
