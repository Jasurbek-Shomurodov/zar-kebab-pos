import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { calculateDailyBreakEven } from '../src/lib/dailyBreakEven.js'

// Migration 315: ingredient prices are saved per Tashkent day, follow late
// Daily Bazaar entries for 4 days and are then locked; the saved dish costs of
// sales since 1 November 2026 follow them, audited and exactly reversible.

const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const source = read('migrations/315_daily_ingredient_prices_and_dish_cost_recalculation.sql')
const undo = read('scripts/one-off/undo-315-dish-cost-recalculation.sql')
// The only change to the migration under test: a clock the test can set.
const withClock = sql => sql.replaceAll("timezone('Asia/Tashkent', now())", "timezone('Asia/Tashkent', public.test_now())")
const migration = withClock(source)

function functionSource(path, name) {
  const sql = read(path)
  const start = sql.indexOf(`create or replace function public.${name}(`)
  assert.notEqual(start, -1, name)
  return sql.slice(start, sql.indexOf('\n$$;', start) + 4)
}

const uuid = (kind, n) => `00000000-0000-4000-8000-${kind}${String(n).padStart(11, '0')}`
const row = (name, quantity, price, extra = {}) => ({
  snapshot_status: 'captured', name, product_key: name.toLowerCase(), unit: 'kg',
  quantity_per_portion: quantity, unit_price_uzs: price, source_menu_item_id: 'dish', variant_option_id: '', ...extra,
})

async function setClock(db, value) {
  await db.exec(`update public.test_clock set value = '${value}'`)
}
async function buy(db, n, day, key, quantity, unit, total, enteredAt = `${day} 10:00+05`) {
  await db.exec('begin')
  await db.query('insert into public.bazaar_purchases values ($1, $2, $3)', [uuid('b', n), day, enteredAt])
  await db.query('insert into public.bazaar_purchase_items values ($1, $2, $3, $4, $5, $6, 0)', [uuid('c', n), uuid('b', n), key, quantity, unit, total])
  await db.exec('commit')
}
async function sell(db, n, paidAt, cost, ingredients, { menu = 'dish', options = {}, components = [], quantity = 1, status = 'new', orderStatus = 'paid' } = {}) {
  await db.query('insert into public.orders values ($1, null, $2, $2, $3, $4)', [`o${n}`, paidAt, orderStatus, orderStatus])
  await db.query('insert into public.order_items values ($1, $2, $3, $4, 50000, $5, $6, $7, $8)',
    [uuid('d', n), `o${n}`, menu, quantity, cost, JSON.stringify(options), status, JSON.stringify(components)])
  if (ingredients) await db.query('insert into public.order_item_tech_card_ingredient_snapshots values ($1, $2)', [uuid('d', n), JSON.stringify(ingredients)])
}

// A large sale without a recipe, so that small examples stay far below the 15 percent stop.
const ballast = db => sell(db, 900, '2026-11-01 12:00+05', 1000000, null)

async function setup() {
  const db = new PGlite()
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create function auth.uid() returns uuid language sql as 'select null::uuid';
    create table public.test_clock (value timestamptz);
    insert into public.test_clock values ('2026-12-25 02:00+05');
    create function public.test_now() returns timestamptz language sql security definer as 'select value from public.test_clock';
    create function public.is_admin() returns boolean language sql as $$ select coalesce(current_setting('test.admin', true), '') = 'on' $$;
    create table public.orders (id text primary key, table_id text, paid_at timestamptz, created_at timestamptz, status text, payment_status text);
    create table public.order_items (id uuid primary key, order_id text, menu_item_id text, quantity numeric, price integer, cost_price integer,
      selected_options jsonb, status text, tech_card_component_snapshot jsonb);
    create table public.order_item_tech_card_ingredient_snapshots (order_item_id uuid primary key, ingredients jsonb not null);
    create table public.bazaar_product_catalog (product_key text primary key, product_name text not null, unit text not null, pieces_per_unit integer, normal_unit_price integer default 0,
      cost_unit_price numeric(14,4), cost_price_date date, cost_purchase_item_id uuid);
    create table public.menu_item_tech_card_ingredients (menu_item_id text, name text, unit text, unit_price_uzs numeric(14,4), updated_at timestamptz);
    create table public.bazaar_purchases (id uuid primary key, purchase_date date not null, created_at timestamptz not null);
    create table public.bazaar_purchase_items (id uuid primary key, purchase_id uuid references public.bazaar_purchases(id) on delete cascade,
      product_key text not null, quantity numeric not null, unit text not null, line_total integer not null, sort_order integer not null);
    create table public.menu_item_costs (menu_item_id text primary key, cost_price integer, variant_costs jsonb);
    create table public.menu_item_tech_cards (menu_item_id text, variant_option_id text);
    create table public.accounting_month_closes (month_start date);
    create table public.business_settings (id text primary key, average_daily_break_even_income_uzs bigint, updated_at timestamptz);
    create table public.business_break_even_target_history (effective_from date primary key, amount_uzs bigint not null, changed_by uuid, changed_at timestamptz not null default now());
    create table public.daily_break_even_snapshots (business_date date primary key, cafe_income_uzs bigint, cost_of_goods_uzs bigint,
      tax_rate_pct numeric(5,2), net_profit_uzs bigint, fixed_costs_uzs bigint, break_even_income_uzs bigint);
    insert into public.bazaar_product_catalog (product_key, product_name, unit, normal_unit_price) values
      ('pomidor', 'pomidor', 'kg', 15000), ('go''sht', 'Go''sht', 'kg', 140000), ('tuxum', 'Tuxum', 'pcs', 1000),
      ('go''sht shashlik farsh', 'go''sht shashlik farsh', 'kg', 130000), ('bon file go''sht', 'bon file go''sht', 'kg', 103000),
      ('sliva', 'sliva', 'kg', 10000), ('bedona tuxum', 'bedona tuxum', 'box', 50000);
    insert into public.menu_item_tech_card_ingredients values ('dish', 'go''sht shashlik farsh', 'kg', 130000, null);
    insert into public.business_settings values ('default', 700, now());
  `)
  for (const name of ['bazaar_purchase_unit_price', 'bazaar_ingredient_latest_cost', 'refresh_bazaar_ingredient_cost_price', 'trigger_refresh_bazaar_ingredient_cost_price', 'sync_tech_card_ingredients_from_bazaar_catalog']) {
    await db.exec(functionSource('migrations/313_bazaar_ingredient_cost_price.sql', name))
  }
  await db.exec(functionSource('migrations/228_tech_card_ingredient_unit_conversion.sql', 'tech_card_unit_price_from_bazaar'))
  await db.exec(functionSource('migrations/239_bazaar_ingredient_pieces_per_unit.sql', 'tech_card_unit_price_from_bazaar'))
  await db.exec(functionSource('migrations/263_daily_break_even_snapshots.sql', 'record_break_even_target_change'))
  await db.exec(functionSource('migrations/263_daily_break_even_snapshots.sql', 'apply_daily_break_even'))
  await db.exec(`create trigger settings_history after update of average_daily_break_even_income_uzs on public.business_settings
    for each row execute function public.record_break_even_target_change();
    create constraint trigger purchase_items_cost after insert or update or delete on public.bazaar_purchase_items
      deferrable initially deferred for each row execute function public.trigger_refresh_bazaar_ingredient_cost_price();
    create trigger catalog_sync after update on public.bazaar_product_catalog
      for each row execute function public.sync_tech_card_ingredients_from_bazaar_catalog();`)
  await buy(db, 1, '2026-10-20', 'pomidor', 2, 'kg', 40000) // 20 000
  await buy(db, 2, '2026-11-02', 'pomidor', 1000, 'g', 25000) // 25 000
  await buy(db, 3, '2026-11-03', 'pomidor', 1, 'kg', 26000)
  await buy(db, 4, '2026-08-20', 'tuxum', 3, 'pcs', 135000) // the known typo: 90 eggs, 1 500 each
  await buy(db, 5, '2026-10-01', "go'sht", 1, 'kg', 150000)
  await buy(db, 6, '2026-11-21', 'sliva', 2, 'kg', 157000) // cream typed under plums
  return db
}

// The live paid-order guard, as 315 extends it.
async function guardOn(db) {
  await db.exec(functionSource('migrations/315_daily_ingredient_prices_and_dish_cost_recalculation.sql', 'guard_paid_order_items'))
  await db.exec('create trigger guard_paid_order_items before update or delete on public.order_items for each row execute function public.guard_paid_order_items();')
}
const costs = async db => Object.fromEntries((await db.query('select order_id, cost_price from public.order_items order by order_id')).rows.map(r => [r.order_id, r.cost_price]))
const state = async db => JSON.stringify(await Promise.all([
  'select * from public.orders order by id', 'select * from public.order_items order by id',
  'select * from public.order_item_tech_card_ingredient_snapshots order by 1', 'select * from public.bazaar_purchase_items order by id',
  'select * from public.daily_break_even_snapshots order by 1', 'select * from public.business_break_even_target_history order by 1',
  'select product_key, cost_unit_price, cost_price_date from public.bazaar_product_catalog order by 1', 'select name, unit_price_uzs from public.menu_item_tech_card_ingredients',
  'select id, average_daily_break_even_income_uzs from public.business_settings',
].map(async sql => (await db.query(sql)).rows)))
const priceOn = async (db, day, key = 'pomidor') => Number((await db.query(
  'select unit_price from public.daily_ingredient_cost_prices where business_date = $1 and product_key = $2', [day, key])).rows[0]?.unit_price)

async function seedSales(db) {
  const tomato = [row('pomidor', 0.1, 10000)]
  await sell(db, 101, '2026-10-31 23:59+05', 1000, tomato)
  await sell(db, 1, '2026-11-01 00:01+05', 1000, tomato) // no purchase that day: 20 Oct
  await sell(db, 2, '2026-11-02 12:00+05', 1000, tomato, { quantity: 2 })
  await sell(db, 3, '2026-11-03 23:59+05', 1000, tomato)
  await sell(db, 4, '2026-11-04 12:00+05', 3500, [row('Tuxum', 2, 1000, { unit: 'piece' }), row('unknown spice', 0.1, 15000)])
  await sell(db, 5, '2026-11-05 12:00+05', 9000, null)
  await sell(db, 6, '2026-11-05 12:00+05', 8000, [{ snapshot_status: 'missing_recipe', menu_item_id: 'cola' }], { menu: 'cola' })
  await sell(db, 7, '2026-11-05 12:00+05', 40000, tomato, { menu: 'plov', options: { variants: 'big' } })
  // A set: tomato plus a drink without a recipe (5 000), plus an included plov whose variant has a typed cost.
  await sell(db, 8, '2026-11-05 12:00+05', 46000, [...tomato, row('pomidor', 1, 10000, { source_menu_item_id: 'plov' }), { snapshot_status: 'missing_recipe', menu_item_id: 'cola' }],
    { menu: 'set', components: [{ menu_item_id: 'plov', selected_options: { variants: 'big' }, quantity: 1 }] })
  await sell(db, 9, '2026-11-06 12:00+05', 13000, [row("go'sht shashlik farsh", 0.1, 130000)])
  await sell(db, 102, '2026-11-06 12:00+05', 1000, tomato, { orderStatus: 'cancelled' })
  await sell(db, 103, '2026-12-25 00:30+05', 1000, tomato)
  await db.exec(`
    insert into public.menu_item_costs values ('plov', 20000, '{"big": 40000}'), ('dish', 1000, '{}');
    insert into public.menu_item_tech_cards values ('dish', ''), ('plov', ''), ('set', '');
    insert into public.daily_break_even_snapshots values
      ('2026-10-31', 50000, 1000, 4, 9000, 40000, 42553), ('2026-11-02', 100000, 2000, 4, 54000, 40000, 42553),
      ('2026-11-03', 50000, 90000, 4, -82000, 40000, null), ('2026-11-04', 50000, null, 4, null, 40000, null);
    insert into public.business_break_even_target_history values ('2026-10-31', 42553, null, '2026-11-01'), ('2026-11-02', 42553, null, '2026-11-03');
    update public.business_settings set average_daily_break_even_income_uzs = 42553;
    delete from public.business_break_even_target_history where effective_from > '2026-11-30' or changed_by is not null;
  `)
  await guardOn(db)
}

test('recalculates only November and December sales at the price of their day, once, and undoes it exactly', async () => {
  const db = await setup()
  await seedSales(db)
  const before = await state(db)
  await db.exec(migration)

  assert.deepEqual(await costs(db), {
    o101: 1000, // before 1 November
    o1: 2000, // 20 October price carried forward
    o2: 2500, // that day's own price, bought in grams
    o3: 2600, // the next day's price does not reach back to o2
    o4: 4500, // 2 eggs at 1 500, the unknown ingredient keeps its saved price
    o5: 9000, o6: 8000, // no recipe with the sale
    o7: 40000, // hand-typed variant cost
    o8: 47600, // only the set's own tomato moves
    o9: 15000, // never bought under its own name: priced as Go'sht
    o102: 1000,
    o103: 1000, // today is not finished
  })
  const { rows: [batch] } = await db.query('select * from public.order_item_cost_batches')
  assert.equal(batch.item_count, 6)
  assert.equal(batch.cost_total_after - batch.cost_total_before, 1000 + 2 * 1500 + 1600 + 1000 + 1600 + 2000)
  assert.equal(batch.inputs.line_corrections.length, 3)
  assert.deepEqual(batch.inputs.price_sources.map(source => source.source_product_key), ["go'sht", "go'sht"])
  // Current prices and recipes follow the same rule.
  assert.equal(Number((await db.query('select unit_price_uzs as p from public.menu_item_tech_card_ingredients')).rows[0].p), 150000)
  assert.equal((await db.query("select cost_unit_price as p from public.bazaar_product_catalog where product_key = 'sliva'")).rows[0].p, null)

  // Break-even days follow, with the app's own formula; the day without a cost stays so.
  const { rows: days } = await db.query('select business_date::text as day, * from public.daily_break_even_snapshots order by 1')
  assert.deepEqual(days.map(d => [d.day, d.cost_of_goods_uzs, d.net_profit_uzs]), [
    ['2026-10-31', 1000, 9000], ['2026-11-02', 5000, 51000], ['2026-11-03', 2600, 5400], ['2026-11-04', null, null]])
  for (const [index, income, cost] of [[1, 100000, 5000], [2, 50000, 2600]]) {
    assert.equal(days[index].break_even_income_uzs, calculateDailyBreakEven({ cafeIncome: income, costOfGoods: cost, salary: 40000 }).breakEven)
  }
  const { rows: [settings] } = await db.query('select average_daily_break_even_income_uzs as target from public.business_settings')
  assert.equal(settings.target, days[2].break_even_income_uzs)

  await assert.rejects(db.query("update public.order_items set cost_price = 1 where order_id = 'o1'"), /locked/)
  const after = await state(db)
  await db.exec(migration)
  assert.equal(await state(db), after)

  await db.exec(undo)
  assert.equal(await state(db), before)
  await assert.rejects(db.query("update public.order_items set cost_price = 1 where order_id = 'o1'"), /locked/)
  await db.exec(undo)
  await db.exec(migration)
  assert.equal(await state(db), before)
})

test('the undo refuses when a cost changed after the recalculation', async () => {
  const db = await setup()
  await seedSales(db)
  await db.exec(migration)
  await db.exec("alter table public.order_items disable trigger guard_paid_order_items; update public.order_items set cost_price = 7 where order_id = 'o1'; alter table public.order_items enable trigger guard_paid_order_items;")
  const before = await state(db)
  await assert.rejects(db.exec(undo), /nothing was undone/)
  await db.exec('rollback')
  assert.equal(await state(db), before)
})

test('the undo refuses once a recalculated month is closed', async () => {
  const db = await setup()
  await seedSales(db)
  await db.exec(migration)
  await db.exec("insert into public.accounting_month_closes values ('2026-11-01')")
  const before = await state(db)
  await assert.rejects(db.exec(undo), /reopen it first/)
  await db.exec('rollback')
  assert.equal(await state(db), before)
})

test('refuses a closed month and an implausible move, and changes nothing', async () => {
  for (const [prepare, sql, error] of [
    [db => db.exec("insert into public.accounting_month_closes values ('2026-11-01')"), migration, /closed/],
    [() => {}, migration.replace('135000, 90,', '135000, 0.01,'), /more than 15 percent/],
  ]) {
    const db = await setup()
    await seedSales(db)
    await prepare(db)
    const before = await state(db)
    await assert.rejects(db.exec(sql), error)
    await db.exec('rollback')
    assert.equal(await state(db), before)
    await assert.rejects(db.query("update public.order_items set cost_price = 1 where order_id = 'o1'"), /locked/)
  }
})

const refresh = async db => (await db.query('select public.refresh_open_dish_cost_days() as changed')).rows[0].changed
const lockedDays = async db => (await db.query("select max(business_date)::text as day from public.daily_ingredient_price_days where locked_at is not null")).rows[0].day

test('a late purchase counts for its own day until the lock, never for an earlier day, and not after it', async () => {
  const db = await setup()
  await guardOn(db)
  const tomato = [row('pomidor', 0.1, 26000)]
  await sell(db, 1, '2026-11-05 12:00+05', 1000, [row('pomidor', 0.1, 10000)])
  await ballast(db)
  await db.exec(migration)
  assert.equal(await lockedDays(db), '2026-12-20')
  await sell(db, 24, '2026-12-24 12:00+05', 2600, tomato)
  await sell(db, 25, '2026-12-25 12:00+05', 2600, tomato, { quantity: 3 })
  await sell(db, 26, '2026-12-26 12:00+05', 2600, tomato)

  await setClock(db, '2026-12-25 23:59+05')
  assert.equal(await refresh(db), 0) // 25 December is still open
  assert.ok(Number.isNaN(await priceOn(db, '2026-12-25')))
  await setClock(db, '2026-12-26 04:30+05')
  assert.equal(await refresh(db), 0)
  assert.equal(await priceOn(db, '2026-12-25'), 26000) // carried forward

  // Entered on the 27th: one dated the 25th, one the 26th.
  await buy(db, 11, '2026-12-25', 'pomidor', 1, 'kg', 30000, '2026-12-27 21:00+05')
  await buy(db, 12, '2026-12-26', 'pomidor', 1, 'kg', 32000, '2026-12-27 21:05+05')
  await setClock(db, '2026-12-28 04:30+05')
  assert.equal(await refresh(db), 2)
  assert.deepEqual(await costs(db), { o1: 2600, o24: 2600, o25: 3000, o26: 3200, o900: 1000000 })
  assert.equal(await refresh(db), 0)

  // A correction before the lock reprices again from the cost saved at the sale.
  await db.query('update public.bazaar_purchase_items set line_total = 31000 where id = $1', [uuid('c', 11)])
  await setClock(db, '2026-12-29 04:30+05')
  assert.equal(await refresh(db), 1)
  assert.equal((await costs(db)).o25, 3100)

  // 25 December ends on the 26th at 00:00 and locks 4 days later.
  await setClock(db, '2026-12-30 04:30+05')
  assert.equal(await refresh(db), 0)
  assert.equal(await lockedDays(db), '2026-12-25')
  await db.query('delete from public.bazaar_purchases where id = $1', [uuid('b', 11)])
  await buy(db, 13, '2026-12-25', 'pomidor', 1, 'kg', 90000, '2026-12-30 09:00+05')
  await setClock(db, '2026-12-31 04:30+05')
  assert.equal(await refresh(db), 0)
  assert.equal(await priceOn(db, '2026-12-25'), 31000)
  assert.equal((await costs(db)).o25, 3100)
  assert.equal((await costs(db)).o26, 3200)

  for (const sql of ["update public.daily_ingredient_cost_prices set unit_price = 1 where business_date = '2026-12-25'",
    "delete from public.daily_ingredient_cost_prices where business_date = '2026-12-25'",
    "update public.daily_ingredient_price_days set locked_at = null where business_date = '2026-12-25'"]) {
    await assert.rejects(db.exec(sql), /lock/)
  }
  // Also after several refreshes the undo returns to the cost saved at the sale, and stops the job.
  await db.exec(undo)
  assert.deepEqual(await costs(db), { o1: 1000, o24: 2600, o25: 2600, o26: 2600, o900: 1000000 })
  await buy(db, 14, '2026-12-30', 'pomidor', 1, 'kg', 50000)
  await sell(db, 30, '2026-12-30 12:00+05', 2600, tomato)
  assert.equal(await refresh(db), 0)
})

test('missed nights are filled with what was entered before each day locked', async () => {
  const db = await setup()
  await guardOn(db)
  await sell(db, 1, '2026-11-05 12:00+05', 1000, [row('pomidor', 0.1, 10000)])
  await ballast(db)
  await db.exec(migration)
  await buy(db, 20, '2026-12-25', 'pomidor', 1, 'kg', 30000, '2026-12-28 09:00+05')
  await buy(db, 21, '2026-12-25', 'pomidor', 1, 'kg', 90000, '2026-12-30 09:00+05') // after the 25th's lock time
  await sell(db, 25, '2026-12-25 12:00+05', 2600, [row('pomidor', 0.1, 26000)])
  await setClock(db, '2027-01-02 04:30+05')
  assert.equal(await refresh(db), 1)
  assert.equal((await costs(db)).o25, 3000)
  assert.equal(await priceOn(db, '2026-12-25'), 30000)
  assert.equal(await priceOn(db, '2026-12-26'), 90000) // known before the 26th locked
  assert.equal(await lockedDays(db), '2026-12-28')
})

test('the undo also corrects a break-even day saved after its sales were repriced', async () => {
  const db = await setup()
  await guardOn(db)
  const tomato = [row('pomidor', 0.1, 10000)]
  await sell(db, 24, '2026-12-24 12:00+05', 1000, tomato, { quantity: 2 })
  await sell(db, 25, '2026-12-24 13:00+05', 1000, tomato)
  await ballast(db)
  await db.exec(migration) // 2 600 each: the day costs 7 800
  const saveDay = (income, cost) => db.exec(`insert into public.daily_break_even_snapshots values ('2026-12-24', ${income}, ${cost}, 4, ${income * 0.96 - cost - 40000}, 40000,
    ${calculateDailyBreakEven({ cafeIncome: income, costOfGoods: cost, salary: 40000 }).breakEven}); select public.apply_daily_break_even('2026-12-24')`)
  await saveDay(100000, 7800)
  await buy(db, 60, '2026-12-24', 'pomidor', 1, 'kg', 40000, '2026-12-25 20:00+05')
  await setClock(db, '2026-12-26 04:30+05')
  for (const late of [false, true]) {
    if (late) assert.equal(await refresh(db), 2)
    await db.exec(undo.replace(/commit;\s*$/, ''))
    const { rows: [day] } = await db.query("select * from public.daily_break_even_snapshots where business_date = '2026-12-24'")
    const expected = calculateDailyBreakEven({ cafeIncome: 100000, costOfGoods: 3000, salary: 40000 }).breakEven
    assert.deepEqual([day.cost_of_goods_uzs, day.net_profit_uzs, day.break_even_income_uzs], [3000, 53000, expected])
    assert.equal((await db.query("select amount_uzs as a from public.business_break_even_target_history where effective_from = '2026-12-24'")).rows[0].a, expected)
    assert.equal((await db.query('select average_daily_break_even_income_uzs as a from public.business_settings')).rows[0].a, expected)
    assert.deepEqual(await costs(db), { o24: 1000, o25: 1000, o900: 1000000 })
    await db.exec('rollback')
  }
})

test('two ingredients with one name are told apart by the key saved with the sale', async () => {
  const db = await setup()
  await guardOn(db)
  await db.exec("insert into public.bazaar_product_catalog (product_key, product_name, unit) values ('sabzi', 'sabzi', 'kg'), ('qizil sabzi', 'Sabzi ', 'kg')")
  await buy(db, 70, '2026-10-01', 'sabzi', 1, 'kg', 9000)
  await buy(db, 71, '2026-11-01', 'qizil sabzi', 1, 'kg', 7000)
  await sell(db, 1, '2026-11-05 12:00+05', 500, [row('Sabzi', 0.1, 5000, { product_key: 'qizil sabzi' })])
  await sell(db, 2, '2026-11-05 12:00+05', 500, [row('Sabzi', 0.1, 5000, { product_key: 'something else' })])
  await ballast(db)
  await db.exec(migration)
  assert.deepEqual(await costs(db), { o1: 700, o2: 500, o900: 1000000 })
})

test('a closed month is never refreshed', async () => {
  const db = await setup()
  await guardOn(db)
  await sell(db, 1, '2026-11-05 12:00+05', 1000, [row('pomidor', 0.1, 10000)])
  await ballast(db)
  await db.exec(migration)
  await sell(db, 31, '2026-12-31 12:00+05', 2600, [row('pomidor', 0.1, 26000)])
  await sell(db, 32, '2027-01-01 12:00+05', 2600, [row('pomidor', 0.1, 26000)])
  await setClock(db, '2027-01-01 04:30+05')
  assert.equal(await refresh(db), 0)
  await db.exec("insert into public.accounting_month_closes values ('2026-12-01')")
  await buy(db, 40, '2026-12-31', 'pomidor', 1, 'kg', 40000, '2027-01-01 20:00+05')
  await setClock(db, '2027-01-02 04:30+05')
  assert.equal(await refresh(db), 1)
  assert.equal((await costs(db)).o31, 2600)
  assert.equal((await costs(db)).o32, 4000)
  assert.equal(await priceOn(db, '2026-12-31'), 26000)
})

test("the two meats follow Go'sht until they are bought under their own name", async () => {
  const db = await setup()
  await guardOn(db)
  const farsh = "go'sht shashlik farsh"
  await sell(db, 1, '2026-11-05 12:00+05', 13000, [row(farsh, 0.1, 130000)])
  await ballast(db)
  await db.exec(migration)
  const current = async key => Number((await db.query('select cost_unit_price as p from public.bazaar_product_catalog where product_key = $1', [key])).rows[0].p)
  await setClock(db, '2026-12-25 20:00+05')
  await buy(db, 50, '2026-12-25', "go'sht", 1, 'kg', 160000)
  assert.equal(await current(farsh), 160000) // a Go'sht purchase moves both at once
  assert.equal(await current("bon file go'sht"), 160000)
  await setClock(db, '2026-12-26 20:00+05')
  await buy(db, 51, '2026-12-26', farsh, 1, 'kg', 120000)
  assert.equal(await current(farsh), 120000)
  assert.equal(await current("bon file go'sht"), 160000)
  await setClock(db, '2026-12-27 04:30+05')
  await refresh(db)
  assert.deepEqual([await priceOn(db, '2026-12-24', farsh), await priceOn(db, '2026-12-25', farsh), await priceOn(db, '2026-12-26', farsh)], [150000, 160000, 120000])
})

test('the paid-order guard lets only a cost change of the recalculation through', async () => {
  const db = await setup()
  await seedSales(db)
  await db.exec("begin; select set_config('app.order_item_cost_recalculation', 'on', true)")
  await assert.rejects(db.exec("update public.order_items set price = 1, cost_price = 1 where order_id = 'o1'"), /locked/)
  await db.exec("rollback; begin; select set_config('app.order_item_cost_recalculation', 'on', true)")
  await assert.rejects(db.exec("delete from public.order_items where order_id = 'o1'"), /locked/)
  await db.exec('rollback')
  await db.exec(migration)
  await assert.rejects(db.exec("update public.order_items set cost_price = 1 where order_id = 'o1'"), /locked/)
})

test('only owners and admins read the prices and the audit; no client can write or run them', async () => {
  const db = await setup()
  await seedSales(db)
  await db.exec(migration)
  const tables = ['bazaar_ingredient_price_sources', 'bazaar_cost_line_corrections', 'daily_ingredient_price_days', 'daily_ingredient_cost_prices', 'order_item_cost_batches', 'order_item_cost_batch_items', 'order_item_cost_batch_days']
  await db.exec('grant usage on schema public to anon, authenticated; set role authenticated')
  for (const table of tables) {
    assert.equal((await db.query(`select count(*)::int as n from public.${table}`)).rows[0].n, 0, table)
    await assert.rejects(db.exec(`delete from public.${table}`), /permission denied/)
  }
  for (const call of ['refresh_open_dish_cost_days()', "recalculate_order_item_costs(gen_random_uuid(), '2026-11-01', '2026-11-02', 'x')", "bazaar_ingredient_cost_on('pomidor', 'kg', '2026-11-01', 'infinity')"]) {
    await assert.rejects(db.query(`select public.${call}`), /permission denied/)
  }
  await db.exec("select set_config('test.admin', 'on', false)")
  for (const table of tables) assert.ok((await db.query(`select count(*)::int as n from public.${table}`)).rows[0].n > 0, table)
  await db.exec('reset role; grant usage on schema public to service_role; set role service_role')
  await assert.rejects(db.query('select public.refresh_open_dish_cost_days()'), /permission denied/)
  await assert.rejects(db.exec('delete from public.order_item_cost_batch_items'), /permission denied/)
  await db.exec('set role anon')
  for (const table of tables) await assert.rejects(db.query(`select * from public.${table}`), /permission denied/)
})

test('the change stays inside its scope', () => {
  for (const sql of [source, undo]) {
    assert.doesNotMatch(sql, /update public\.(?:orders|order_payments|payments|menu_items|menu_item_costs|menu_item_tech|bazaar_|employee_|accounting_|order_item_tech)/)
    assert.doesNotMatch(sql, /disable trigger/)
  }
  assert.deepEqual(source.match(/delete from [\w.]+/g), ['delete from public.daily_ingredient_cost_prices'])
  // Never part of anything the app or Telegram loads.
  for (const path of ['src/lib/db.js', 'api/telegram/daily-salary.js', 'api/telegram/order-status.js']) {
    assert.doesNotMatch(read(path), /daily_ingredient_cost_prices|order_item_cost_batch/)
  }
})
