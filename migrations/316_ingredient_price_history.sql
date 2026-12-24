-- Ingredient price history for the price graph on Ingredients: every usable
-- Daily Bazaar price of an added (catalog-managed) ingredient, in the
-- ingredient's own unit, so the page can show whether prices overall go up or
-- down (src/lib/ingredientPriceIndex.js).
--
-- Same price as everywhere else: bazaar_purchase_unit_price (313) and the
-- audited corrections of mistyped lines (315). Lines whose unit cannot be
-- converted are left out. Archived ingredients stay in: archiving one must not
-- rewrite the past. The last 425 days: a year on the graph plus 60 days of
-- earlier prices to start from.
--
-- Read-only. Same access and ingredient scope as get_ingredient_purchase_sheet
-- (279). One jsonb value, so the 1000-row cap does not apply.
-- Requires 315.

begin;
set local lock_timeout = '5s';

create or replace function public.get_ingredient_price_history()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare result jsonb;
begin
  if public.current_staff_can_access('ingredients') is not true then
    raise exception 'Ingredients access required' using errcode = '42501';
  end if;
  with lines as (
    select c.product_key, c.product_name, c.category, p.purchase_date,
      public.bazaar_purchase_unit_price(
        i.unit, c.unit, i.line_total::numeric,
        case when fix.product_key is null then i.quantity else fix.use_quantity end
      ) as unit_price,
      i.line_total::bigint as paid, p.created_at, i.sort_order, i.id
    from public.bazaar_purchase_items i
    join public.bazaar_purchases p on p.id = i.purchase_id
    join public.bazaar_product_catalog c on c.product_key = i.product_key and c.is_catalog_managed is true
    left join public.bazaar_cost_line_corrections fix
      on fix.product_key = i.product_key and fix.purchase_date = p.purchase_date
      and fix.quantity = i.quantity and fix.unit = i.unit and fix.line_total = i.line_total
    where p.purchase_date between timezone('Asia/Tashkent', now())::date - 425 and timezone('Asia/Tashkent', now())::date
  ), ingredients as (
    select product_key, min(product_name) as product_name, min(category) as category,
      jsonb_agg(jsonb_build_array(purchase_date, unit_price, paid)
        order by purchase_date, created_at, sort_order, id) as prices
    from lines
    where unit_price is not null
    group by product_key
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'key', product_key, 'name', product_name, 'category', category, 'prices', prices
  ) order by product_key), '[]'::jsonb)
  into result
  from ingredients;
  return result;
end;
$$;
revoke all on function public.get_ingredient_price_history() from public, anon;
grant execute on function public.get_ingredient_price_history() to authenticated;

notify pgrst, 'reload schema';

commit;
