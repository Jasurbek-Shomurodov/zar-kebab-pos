-- Owner-approved, audited correction of two paid sale costs saved from a
-- Tech Card unit typo. Paid order costs stay immutable everywhere else; this
-- is a narrow exception like 201, for these two order items only.
--
-- 1. Mango – Marakuya choyi, sold 15 Nov 2026 (order o1794747010120): the
--    recipe held 40 kg mango purée, 40 kg passion fruit purée, 30 kg lemon and
--    5 kg green tea per cup instead of grams. Saved cost 13 901 000 UZS;
--    with grams it is 14 900 UZS (the fixed Tech Card's cost).
-- 2. "Zarkebab" assorti, sold 1 Nov 2026 (order o1793530612598): its included
--    Qozon kabob held 200 "g" of lamb priced 170 000 UZS per gram, which is
--    the price per kg. Saved cost 34 104 757 UZS; only that line changes,
--    from 34 000 000 to 34 000 UZS, giving 138 757 UZS.
--
-- The same typo is corrected in each item's service-only ingredient snapshot
-- so ingredient usage stops counting 80 kg of purée. Each row is changed only
-- while it still holds the wrong value, so re-running does nothing. Every
-- change is recorded with its before/after values in
-- order_item_cost_corrections. Prices, payments, quantities, categories and
-- all other orders are untouched. Migration 280 stops new Tech Cards costing
-- more than their selling price.

begin;
set local lock_timeout = '5s';

create table if not exists public.order_item_cost_corrections (
  id bigint generated always as identity primary key,
  order_item_id uuid not null,
  order_id text not null,
  cost_before integer not null,
  cost_after integer not null,
  ingredients_before jsonb,
  ingredients_after jsonb,
  reason text not null,
  migration text not null,
  corrected_at timestamptz not null default now(),
  unique (order_item_id, migration)
);

alter table public.order_item_cost_corrections enable row level security;
revoke all on table public.order_item_cost_corrections from public, anon, authenticated;

do $$
declare
  guard_state text;
  fix record;
  current_cost integer;
  current_order text;
  before_ingredients jsonb;
  after_ingredients jsonb;
begin
  select trigger.tgenabled::text
    into guard_state
    from pg_trigger as trigger
   where trigger.tgrelid = 'public.order_items'::regclass
     and trigger.tgname = 'guard_paid_order_items'
     and not trigger.tgisinternal
   limit 1;

  if guard_state in ('O', 'R', 'A') then
    execute 'alter table public.order_items disable trigger guard_paid_order_items';
  end if;

  for fix in
    select * from (values
      (
        '3b725d7e-94cc-4ead-b0c6-fd5f9635236f'::uuid, 'o1794747010120', 13901000, 14900,
        -- ingredient name -> {unit, quantity} with the grams typed as kg fixed
        '{"Mango pyure": {"unit": "kg", "from": 40, "to": 0.04},
          "Marakuya pyuresi": {"unit": "kg", "from": 40, "to": 0.04},
          "Limon": {"unit": "kg", "from": 30, "to": 0.03},
          "Ko''k choy": {"unit": "kg", "from": 5, "to": 0.005}}'::jsonb,
        'Mango – Marakuya choyi Tech Card had grams typed as kg (40 kg purée per cup)'
      ),
      (
        '920bfd84-def0-4fe8-b1bd-305cf750e22c'::uuid, 'o1793530612598', 34104757, 138757,
        '{"qo''y go''shti": {"unit": "g", "to_unit": "kg", "from": 200, "to": 0.2}}'::jsonb,
        'Included Qozon kabob had lamb priced 170 000 UZS per gram instead of per kg'
      )
    ) as fixes(order_item_id, order_id, wrong_cost, right_cost, ingredient_fixes, reason)
  loop
    select item.cost_price, item.order_id
      into current_cost, current_order
      from public.order_items item
     where item.id = fix.order_item_id;

    -- Only the known wrong value is corrected; anything else is left alone.
    continue when current_cost is distinct from fix.wrong_cost or current_order is distinct from fix.order_id;

    select snapshot.ingredients into before_ingredients
      from public.order_item_tech_card_ingredient_snapshots snapshot
     where snapshot.order_item_id = fix.order_item_id;

    if before_ingredients is not null then
      select jsonb_agg(
               case
                 when fix.ingredient_fixes ? (line ->> 'name')
                  and line ->> 'unit' = fix.ingredient_fixes -> (line ->> 'name') ->> 'unit'
                  and (line ->> 'quantity_per_portion')::numeric = (fix.ingredient_fixes -> (line ->> 'name') ->> 'from')::numeric
                 then line
                   || jsonb_build_object('quantity_per_portion', (fix.ingredient_fixes -> (line ->> 'name') ->> 'to')::numeric)
                   || jsonb_build_object('unit', coalesce(fix.ingredient_fixes -> (line ->> 'name') ->> 'to_unit', line ->> 'unit'))
                 else line
               end
               order by ordinality)
        into after_ingredients
        from jsonb_array_elements(before_ingredients) with ordinality as lines(line, ordinality);

      update public.order_item_tech_card_ingredient_snapshots
         set ingredients = after_ingredients
       where order_item_id = fix.order_item_id;
    end if;

    update public.order_items
       set cost_price = fix.right_cost
     where id = fix.order_item_id
       and cost_price = fix.wrong_cost;

    insert into public.order_item_cost_corrections (
      order_item_id, order_id, cost_before, cost_after,
      ingredients_before, ingredients_after, reason, migration
    ) values (
      fix.order_item_id, fix.order_id, fix.wrong_cost, fix.right_cost,
      before_ingredients, after_ingredients, fix.reason, '303_correct_tech_card_unit_typo_costs'
    )
    on conflict (order_item_id, migration) do nothing;
  end loop;

  if guard_state in ('O', 'R', 'A') then
    execute 'alter table public.order_items enable trigger guard_paid_order_items';
  end if;
end;
$$;

notify pgrst, 'reload schema';

commit;
