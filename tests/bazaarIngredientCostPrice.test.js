import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { getBazaarIngredientRecipePrice, isBazaarCostPriceFarFromEstimate, isBazaarLinePriceFarFromEstimate } from '../src/lib/bazaar.js'
import { getBazaarIngredientTechCardPatch, getTechCardIngredientPriceSource } from '../src/lib/techCards.js'

// Migration 313: an ingredient's cost price is the unit price of its latest
// Daily Bazaar line, maintained by the database only, and Tech Card rows and
// current dish costs follow it. Paid history is never touched.

const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const migration = read('migrations/313_bazaar_ingredient_cost_price.sql')

function functionSource(sql, name) {
  const start = sql.indexOf(`create or replace function public.${name}(`)
  assert.notEqual(start, -1, name)
  const end = sql.indexOf('\n$$;', start)
  return sql.slice(start, end + 4)
}

const P1 = '00000000-0000-4000-8000-0000000000a1'
const P2 = '00000000-0000-4000-8000-0000000000a2'
const P3 = '00000000-0000-4000-8000-0000000000a3'
const FUTURE = '00000000-0000-4000-8000-0000000000af'
const item = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

async function setup({ applyMigration = true } = {}) {
  const db = new PGlite()
  await db.exec(`
    create role anon; create role authenticated;
    create table public.bazaar_product_catalog (
      product_key text primary key, product_name text not null, category text not null default 'vegetables',
      unit text not null, normal_unit_price integer not null default 0, pieces_per_unit integer,
      is_active boolean not null default true, is_catalog_managed boolean not null default true,
      last_purchase_date date, updated_at timestamptz default now()
    );
    create table public.bazaar_purchases (
      id uuid primary key, purchase_date date not null, created_at timestamptz not null default now()
    );
    create table public.bazaar_purchase_items (
      id uuid primary key, purchase_id uuid not null references public.bazaar_purchases(id) on delete cascade,
      product_key text not null, quantity numeric(12,3) not null check (quantity > 0), unit text not null,
      line_total integer not null check (line_total > 0), sort_order integer not null default 0
    );
    create table public.menu_items (id text primary key, price integer not null, option_groups jsonb default '[]', deleted_at timestamptz);
    create table public.menu_item_costs (
      menu_item_id text primary key, cost_price integer not null default 0, variant_costs jsonb not null default '{}',
      cost_source text not null default 'manual', updated_at timestamptz default now()
    );
    create table public.menu_item_tech_cards (
      menu_item_id text not null, variant_option_id text not null default '', portion_count numeric not null default 1,
      primary key (menu_item_id, variant_option_id)
    );
    create table public.menu_item_tech_card_ingredients (
      id serial primary key, menu_item_id text not null, variant_option_id text not null default '',
      name text not null, quantity numeric not null, unit text not null, unit_price_uzs numeric(14,4) not null default 0,
      updated_at timestamptz default now()
    );
    create table public.menu_item_tech_card_components (
      id serial primary key, menu_item_id text not null, variant_option_id text not null default '',
      component_menu_item_id text not null, quantity numeric not null default 1, selected_options jsonb not null default '{}'
    );
    create table public.order_items (id text primary key, cost_price integer not null);
  `)
  await db.exec(functionSource(read('migrations/160_daily_bazaar_ingredient_catalog.sql'), 'guard_bazaar_product_catalog_identity'))
  await db.exec(functionSource(read('migrations/228_tech_card_ingredient_unit_conversion.sql'), 'tech_card_unit_price_from_bazaar'))
  await db.exec(functionSource(read('migrations/239_bazaar_ingredient_pieces_per_unit.sql'), 'tech_card_unit_price_from_bazaar'))
  await db.exec(functionSource(read('migrations/156_variant_tech_cards.sql'), 'calculate_menu_item_variant_tech_card_real_cost'))
  const sync = read('migrations/236_targeted_tech_card_cost_sync.sql')
  await db.exec(functionSource(sync, 'mark_tech_card_costs_dirty'))
  await db.exec(functionSource(sync, 'trigger_sync_menu_item_tech_card_real_costs'))
  const guard = read('migrations/280_tech_card_cost_within_price.sql')
  for (const name of ['tech_card_selling_price', 'tech_card_cost_overruns', 'raise_tech_card_cost_overruns', 'sync_menu_item_tech_card_real_costs_for', 'menu_item_option_price_signature', 'guard_menu_item_price_above_tech_card_cost']) {
    await db.exec(functionSource(guard, name))
  }
  await db.exec(`
    create trigger guard_bazaar_product_catalog_identity before update on public.bazaar_product_catalog
      for each row execute function public.guard_bazaar_product_catalog_identity();
    create trigger menu_items_guard_price_above_tech_card_cost after update of price, option_groups on public.menu_items
      for each row execute function public.guard_menu_item_price_above_tech_card_cost();
    create trigger tech_card_ingredients_mark_costs_dirty before insert or update or delete on public.menu_item_tech_card_ingredients
      for each row execute function public.mark_tech_card_costs_dirty();
    create constraint trigger tech_card_ingredients_sync_real_cost after insert or update or delete on public.menu_item_tech_card_ingredients
      deferrable initially deferred for each row execute function public.trigger_sync_menu_item_tech_card_real_costs();

    insert into public.bazaar_product_catalog (product_key, product_name, unit, normal_unit_price) values
      ('bodring', 'Bodring', 'kg', 9000),
      ('guruch', 'Guruch', 'kg', 20000),
      ('tuz', 'Tuz', 'kg', 3000),
      ('sous', 'Sous', 'kg', 60000);
    insert into public.menu_items (id, price) values ('salad', 40000), ('other', 90000);
    insert into public.menu_item_costs (menu_item_id, cost_price) values ('salad', 0), ('other', 0);
    insert into public.menu_item_tech_cards (menu_item_id, portion_count) values ('salad', 1), ('other', 1);
    insert into public.menu_item_tech_card_ingredients (menu_item_id, name, quantity, unit, unit_price_uzs) values
      ('salad', 'Bodring', 200, 'g', 9),
      ('salad', 'Tuz', 10, 'g', 3),
      ('salad', 'Uy sirkasi', 1, 'piece', 500),
      ('other', 'Guruch', 1, 'kg', 20000);
    insert into public.order_items values ('paid-1', 2330);
  `)
  if (applyMigration) await db.exec(migration)
  return db
}

const catalog = async (db, key) => (await db.query(
  'select cost_unit_price::float8 as cost, cost_price_date::text as day, cost_purchase_item_id as line from public.bazaar_product_catalog where product_key = $1', [key],
)).rows[0]
const rowPrice = async (db, name) => Number((await db.query(
  'select unit_price_uzs from public.menu_item_tech_card_ingredients where name = $1', [name],
)).rows[0].unit_price_uzs)
const dishCost = async (db, id) => (await db.query('select cost_price, cost_source from public.menu_item_costs where menu_item_id = $1', [id])).rows[0]

async function buy(db, purchaseId, day, lines, { createdAt = `${day} 10:00+05` } = {}) {
  const values = lines.map(([id, key, quantity, unit, total], index) => `('${item(id)}', '${purchaseId}', '${key}', ${quantity}, '${unit}', ${total}, ${index})`).join(', ')
  await db.exec(`begin;
    insert into public.bazaar_purchases (id, purchase_date, created_at) values ('${purchaseId}', '${day}', '${createdAt}');
    insert into public.bazaar_purchase_items (id, purchase_id, product_key, quantity, unit, line_total, sort_order) values ${values};
  commit;`)
}

test('a new purchase sets the cost price, reprices recipe rows and the current dish cost', async t => {
  const db = await setup()
  t.after(() => db.close())
  // Never bought: no cost price, recipes keep the estimate.
  assert.deepEqual(await catalog(db, 'bodring'), { cost: null, day: null, line: null })
  assert.equal(await rowPrice(db, 'Bodring'), 9)

  await buy(db, P1, '2026-12-20', [[1, 'bodring', 2, 'kg', 90000]])
  assert.deepEqual(await catalog(db, 'bodring'), { cost: 45000, day: '2026-12-20', line: item(1) })
  // 45 000 UZS/kg is 45 UZS per gram in the recipe row.
  assert.equal(await rowPrice(db, 'Bodring'), 45)
  // 200 g * 45 + 10 g * 3 + 1 * 500.
  assert.deepEqual(await dishCost(db, 'salad'), { cost_price: 9530, cost_source: 'tech_card' })
  // Ingredients without a purchase and unlinked rows are untouched, like other dishes and paid history.
  assert.equal(await rowPrice(db, 'Tuz'), 3)
  assert.equal(await rowPrice(db, 'Uy sirkasi'), 500)
  assert.equal(await rowPrice(db, 'Guruch'), 20000)
  assert.equal((await db.query(`select cost_price from public.order_items where id = 'paid-1'`)).rows[0].cost_price, 2330)
})

test('the latest purchase date wins: backdated entries, edits, date moves and deletes re-read history', async t => {
  const db = await setup()
  t.after(() => db.close())
  await buy(db, P1, '2026-12-20', [[1, 'bodring', 2, 'kg', 90000]])

  // A backdated purchase never overrides the newer one.
  await buy(db, P2, '2026-12-18', [[2, 'bodring', 1, 'kg', 20000]])
  assert.equal((await catalog(db, 'bodring')).cost, 45000)

  // An edit replaces the lines inside one transaction, as save_bazaar_purchase does.
  await db.exec(`begin;
    delete from public.bazaar_purchase_items where purchase_id = '${P1}';
    insert into public.bazaar_purchase_items (id, purchase_id, product_key, quantity, unit, line_total) values ('${item(1)}', '${P1}', 'bodring', 2, 'kg', 60000);
  commit;`)
  assert.deepEqual(await catalog(db, 'bodring'), { cost: 30000, day: '2026-12-20', line: item(1) })
  assert.equal(await rowPrice(db, 'Bodring'), 30)

  // Moving the older purchase to a later day makes it the latest.
  await db.exec(`update public.bazaar_purchases set purchase_date = '2026-12-22' where id = '${P2}'`)
  assert.deepEqual(await catalog(db, 'bodring'), { cost: 20000, day: '2026-12-22', line: item(2) })

  // Deleting the newest purchase falls back to the one before it.
  await db.exec(`delete from public.bazaar_purchases where id = '${P2}'`)
  assert.deepEqual(await catalog(db, 'bodring'), { cost: 30000, day: '2026-12-20', line: item(1) })

  // Two purchases on one day: the one entered last wins.
  await buy(db, P3, '2026-12-20', [[3, 'bodring', 1, 'kg', 33000]], { createdAt: '2026-12-20 18:00+05' })
  assert.equal((await catalog(db, 'bodring')).cost, 33000)

  // With no purchase left the cost price is cleared and recipes return to the estimate.
  await db.exec('delete from public.bazaar_purchases')
  assert.deepEqual(await catalog(db, 'bodring'), { cost: null, day: null, line: null })
  assert.equal(await rowPrice(db, 'Bodring'), 9)
  assert.deepEqual(await dishCost(db, 'salad'), { cost_price: 2330, cost_source: 'tech_card' })
})

test('units: g and kg convert, other units are skipped, unknown ingredients are ignored', async t => {
  const db = await setup()
  t.after(() => db.close())
  // 500 g for 10 000 is 20 000 per kg.
  await buy(db, P1, '2026-12-10', [[1, 'guruch', 500, 'g', 10000]])
  assert.equal((await catalog(db, 'guruch')).cost, 20000)

  // Bought per bottle while the ingredient is per kg: no cost price, estimate stays.
  await buy(db, P2, '2026-12-11', [[2, 'sous', 2, 'bottle', 50000], [3, 'no-such-ingredient', 1, 'kg', 99000]])
  assert.deepEqual(await catalog(db, 'sous'), { cost: null, day: null, line: null })

  // A later unusable line does not hide the earlier usable one.
  await buy(db, P3, '2026-12-12', [[4, 'guruch', 3, 'pcs', 30000]])
  assert.deepEqual(await catalog(db, 'guruch'), { cost: 20000, day: '2026-12-10', line: item(1) })

  // A purchase dated after today is not the latest price yet.
  await db.exec(`begin;
    insert into public.bazaar_purchases (id, purchase_date) values ('${FUTURE}', (now() at time zone 'Asia/Tashkent')::date + 30);
    insert into public.bazaar_purchase_items (id, purchase_id, product_key, quantity, unit, line_total) values ('${item(8)}', '${FUTURE}', 'guruch', 1, 'kg', 77000);
  commit;`)
  assert.deepEqual(await catalog(db, 'guruch'), { cost: 20000, day: '2026-12-10', line: item(1) })
  await db.exec(`delete from public.bazaar_purchases where id = '${FUTURE}'`)

  const price = async (itemUnit, catalogUnit, total, quantity) => (await db.query(
    'select public.bazaar_purchase_unit_price($1, $2, $3, $4)::float8 as value', [itemUnit, catalogUnit, total, quantity],
  )).rows[0].value
  assert.equal(await price('kg', 'g', 50000, 2), 25)
  assert.equal(await price('ml', 'l', 9000, 750), 12000)
  assert.equal(await price('kg', 'l', 9000, 1), null)
  assert.equal(await price('pcs', 'pack', 9000, 1), null)
  assert.equal(await price('box', 'box', 100000, 3), 33333.3333)
  assert.equal(await price('kg', 'kg', 0, 1), null)

  // When an admin changes the ingredient's unit the cost price is re-read for the new unit.
  await db.exec(`begin; select set_config('app.daily_bazaar_catalog_rpc', 'on', true);
    update public.bazaar_product_catalog set unit = 'g' where product_key = 'guruch'; commit;`)
  assert.deepEqual(await catalog(db, 'guruch'), { cost: 20, day: '2026-12-10', line: item(1) })
  await db.exec(`begin; select set_config('app.daily_bazaar_catalog_rpc', 'on', true);
    update public.bazaar_product_catalog set unit = 'pcs' where product_key = 'guruch'; commit;`)
  assert.deepEqual(await catalog(db, 'guruch'), { cost: 10000, day: '2026-12-12', line: item(4) })
})

test('nobody can write the cost price, and the estimate stays an admin field', async t => {
  const db = await setup()
  t.after(() => db.close())
  await buy(db, P1, '2026-12-20', [[1, 'bodring', 2, 'kg', 90000]])

  await assert.rejects(db.exec(`update public.bazaar_product_catalog set cost_unit_price = 1 where product_key = 'bodring'`), /Daily Bazaar purchases only/)
  await assert.rejects(db.exec(`update public.bazaar_product_catalog set cost_unit_price = null, cost_price_date = null, cost_purchase_item_id = null where product_key = 'bodring'`), /Daily Bazaar purchases only/)
  await assert.rejects(db.exec(`update public.bazaar_product_catalog set cost_price_date = '2026-01-01' where product_key = 'tuz'`), /Daily Bazaar purchases only/)
  await assert.rejects(db.exec(`insert into public.bazaar_product_catalog (product_key, product_name, unit, cost_unit_price, cost_price_date, cost_purchase_item_id) values ('x', 'X', 'kg', 5, '2026-01-01', '${item(9)}')`), /Daily Bazaar purchases only/)
  // Even through the ingredient RPC's own session flag.
  await assert.rejects(db.exec(`begin; select set_config('app.daily_bazaar_catalog_rpc', 'on', true);
    update public.bazaar_product_catalog set cost_unit_price = 1 where product_key = 'bodring'; commit;`), /Daily Bazaar purchases only/)
  await db.exec('rollback')
  assert.equal((await catalog(db, 'bodring')).cost, 45000)

  // Editing the estimate of a bought ingredient changes neither its cost price nor its recipes.
  await db.exec(`begin; select set_config('app.daily_bazaar_catalog_rpc', 'on', true);
    update public.bazaar_product_catalog set normal_unit_price = 12000 where product_key = 'bodring';
    update public.bazaar_product_catalog set normal_unit_price = 4000 where product_key = 'tuz'; commit;`)
  assert.equal((await catalog(db, 'bodring')).cost, 45000)
  assert.equal(await rowPrice(db, 'Bodring'), 45)
  // An ingredient that was never bought still follows its estimate.
  assert.equal(await rowPrice(db, 'Tuz'), 4)

  for (const role of ['anon', 'authenticated']) {
    for (const fn of ['refresh_bazaar_ingredient_cost_price(text)', 'bazaar_ingredient_latest_cost(text, text)']) {
      const { rows } = await db.query(`select has_function_privilege($1, 'public.' || $2, 'execute') as allowed`, [role, fn])
      assert.equal(rows[0].allowed, false, `${role} ${fn}`)
    }
  }
})

test('recipe rows always carry the catalog price, whatever the client sent', async t => {
  const db = await setup()
  t.after(() => db.close())
  await buy(db, P1, '2026-12-20', [[1, 'bodring', 2, 'kg', 90000]])

  await db.exec(`insert into public.menu_item_tech_card_ingredients (menu_item_id, name, quantity, unit, unit_price_uzs) values
    ('other', 'bodring', 1, 'kg', 1), ('other', 'Tuz', 1, 'kg', 1), ('other', 'Bodring', 2, 'piece', 700), ('other', 'Qo''lda', 1, 'g', 12.5)`)
  const { rows } = await db.query(`select name, unit, unit_price_uzs::float8 as price from public.menu_item_tech_card_ingredients where menu_item_id = 'other' order by id`)
  assert.deepEqual(rows.slice(1), [
    { name: 'bodring', unit: 'kg', price: 45000 },
    { name: 'Tuz', unit: 'kg', price: 3000 },
    // A piece row of a per-kg ingredient cannot be converted, and an unlinked name has no catalog price.
    { name: 'Bodring', unit: 'piece', price: 700 },
    { name: 'Qo\'lda', unit: 'g', price: 12.5 },
  ])
  await db.exec(`update public.menu_item_tech_card_ingredients set unit_price_uzs = 2 where name = 'bodring'`)
  assert.equal(await rowPrice(db, 'bodring'), 45000)

  // Two ingredients with one name cannot identify a price: the row keeps what was sent.
  await db.exec(`insert into public.bazaar_product_catalog (product_key, product_name, unit, normal_unit_price) values ('tuz-2', 'tuz', 'kg', 8000)`)
  await db.exec(`update public.menu_item_tech_card_ingredients set unit_price_uzs = 2 where name = 'Tuz' and menu_item_id = 'other'`)
  assert.equal(Number((await db.query(`select unit_price_uzs from public.menu_item_tech_card_ingredients where name = 'Tuz' and menu_item_id = 'other'`)).rows[0].unit_price_uzs), 2)
})

test('a bazaar price never blocks the purchase, while recipe edits keep the cost-within-price check', async t => {
  const db = await setup()
  t.after(() => db.close())
  // 200 g at 300 000 UZS/kg is 60 000, above the 40 000 selling price.
  await buy(db, P1, '2026-12-20', [[1, 'bodring', 1, 'kg', 300000]])
  assert.equal((await catalog(db, 'bodring')).cost, 300000)
  assert.equal((await dishCost(db, 'salad')).cost_price, 60530)

  // The strict check still refuses a recipe edit that leaves the dish over its price.
  await assert.rejects(
    db.exec(`update public.menu_item_tech_card_ingredients set quantity = 250 where name = 'Bodring'`),
    /Tech card cost is higher than the selling price/,
  )
  // A dish that is already over its price does not block edits that do not make it more expensive:
  // a cheaper recipe, another ingredient's estimate, an unchanged manual cost save, a higher selling price.
  await db.exec(`update public.menu_item_tech_card_ingredients set quantity = 5 where name = 'Tuz'`)
  assert.equal((await dishCost(db, 'salad')).cost_price, 60515)
  await db.exec(`begin; select set_config('app.daily_bazaar_catalog_rpc', 'on', true);
    update public.bazaar_product_catalog set normal_unit_price = 2000 where product_key = 'tuz'; commit;`)
  assert.equal((await dishCost(db, 'salad')).cost_price, 60510)
  await db.exec(`select public.sync_menu_item_tech_card_real_costs_for(array['salad'])`)
  await db.exec(`update public.menu_items set price = 50000 where id = 'salad'`)
  // Raising another ingredient's estimate makes the dish more expensive, and lowering the price is still refused.
  await assert.rejects(
    db.exec(`begin; select set_config('app.daily_bazaar_catalog_rpc', 'on', true);
      update public.bazaar_product_catalog set normal_unit_price = 9000 where product_key = 'tuz'; commit;`),
    /Tech card cost is higher than the selling price/,
  )
  await db.exec('rollback')
  await assert.rejects(db.exec(`update public.menu_items set price = 45000 where id = 'salad'`), /Tech card cost is higher than the selling price/)

  // Correcting the purchase brings the dish back.
  await db.exec(`update public.bazaar_purchase_items set line_total = 45000 where id = '${item(1)}'`)
  assert.equal((await dishCost(db, 'salad')).cost_price, 9510)
})

test('a variant dish left over its price by a purchase keeps its other prices editable', async t => {
  const db = await setup()
  t.after(() => db.close())
  const options = (small, large, extra = []) => JSON.stringify([{ id: 'size', options: [{ id: 's', price: small }, { id: 'l', price: large }, ...extra] }])
  const setOptions = (...args) => db.query(`update public.menu_items set option_groups = $1::jsonb where id = 'tea'`, [options(...args)])
  await db.query(`insert into public.menu_items (id, price, option_groups) values ('tea', 30000, $1::jsonb)`, [options(40000, 90000)])
  await db.exec(`begin;
    insert into public.menu_item_costs (menu_item_id, cost_price) values ('tea', 1000);
    insert into public.menu_item_tech_cards (menu_item_id, variant_option_id, portion_count) values ('tea', 's', 1), ('tea', 'l', 1);
    insert into public.menu_item_tech_card_ingredients (menu_item_id, variant_option_id, name, quantity, unit, unit_price_uzs) values
      ('tea', 's', 'Bodring', 200, 'g', 9), ('tea', 'l', 'Bodring', 300, 'g', 9);
  commit;`)
  // 300 000 UZS/kg: S costs 60 000 (over its 40 000), L costs 90 000 (exactly its price).
  await buy(db, P1, '2026-12-20', [[1, 'bodring', 1, 'kg', 300000]])
  assert.deepEqual((await db.query(`select variant_costs from public.menu_item_costs where menu_item_id = 'tea'`)).rows[0].variant_costs, { s: 60000, l: 90000 })

  // Raising S although still below cost, raising only L, and adding an option without a recipe all save.
  await setOptions(55000, 90000)
  await setOptions(55000, 95000)
  await setOptions(55000, 95000, [{ id: 'xl', price: 120000 }])
  await db.exec(`update public.menu_items set price = 35000 where id = 'tea'`)
  // Lowering a card's own price below its cost is refused, whether it was over before or not.
  await assert.rejects(setOptions(50000, 95000), /Tech card cost is higher than the selling price/)
  await assert.rejects(setOptions(55000, 80000), /Tech card cost is higher than the selling price/)
  // Lowering a price that stays above cost is fine.
  await setOptions(55000, 92000)
})

test('backfill fills cost prices from existing history and is safe to run twice', async t => {
  const db = await setup({ applyMigration: false })
  t.after(() => db.close())
  await db.exec(`
    insert into public.bazaar_purchases (id, purchase_date) values ('${P1}', '2026-11-01'), ('${P2}', '2026-12-01');
    insert into public.bazaar_purchase_items (id, purchase_id, product_key, quantity, unit, line_total) values
      ('${item(1)}', '${P1}', 'bodring', 1, 'kg', 15000),
      ('${item(2)}', '${P2}', 'bodring', 2, 'kg', 50000),
      ('${item(3)}', '${P1}', 'sous', 1, 'bottle', 40000);
  `)
  await db.exec(migration)
  await db.exec(migration)
  assert.deepEqual(await catalog(db, 'bodring'), { cost: 25000, day: '2026-12-01', line: item(2) })
  assert.deepEqual(await catalog(db, 'sous'), { cost: null, day: null, line: null })
  assert.deepEqual(await catalog(db, 'tuz'), { cost: null, day: null, line: null })
  assert.equal(await rowPrice(db, 'Bodring'), 25)
  assert.equal(await rowPrice(db, 'Guruch'), 20000)
  assert.deepEqual(await dishCost(db, 'salad'), { cost_price: 5530, cost_source: 'tech_card' })
  // Ingredients keep their names and estimates.
  const { rows } = await db.query(`select product_name, normal_unit_price from public.bazaar_product_catalog where product_key = 'bodring'`)
  assert.deepEqual(rows[0], { product_name: 'Bodring', normal_unit_price: 9000 })
})

test('migration 313 leaves paid history, grants and the recipe save RPC alone', () => {
  assert.doesNotMatch(migration, /(?:update|delete from|insert into) public\.(?:order_items|orders|order_item_tech_card_ingredient_snapshots|expenses|bazaar_purchases|bazaar_purchase_items)\b/)
  assert.doesNotMatch(migration, /drop policy|create policy|disable trigger|grant [^;]*(?:anon|authenticated)|create or replace function public\.save_/)
  assert.doesNotMatch(migration, /normal_unit_price\s*=/)
  for (const name of ['bazaar_purchase_unit_price', 'bazaar_ingredient_latest_cost', 'protect_bazaar_catalog_cost_price', 'refresh_bazaar_ingredient_cost_price', 'trigger_refresh_bazaar_ingredient_cost_price', 'apply_bazaar_price_to_tech_card_ingredient']) {
    assert.match(migration, new RegExp(`revoke all on function public\\.${name}\\([^)]*\\) from public, anon, authenticated`))
  }
})

test('the app prices recipes from the cost price and says which price a row uses', () => {
  const bought = { name: 'Bodring', unit: 'kg', normal_unit_price: 9000, cost_unit_price: '45000.0000', cost_price_date: '2026-12-20' }
  const neverBought = { name: 'Tuz', unit: 'kg', normalUnitPrice: 3000, costUnitPrice: 0, costPriceDate: '' }
  assert.deepEqual(getBazaarIngredientRecipePrice(bought), { source: 'bazaar', price: 45000, date: '2026-12-20' })
  assert.deepEqual(getBazaarIngredientRecipePrice(neverBought), { source: 'estimate', price: 3000, date: '' })
  assert.deepEqual(getBazaarIngredientRecipePrice(), { source: 'estimate', price: 0, date: '' })

  // The same conversion the database applies: 45 000 per kg is 45 per gram.
  assert.deepEqual(getBazaarIngredientTechCardPatch(bought, 'g'), { name: 'Bodring', unit: 'g', unit_price_uzs: '45' })
  assert.equal(getBazaarIngredientTechCardPatch(neverBought).unit_price_uzs, '3000')
  // A package with a piece count divides the cost price too.
  assert.equal(getBazaarIngredientTechCardPatch({ name: 'Tuxum', unit: 'box', normalUnitPrice: 50000, costUnitPrice: 60000, piecesPerUnit: 30 }).unit_price_uzs, '2000')

  assert.deepEqual(getTechCardIngredientPriceSource(bought, 'g'), { source: 'bazaar', date: '2026-12-20' })
  assert.deepEqual(getTechCardIngredientPriceSource(neverBought, 'kg'), { source: 'estimate', date: '' })
  // A piece row of a per-kg ingredient, or an ingredient without any price, is not linked.
  assert.deepEqual(getTechCardIngredientPriceSource(bought, 'piece'), { source: 'unlinked', date: '' })
  assert.deepEqual(getTechCardIngredientPriceSource({ unit: 'kg', normalUnitPrice: 0 }, 'kg'), { source: 'unlinked', date: '' })
  assert.equal(getTechCardIngredientPriceSource(null, 'kg'), null)

  assert.equal(isBazaarCostPriceFarFromEstimate(bought), true)
  assert.equal(isBazaarCostPriceFarFromEstimate({ normal_unit_price: 100000, cost_unit_price: 45000 }), true)
  assert.equal(isBazaarCostPriceFarFromEstimate({ normal_unit_price: 20000, cost_unit_price: 25000 }), false)
  // Without an estimate or a purchase there is nothing to compare.
  assert.equal(isBazaarCostPriceFarFromEstimate({ normal_unit_price: 0, cost_unit_price: 25000 }), false)
  assert.equal(isBazaarCostPriceFarFromEstimate(neverBought), false)
  // A purchase line is compared in the ingredient's own unit before it is saved.
  assert.equal(isBazaarLinePriceFarFromEstimate({ quantity: '1', line_total: '25000', normal_unit_price: 100000 }), true)
  assert.equal(isBazaarLinePriceFarFromEstimate({ quantity: '0,5', line_total: '40000', normal_unit_price: 100000 }), false)
  assert.equal(isBazaarLinePriceFarFromEstimate({ quantity: '', line_total: '40000', normal_unit_price: 100000 }), false)
})
