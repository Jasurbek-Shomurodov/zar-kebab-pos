-- Archived ingredients and Daily Bazaar.
--
-- A new line still needs an active, catalog-managed ingredient (161). An
-- archived one is now refused by name, with a hint the page can translate.
--
-- Editing a purchase deletes and re-inserts its lines, so a past purchase could
-- not be corrected once one of its ingredients was archived (or came from the
-- free-text names before 161). A line that the purchase already had, with the
-- same id and the same ingredient, is now kept: its saved name, category, unit
-- and normal price stay, and only quantity, total and note follow the edit.
--
-- The saved line is read from the purchase's latest audit snapshot, which
-- save_bazaar_purchase writes on every save, so a removed line cannot return and
-- a line cannot be switched to an archived ingredient. A line switched to another
-- active ingredient now takes that ingredient's normal price (163 kept the old one's).
-- Works with the UI that is
-- live before this change.
begin;
set local lock_timeout = '5s';

create or replace function public.require_bazaar_catalog_ingredient()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  ingredient public.bazaar_product_catalog%rowtype;
  previous_item jsonb;
  saved_line jsonb;
  snapshot_price bigint := 0;
begin
  select *
  into ingredient
  from public.bazaar_product_catalog as catalog
  where catalog.product_key = new.product_key;

  if ingredient.product_key is null
    or not ingredient.is_catalog_managed
    or not ingredient.is_active then
    select line.item
    into saved_line
    from (
      select audit.new_snapshot
      from public.bazaar_purchase_audit as audit
      where audit.purchase_id = new.purchase_id
      order by audit.changed_at desc, audit.id desc
      limit 1
    ) as latest
    cross join lateral jsonb_array_elements(coalesce(latest.new_snapshot -> 'items', '[]'::jsonb)) as line(item)
    where line.item ->> 'id' = new.id::text
      and line.item ->> 'product_key' = new.product_key
    limit 1;

    if saved_line is null then
      if ingredient.is_catalog_managed and not ingredient.is_active then
        raise exception 'Ingredient "%" is archived. Restore it on the Ingredients page to buy it again.', ingredient.product_name
          using hint = 'BAZAAR_INGREDIENT_ARCHIVED', detail = ingredient.product_name;
      end if;
      raise exception 'Choose an active ingredient from the Daily Bazaar catalog';
    end if;

    -- Lines saved before 163 have no normal price: they stay without a comparison.
    snapshot_price := coalesce(nullif(saved_line ->> 'normal_unit_price', '')::bigint, 0);
    new.product_name := saved_line ->> 'product_name';
    new.category := saved_line ->> 'category';
    new.unit := saved_line ->> 'unit';
    new.normal_unit_price := snapshot_price::integer;
    new.normal_line_total := round(new.quantity * snapshot_price)::bigint;
    new.price_difference := case
      when snapshot_price > 0 then new.line_total::bigint - new.normal_line_total
      else 0
    end;
    return new;
  end if;

  -- Updates reuse the immutable price snapshot for the same durable line id and
  -- ingredient: a line switched to another ingredient takes that one's price.
  select prior.item
  into previous_item
  from public.bazaar_purchase_audit as audit
  cross join lateral jsonb_array_elements(coalesce(audit.new_snapshot -> 'items', '[]'::jsonb)) as prior(item)
  where audit.purchase_id = new.purchase_id
    and prior.item ->> 'id' = new.id::text
    and prior.item ->> 'product_key' = new.product_key
  order by audit.changed_at desc, audit.id desc
  limit 1;

  snapshot_price := coalesce(nullif(previous_item ->> 'normal_unit_price', '')::bigint, 0);
  if snapshot_price <= 0 then
    snapshot_price := ingredient.normal_unit_price;
  end if;
  if snapshot_price <= 0 then
    raise exception 'The selected Bazaar ingredient needs a normal unit price';
  end if;

  new.product_name := ingredient.product_name;
  new.category := ingredient.category;
  new.unit := ingredient.unit;
  new.normal_unit_price := snapshot_price::integer;
  new.normal_line_total := round(new.quantity * snapshot_price)::bigint;
  new.price_difference := new.line_total::bigint - new.normal_line_total;
  return new;
end;
$$;

revoke all on function public.require_bazaar_catalog_ingredient() from public, anon, authenticated;

commit;
