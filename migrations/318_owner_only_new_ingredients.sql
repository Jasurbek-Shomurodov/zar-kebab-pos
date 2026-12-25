-- Only an owner may create an ingredient.
--
-- Admins with Ingredients access kept adding ingredients that already existed
-- under another spelling. They still edit the price, unit and category, archive
-- and restore, and everyone buys existing ingredients exactly as before, but a
-- new name now needs an active owner, whichever way it arrives:
--   * a new catalog row, or an old free-text name (161) brought into the catalog;
--   * renaming a catalog ingredient (a change of case, spaces or apostrophe is
--     not a new name);
--   * a Tech Card row naming something that is not in the catalog.
-- The checks are triggers, so every present and future write path meets them.
-- Migrations and service jobs (no signed-in user) are not staff and stay allowed.
-- No existing row is changed. Works with the UI that is live before this change.
begin;
set local lock_timeout = '5s';

create or replace function public.require_owner_for_new_ingredient()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or public.is_owner() then
    return null;
  end if;
  -- Free-text names outside the catalog are never offered; 317 guards the purchase lines that use them.
  if not new.is_catalog_managed then
    return null;
  end if;
  if tg_op = 'INSERT' or not old.is_catalog_managed then
    raise exception 'Only an owner can add a new ingredient: "%"', new.product_name
      using errcode = '42501', hint = 'INGREDIENT_OWNER_ONLY', detail = new.product_name;
  end if;
  if public.normalize_bazaar_product_key(new.product_name)
    is distinct from public.normalize_bazaar_product_key(old.product_name) then
    raise exception 'Only an owner can rename an ingredient: "%"', old.product_name
      using errcode = '42501', hint = 'INGREDIENT_OWNER_ONLY', detail = old.product_name;
  end if;
  return null;
end;
$$;

-- AFTER: an upsert of an existing ingredient fires the update branch only, and
-- the row is final (guard_bazaar_product_catalog_identity has already run).
drop trigger if exists require_owner_for_new_ingredient on public.bazaar_product_catalog;
create trigger require_owner_for_new_ingredient
after insert or update on public.bazaar_product_catalog
for each row execute function public.require_owner_for_new_ingredient();

-- Saving a Tech Card deletes and re-inserts its rows. A few recipes still hold
-- names from before the catalog; remember those for the rest of the transaction
-- so the card stays editable.
create or replace function public.remember_removed_tech_card_ingredient_name()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not exists (
    select 1 from public.bazaar_product_catalog catalog
    where catalog.is_catalog_managed and lower(btrim(catalog.product_name)) = lower(btrim(old.name))
  ) then
    perform set_config(
      'app.removed_tech_card_ingredient_names',
      (coalesce(nullif(current_setting('app.removed_tech_card_ingredient_names', true), ''), '[]')::jsonb
        || jsonb_build_array(lower(btrim(old.name))))::text,
      true
    );
  end if;
  return old;
end;
$$;

drop trigger if exists remember_removed_tech_card_ingredient_name on public.menu_item_tech_card_ingredients;
create trigger remember_removed_tech_card_ingredient_name
before delete on public.menu_item_tech_card_ingredients
for each row execute function public.remember_removed_tech_card_ingredient_name();

create or replace function public.require_known_tech_card_ingredient()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  ingredient_name text := lower(btrim(new.name));
begin
  if auth.uid() is null
    or exists (
      select 1 from public.bazaar_product_catalog catalog
      where catalog.is_catalog_managed and lower(btrim(catalog.product_name)) = ingredient_name
    )
    or exists (
      select 1 from public.menu_item_tech_card_ingredients ingredient
      where lower(btrim(ingredient.name)) = ingredient_name
    )
    or coalesce(nullif(current_setting('app.removed_tech_card_ingredient_names', true), ''), '[]')::jsonb ? ingredient_name
    or public.is_owner() then
    return new;
  end if;
  raise exception 'Only an owner can add a new ingredient: "%"', btrim(new.name)
    using errcode = '42501', hint = 'INGREDIENT_OWNER_ONLY', detail = btrim(new.name);
end;
$$;

drop trigger if exists require_known_tech_card_ingredient on public.menu_item_tech_card_ingredients;
create trigger require_known_tech_card_ingredient
before insert or update of name on public.menu_item_tech_card_ingredients
for each row execute function public.require_known_tech_card_ingredient();

revoke all on function public.require_owner_for_new_ingredient() from public, anon, authenticated;
revoke all on function public.remember_removed_tech_card_ingredient_name() from public, anon, authenticated;
revoke all on function public.require_known_tech_card_ingredient() from public, anon, authenticated;

commit;
