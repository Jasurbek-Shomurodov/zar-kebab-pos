-- Nothing an active Tech Card uses may be archived.
--
-- Three archived dishes were still included in active sets (Kofte mol go'shti
-- in Zar Assorti; Napoleon and Rulet Shashlik in Shashlik assorti and Bosh
-- oshpazdan katta assorti), so those sets were costed and sold from products
-- that no longer exist in the menu. Ingredients already warned in the app
-- (242) but the database allowed it.
--
-- 1. Archiving a dish (menu_items.deleted_at set) is refused while an active
--    dish includes it in a Tech Card. Hint MENU_ITEM_USED_IN_TECH_CARD; detail
--    is a JSON array of {menu_item_id, variant_option_id} of the sets to fix.
-- 2. Archiving a catalog ingredient (bazaar_product_catalog.is_active false)
--    is refused while an active dish's Tech Card uses it (same name match as
--    227/228/242). Hint INGREDIENT_USED_IN_TECH_CARD, same detail shape.
-- 3. The three dishes above are restored, hidden from the public menu and
--    waiters, so they stay sellable only as parts of their sets.
--
-- Only ids are returned in the error detail: no quantities or prices.

begin;
set local lock_timeout = '5s';

create or replace function public.menu_item_tech_card_includers(p_menu_item_id text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('menu_item_id', used.menu_item_id, 'variant_option_id', used.variant_option_id)
                            order by used.menu_item_id, used.variant_option_id), '[]'::jsonb)
  from (
    select distinct component.menu_item_id, coalesce(component.variant_option_id, '') as variant_option_id
    from public.menu_item_tech_card_components component
    join public.menu_items parent on parent.id = component.menu_item_id and parent.deleted_at is null
    where component.component_menu_item_id = p_menu_item_id
      and component.menu_item_id <> p_menu_item_id
  ) used;
$$;

create or replace function public.ingredient_tech_card_users(p_product_name text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('menu_item_id', used.menu_item_id, 'variant_option_id', used.variant_option_id)
                            order by used.menu_item_id, used.variant_option_id), '[]'::jsonb)
  from (
    select distinct ingredient.menu_item_id, coalesce(ingredient.variant_option_id, '') as variant_option_id
    from public.menu_item_tech_card_ingredients ingredient
    join public.menu_items item on item.id = ingredient.menu_item_id and item.deleted_at is null
    where lower(btrim(ingredient.name)) = lower(btrim(p_product_name))
  ) used;
$$;

revoke all on function public.menu_item_tech_card_includers(text) from public, anon, authenticated;
revoke all on function public.ingredient_tech_card_users(text) from public, anon, authenticated;

create or replace function public.reject_archiving_menu_item_in_tech_card()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  users jsonb;
begin
  if old.deleted_at is null and new.deleted_at is not null then
    users := public.menu_item_tech_card_includers(new.id);
    if jsonb_array_length(users) > 0 then
      raise exception 'This dish is included in an active Tech Card'
        using errcode = '23503', hint = 'MENU_ITEM_USED_IN_TECH_CARD', detail = users::text;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists menu_items_reject_archiving_tech_card_part on public.menu_items;
create trigger menu_items_reject_archiving_tech_card_part
  before update of deleted_at on public.menu_items
  for each row execute function public.reject_archiving_menu_item_in_tech_card();

create or replace function public.reject_archiving_ingredient_in_tech_card()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  users jsonb;
begin
  if coalesce(old.is_active, true) and new.is_active is false then
    users := public.ingredient_tech_card_users(new.product_name);
    if jsonb_array_length(users) > 0 then
      raise exception 'This ingredient is used in an active Tech Card'
        using errcode = '23503', hint = 'INGREDIENT_USED_IN_TECH_CARD', detail = users::text;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists bazaar_catalog_reject_archiving_tech_card_ingredient on public.bazaar_product_catalog;
create trigger bazaar_catalog_reject_archiving_tech_card_ingredient
  before update of is_active on public.bazaar_product_catalog
  for each row execute function public.reject_archiving_ingredient_in_tech_card();

revoke all on function public.reject_archiving_menu_item_in_tech_card() from public, anon, authenticated;
revoke all on function public.reject_archiving_ingredient_in_tech_card() from public, anon, authenticated;

-- Restore every archived dish an active Tech Card still includes, hidden from
-- the public menu and waiters so it does not reappear as a dish of its own.
update public.menu_items item
set deleted_at = null,
    public_hidden = true,
    waiter_hidden = true,
    show_in_cashier_quick_items = false
where item.deleted_at is not null
  and exists (
    select 1
    from public.menu_item_tech_card_components component
    join public.menu_items parent on parent.id = component.menu_item_id and parent.deleted_at is null
    where component.component_menu_item_id = item.id
  );

-- Same for catalog ingredients: none today, but keep the rule true.
update public.bazaar_product_catalog catalog
set is_active = true, updated_at = now()
where catalog.is_active is false
  and jsonb_array_length(public.ingredient_tech_card_users(catalog.product_name)) > 0;

notify pgrst, 'reload schema';

commit;
