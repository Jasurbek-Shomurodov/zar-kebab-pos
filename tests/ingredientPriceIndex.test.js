import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { buildIngredientPriceIndex, dropMistypedPrices, ingredientPriceTrend, ingredientPriceTrendWithoutTopMover } from '../src/lib/ingredientPriceIndex.js'

const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const item = (key, prices, category = 'vegetables') => ({ key, name: key, category, prices })
const near = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 1e-9, `${message || ''} ${actual} vs ${expected}`)
const valueOn = (series, date) => series.find(point => point.date === date).value

test('the line is what the same basket costs, weighted by spending', () => {
  // 3 kg of meat in every purchase, 10 kg of onions: 300 000 and 30 000 at the start.
  const series = buildIngredientPriceIndex([
    item('meat', [['2026-09-01', 100000, 300000], ['2026-09-10', 120000, 360000]], 'meat'),
    item('onion', [['2026-09-01', 3000, 30000], ['2026-09-10', 3000, 30000]]),
  ], '2026-09-12')
  assert.equal(series[0].date, '2026-09-01')
  assert.equal(series.at(-1).date, '2026-09-12')
  near(valueOn(series, '2026-09-09'), 100, 'carried forward between purchases')
  near(valueOn(series, '2026-09-12'), 100 * (6 * 120000 + 20 * 3000) / (6 * 100000 + 20 * 3000))
})

test('buying more at the same price changes nothing', () => {
  const series = buildIngredientPriceIndex([item('rice', [['2026-09-01', 20000, 20000], ['2026-09-05', 20000, 900000]])], '2026-09-06')
  assert.ok(series.every(point => point.value === 100))
})

test('a new ingredient joins without a jump and then counts', () => {
  const onion = item('onion', [['2026-09-01', 3000, 30000], ['2026-09-20', 3000, 30000]])
  const meat = item('meat', [['2026-09-10', 150000, 1500000], ['2026-09-15', 165000, 1650000]], 'meat')
  const series = buildIngredientPriceIndex([onion, meat], '2026-09-20')
  near(valueOn(series, '2026-09-10'), 100)
  assert.ok(valueOn(series, '2026-09-15') > 109)
})

test('prices that go up and come back leave the line where it was', () => {
  const series = buildIngredientPriceIndex([
    item('tomato', [['2026-09-01', 10000, 50000], ['2026-09-03', 15000, 90000], ['2026-09-05', 9000, 9000], ['2026-09-07', 10000, 70000]]),
    item('meat', [['2026-09-01', 150000, 300000], ['2026-09-04', 160000, 160000], ['2026-09-08', 150000, 450000]], 'meat'),
  ], '2026-09-10')
  near(series.at(-1).value, 100)
})

test('a mistyped price is left out, also the newest one until a second purchase confirms it', () => {
  const prices = [['2026-09-01', 10000, 10000], ['2026-09-02', 10000, 10000], ['2026-09-03', 70000, 70000], ['2026-09-04', 11000, 11000], ['2026-09-05', 11000, 11000]]
  const series = buildIngredientPriceIndex([item('tomato', prices)], '2026-09-06')
  near(valueOn(series, '2026-09-03'), 100)
  near(series.at(-1).value, 110)
  near(buildIngredientPriceIndex([item('tomato', [...prices, ['2026-09-06', 25000, 25000]])], '2026-09-06').at(-1).value, 110)
  // Confirmed: 24 000 and 25 000 agree with each other, a real rise below the package limit.
  assert.ok(buildIngredientPriceIndex([item('tomato', [...prices, ['2026-09-06', 24000, 24000], ['2026-09-07', 25000, 25000]])], '2026-09-07').at(-1).value > 200)
  // Grams typed as kg several times in a row still never count.
  const points = [40000, 70000000, 50000000, 38000000, 35000, 37500, 50000, 45000].map(price => ({ price }))
  assert.deepEqual(dropMistypedPrices(points).map(point => point.price), [40000, 35000, 37500, 50000, 45000])
})

test('a lasting change of package is not a price change', () => {
  // Oil: 100 000 for a 5 l can, later 20 000 per litre, then 21 000.
  const series = buildIngredientPriceIndex([item('oil', [
    ['2026-09-01', 100000, 100000], ['2026-09-08', 100000, 100000], ['2026-09-15', 20000, 100000], ['2026-09-22', 20000, 100000], ['2026-09-29', 21000, 105000],
  ], 'grocery')], '2026-09-30')
  near(valueOn(series, '2026-09-22'), 100)
  near(series.at(-1).value, 105)
})

test('an ingredient joining or pausing between a rise and its fall leaves no drift', () => {
  const tomato = item('tomato', [['2026-09-01', 10000, 500000], ['2026-09-03', 15000, 500000], ['2026-09-10', 10000, 500000]])
  const meat = item('meat', [['2026-09-05', 150000, 10000000]], 'meat')
  near(buildIngredientPriceIndex([tomato, meat], '2026-09-12').at(-1).value, 100, 'joins')
  const late = item('tomato', [['2026-09-01', 10000, 500000], ['2026-10-25', 15000, 500000], ['2026-11-20', 10000, 500000]])
  const melon = item('melon', [['2026-09-01', 30000, 9000000]], 'fruit')
  near(buildIngredientPriceIndex([late, melon], '2026-11-21').at(-1).value, 100, 'pauses')
})

test('the price change of a mover never contradicts its effect after a long gap', () => {
  const trend = ingredientPriceTrend(buildIngredientPriceIndex([
    item('onion', [['2026-09-01', 3000, 30000]]),
    item('melon', [['2026-09-01', 30000, 90000], ['2026-09-05', 27000, 90000], ['2026-12-10', 50000, 90000], ['2026-12-15', 48000, 90000]], 'fruit'),
  ], '2026-12-20'))
  assert.equal(trend.up.length, 0)
  near(trend.down[0].priceChange, 0.9 * 0.96 - 1)
  near(trend.down[0].effect, trend.change)
})

test('an ingredient not bought for 60 days rejoins without a jump', () => {
  const series = buildIngredientPriceIndex([
    item('melon', [['2026-09-01', 30000, 300000], ['2026-12-15', 50000, 500000], ['2026-12-20', 55000, 550000]], 'fruit'),
    item('onion', [['2026-09-01', 3000, 30000], ['2026-10-20', 3000, 30000], ['2026-12-01', 3000, 30000]]),
  ], '2026-12-20')
  near(valueOn(series, '2026-12-15'), 100)
  assert.ok(valueOn(series, '2026-12-20') > 100)
})

test('household supplies, future dates and unusable rows do not count; no purchases means no line', () => {
  const onion = item('onion', [['2026-09-01', 3000, 30000]])
  const series = buildIngredientPriceIndex([
    onion,
    item('gloves', [['2026-09-01', 50000, 5000000], ['2026-09-03', 60000, 6000000]], 'custom:XARAJAT'),
    item('soap', [['2026-09-01', 50000, 5000000], ['2026-09-03', 60000, 6000000]], 'cleaning'),
    item('late', [['2026-10-01', 50000, 5000000]]),
    item('empty', [['2026-09-01', 0, 0]]),
  ], '2026-09-05')
  assert.ok(series.every(point => point.value === 100))
  assert.deepEqual(buildIngredientPriceIndex([], '2026-09-05'), [])
  assert.deepEqual(buildIngredientPriceIndex(null, '2026-09-05'), [])
  assert.equal(ingredientPriceTrend([]), null)
})

test('at most a year is shown', () => {
  const series = buildIngredientPriceIndex([item('onion', [['2026-09-01', 3000, 30000], ['2027-11-20', 3000, 30000], ['2027-12-01', 3300, 33000]])], '2027-12-01')
  assert.equal(series[0].date, '2026-12-01')
  near(series.at(-1).value, 110)
})

test('a period starts from its own first day and the movers add up to the change', () => {
  const ingredients = [
    item('tomato', [['2026-09-01', 10000, 500000], ['2026-09-10', 15000, 500000], ['2026-09-20', 18000, 500000]]),
    item('meat', [['2026-09-01', 150000, 900000], ['2026-09-12', 140000, 900000], ['2026-09-21', 145000, 900000]], 'meat'),
    item('rice', [['2026-09-01', 20000, 100000], ['2026-09-18', 20000, 100000]], 'grocery'),
  ]
  const series = buildIngredientPriceIndex(ingredients, '2026-09-22')
  const all = ingredientPriceTrend(series)
  assert.equal(all.from, '2026-09-01')
  assert.deepEqual(all.up.map(row => row.key), ['tomato'])
  assert.deepEqual(all.down.map(row => row.key), ['meat'])
  near(all.up[0].effect + all.down[0].effect, all.change)
  near(all.up[0].priceChange, 0.8)
  const week = ingredientPriceTrend(series, { days: 7 })
  assert.equal(week.from, '2026-09-15')
  assert.equal(week.points[0].change, 0)
  assert.deepEqual(week.up.map(row => row.key).sort(), ['meat', 'tomato'])
  near(week.change, series.at(-1).value / valueOn(series, '2026-09-15') - 1)
})

test('one ingredient that turns the direction around is named', () => {
  const ingredients = [
    item('shashlik', [['2026-09-01', 200000, 2000000], ['2026-09-20', 140000, 2000000]], 'meat'),
    item('tomato', [['2026-09-01', 10000, 500000], ['2026-09-20', 13000, 500000]]),
  ]
  const trend = ingredientPriceTrend(buildIngredientPriceIndex(ingredients, '2026-09-21'))
  assert.ok(trend.change < 0)
  const without = ingredientPriceTrendWithoutTopMover(ingredients, '2026-09-21', trend)
  assert.equal(without.name, 'shashlik')
  near(without.change, 0.3)
  const same = [ingredients[0], item('tomato', [['2026-09-01', 10000, 500000], ['2026-09-20', 9000, 500000]])]
  assert.equal(ingredientPriceTrendWithoutTopMover(same, '2026-09-21', ingredientPriceTrend(buildIngredientPriceIndex(same, '2026-09-21'))), null)
})

function functionSource(sql, name) {
  const start = sql.indexOf(`create or replace function public.${name}(`)
  assert.notEqual(start, -1, name)
  return sql.slice(start, sql.indexOf('\n$$;', start) + 4)
}

test('316 returns usable prices in the ingredient unit, for Ingredients access only', async () => {
  const db = new PGlite()
  await db.exec(`
    create role anon; create role authenticated;
    create table public.bazaar_product_catalog (product_key text primary key, product_name text, category text, unit text, is_active boolean default true, is_catalog_managed boolean default true);
    create table public.bazaar_purchases (id int primary key, purchase_date date, created_at timestamptz default now());
    create table public.bazaar_purchase_items (id serial primary key, purchase_id int, product_key text, quantity numeric(12,3), unit text, line_total integer, sort_order int default 0);
    create table public.bazaar_cost_line_corrections (product_key text, purchase_date date, quantity numeric, unit text, line_total numeric, use_quantity numeric);
    create function public.current_staff_can_access(feature text) returns boolean language sql as $$ select case when feature = 'ingredients' then current_setting('app.allowed', true) = 'yes' end $$;
  `)
  await db.exec(functionSource(read('migrations/313_bazaar_ingredient_cost_price.sql'), 'bazaar_purchase_unit_price'))
  await db.exec('revoke all on function public.bazaar_purchase_unit_price(text, text, numeric, numeric) from public;')
  await db.exec(read('migrations/316_ingredient_price_history.sql'))
  await db.exec(`
    insert into public.bazaar_product_catalog values
      ('sir', 'Sir', 'dairy', 'kg', true, true), ('tuxum', 'Tuxum', 'poultry', 'pcs', true, true),
      ('sliva', 'Sliva', 'fruit', 'kg', false, true), ('old', 'Old name', 'fruit', 'kg', true, false);
    insert into public.bazaar_purchases select n, (timezone('Asia/Tashkent', now())::date - days) from (values (1, 10), (2, 5), (3, 500), (4, -2)) v(n, days);
    insert into public.bazaar_purchase_items (purchase_id, product_key, quantity, unit, line_total) values
      (2, 'sir', 1, 'kg', 90000), (1, 'sir', 500, 'g', 40000), (1, 'sir', 1, 'pack', 40000), (3, 'sir', 1, 'kg', 1), (4, 'sir', 1, 'kg', 2),
      (1, 'tuxum', 3, 'pcs', 135000), (1, 'sliva', 2, 'kg', 157000), (2, 'sliva', 2, 'kg', 20000), (1, 'old', 1, 'kg', 5000);
    insert into public.bazaar_cost_line_corrections
      select 'tuxum', purchase_date, 3, 'pcs', 135000, 90 from public.bazaar_purchases where id = 1
      union all select 'sliva', purchase_date, 2, 'kg', 157000, null from public.bazaar_purchases where id = 1;
  `)
  await db.exec('set role authenticated')
  await assert.rejects(db.query('select public.get_ingredient_price_history()'), /Ingredients access required/)
  await db.exec("set app.allowed = 'yes'")
  const { rows: [{ history }] } = await db.query('select public.get_ingredient_price_history() as history')
  assert.deepEqual(history.map(row => [row.key, row.category, row.prices.map(price => price.slice(1))]), [
    ['sir', 'dairy', [[80000, 40000], [90000, 90000]]],
    ['sliva', 'fruit', [[10000, 20000]]],
    ['tuxum', 'poultry', [[1500, 135000]]],
  ])
  assert.match(history[0].prices[0][0], /^\d{4}-\d{2}-\d{2}$/)
  await db.exec('reset role; set role anon')
  await assert.rejects(db.query('select public.get_ingredient_price_history()'), /permission denied/)
})

test('the graph reads on its own, only through the guarded RPC, and never on a language change', () => {
  const sql = read('migrations/316_ingredient_price_history.sql')
  assert.match(sql, /revoke all on function public\.get_ingredient_price_history\(\) from public, anon/)
  assert.doesNotMatch(sql, /\b(update|insert into|delete from)\s+public\./i)
  const ui = read('src/components/IngredientPriceTrend.jsx')
  assert.match(ui, /rpc\('get_ingredient_price_history'\)/)
  assert.doesNotMatch(ui, /\.from\(/)
  assert.match(ui, /finally \{\s+clearTimeout\(timeout\)\s+\}\s+\}, \[\]\)/)
  assert.match(read('src/pages/BazaarIngredients.jsx'), /<IngredientPriceTrend lang=\{lang\} \/>/)
})
