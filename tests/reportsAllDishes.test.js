import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { buildDishAnalysisFromRpc } from '../src/lib/reportsRpc.js'

const migration = readFileSync(new URL('../migrations/293_reports_all_dishes_totals.sql', import.meta.url), 'utf8')

const dishRows = [
  { dish_key: 'menu:m1', name: 'Kebab', menu_item_id: 'm1', direct_quantity: 3, direct_revenue: 90000, direct_orders: 2, sale_lines: 2, first_sold_at: '2026-11-01T07:00:00Z', last_sold_at: '2026-11-02T09:00:00Z' },
  { dish_key: 'menu:m2', name: 'Salad', menu_item_id: 'm2', direct_quantity: 1, direct_revenue: 20000, direct_orders: 1, sale_lines: 1, first_sold_at: '2026-11-01T08:00:00Z', last_sold_at: '2026-11-01T08:00:00Z' },
]

test('All dishes shows the period totals, hours and sale log the reader sends', () => {
  const rpc = {
    dishes: dishRows,
    selected: {
      key: 'all', quantity: 4, direct_quantity: 4, included_quantity: 0, revenue: 110000, orders: 2, sale_lines: 3,
      first_sold_at: '2026-11-01T07:00:00Z', last_sold_at: '2026-11-02T09:00:00Z',
      daily: [], hourly: [{ hour: 12, quantity: 4, revenue: 110000, orders: 2, sale_lines: 3 }], sources: [],
      sales: [{ dish_key: 'menu:m2', dish_name: 'Salad', order_id: 'o1', order_date: '2026-11-01T08:00:00Z', date: '2026-11-01', hour: 13, quantity: 1, revenue: 20000 }],
    },
  }
  const analysis = buildDishAnalysisFromRpc(rpc, [], 'all')
  assert.equal(analysis.selectedDish, null)
  assert.deepEqual(
    [analysis.totals.quantity, analysis.totals.orders, analysis.totals.revenue, analysis.totals.saleLines, analysis.totals.averagePerOrder],
    [4, 2, 110000, 3, 2],
  )
  assert.equal(analysis.hourly.length, 1)
  // Each sale in the all-dishes log names its own dish, not "all".
  assert.equal(analysis.sales[0].dishKey, 'menu:m2')
})

test('before migration 293 All dishes sums the dish rows and leaves orders unknown, never zero', () => {
  const analysis = buildDishAnalysisFromRpc({ dishes: dishRows, selected: null }, [], 'all')
  assert.equal(analysis.totals.quantity, 4)
  assert.equal(analysis.totals.revenue, 110000)
  assert.equal(analysis.totals.saleLines, 3)
  assert.equal(analysis.totals.orders, null)
  assert.equal(analysis.totals.averagePerOrder, null)
  assert.equal(analysis.totals.lastSoldAt, '2026-11-02T09:00:00Z')
  // A period with no sales is still a real zero.
  const empty = buildDishAnalysisFromRpc({ dishes: [], selected: null }, [], 'all')
  assert.equal(empty.totals.orders, 0)
})

test('migration 293 returns all-dish totals from direct sales and keeps one-dish results', async () => {
  const db = new PGlite()
  await db.exec(`
    create role authenticated; create role anon;
    create table session_items (
      first_order_id text, session_at timestamptz, business_date date, table_id text, waiter_name text,
      order_type text, table_name text, item_id uuid, menu_item_id text, item_name text, category_id text,
      quantity numeric, dish_quantity numeric, unit_price bigint, line_total numeric, is_counter boolean,
      is_paid boolean, tech_card_component_snapshot jsonb
    );
    create function public.reports_session_items(p_from date, p_to date, p_table_id text default null, p_waiter_name text default null)
      returns setof session_items language sql as $$ select * from session_items $$;
    create function public.reports_infer_order_type(p_order_type text, p_table_name text)
      returns text language sql as $$ select coalesce(p_order_type, 'dine_in') $$;
    insert into session_items (first_order_id, session_at, business_date, menu_item_id, item_name, dish_quantity, unit_price, is_paid, tech_card_component_snapshot) values
      ('o1', '2026-11-01 07:00+00', '2026-11-01', 'm1', 'Kebab', 2, 30000, true, null),
      ('o1', '2026-11-01 07:00+00', '2026-11-01', 'm2', 'Salad', 1, 20000, true, null),
      ('o2', '2026-11-01 09:00+00', '2026-11-01', 'set', 'Set', 1, 50000, true, '[{"menu_item_id":"m1","quantity":1}]'),
      ('o3', '2026-11-01 10:00+00', '2026-11-01', 'm1', 'Kebab', 5, 30000, false, null);
  `)
  await db.exec(migration.replace("notify pgrst, 'reload schema';", ''))

  const call = async key => (await db.query('select public.get_reports_dish_sales($1, $1, null, null, $2) as r', ['2026-11-01', key])).rows[0].r
  const all = (await call(null)).selected
  // Direct paid sales only: kebab 2 + salad 1 + set 1; the kebab inside the set is not counted again.
  assert.equal(Number(all.quantity), 4)
  assert.equal(Number(all.revenue), 130000)
  assert.equal(Number(all.orders), 2)
  assert.equal(Number(all.included_quantity), 0)
  assert.equal(all.key, 'all')
  assert.deepEqual(all.hourly.map(row => row.hour), [12, 14])
  assert.ok(all.sales.every(row => row.dish_key))

  const kebab = (await call('menu:m1')).selected
  assert.equal(Number(kebab.quantity), 3)
  assert.equal(Number(kebab.included_quantity), 1)
  assert.equal(Number(kebab.orders), 2)
  await db.close()
})
