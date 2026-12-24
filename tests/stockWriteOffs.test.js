import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

// Migration 314: stock write-offs. A write-off freezes its value, lowers the
// shelf count of a counted product or variant, is cancelled without being
// deleted, and never writes an expenses row.

const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const migration = read('migrations/314_stock_write_offs.sql')

const ADMIN = '00000000-0000-4000-8000-0000000000a1'
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

const FANTA_GROUPS = JSON.stringify([{
  id: 'variants',
  options: [
    { id: 'half', label_ru: '0.5 л', label_en: '0.5 L', label_uz: '0.5 L', price: 8000, stock_count: 47 },
    { id: 'litre', label_ru: '1 л', label_en: '1 L', label_uz: '1 L', price: 12000, stock_count: 0 },
  ],
}])

async function setup({ withCostPrice = true } = {}) {
  const db = new PGlite()
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('test.uid', true), '')::uuid
    $$;
    insert into auth.users values ('${ADMIN}');
    create table public.profiles (id uuid primary key, full_name text, email text);
    insert into public.profiles values ('${ADMIN}', 'Test Admin', 'admin@example.test');
    create function public.current_staff_can_manage_bazaar_ingredients() returns boolean language sql stable as $$
      select coalesce(current_setting('test.manage', true), '') = 'on'
    $$;
    create function public.current_staff_can_access_any(feature_keys text[]) returns boolean language sql stable as $$
      select coalesce(current_setting('test.money', true), '') = 'on'
    $$;
    create table public.accounting_month_closes (month_start date primary key);
    create function public.accounting_closed_through() returns date language sql stable as $$
      select (max(c.month_start) + interval '1 month' - interval '1 day')::date from public.accounting_month_closes c
    $$;
    create table public.ingredient_investor_notifications (
      id bigserial primary key, product_key text not null, event_type text not null,
      snapshot jsonb not null, status text not null default 'queued'
    );
    create table public.expenses (id uuid primary key, amount bigint);
    create table public.bazaar_product_catalog (
      product_key text primary key, product_name text not null, unit text not null,
      normal_unit_price integer not null default 0
      ${withCostPrice ? ', cost_unit_price numeric(14,4)' : ''}
    );
    create table public.menu_items (
      id text primary key, name_uz text, name_ru text, name_en text, stock_count integer not null default 0 check (stock_count >= 0),
      option_groups jsonb default '[]', sale_unit text not null default 'piece', deleted_at timestamptz
    );
    create table public.menu_item_costs (
      menu_item_id text primary key, cost_price integer not null default 0, variant_costs jsonb not null default '{}'
    );
    insert into public.bazaar_product_catalog (product_key, product_name, unit, normal_unit_price) values
      ('gosht', 'Go''sht', 'kg', 90000), ('tuz', 'Tuz', 'kg', 3000);
    insert into public.menu_items (id, name_uz, name_ru, name_en, stock_count, option_groups, sale_unit) values
      ('bun', 'Bulochka', 'Булочка', 'Walnut bun', 15, '[]', 'piece'),
      ('tea', 'Choy', 'Чай', 'Tea', 0, '[]', 'piece'),
      ('fanta', 'Fanta', 'Фанта', 'Fanta', 30, '${FANTA_GROUPS}', 'piece'),
      ('meat', 'Kabob', 'Кебаб', 'Kebab by weight', 0, '[]', 'kg');
    insert into public.menu_item_costs (menu_item_id, cost_price, variant_costs) values
      ('bun', 4000, '{}'), ('tea', 1000, '{}'), ('fanta', 5000, '{"half": 6000}'), ('meat', 80000, '{}');
  `)
  if (withCostPrice) {
    await db.exec(`update public.bazaar_product_catalog set cost_unit_price = 95000.5 where product_key = 'gosht'`)
  }
  await db.exec(migration)
  await db.exec(`select set_config('test.uid', '${ADMIN}', false); select set_config('test.manage', 'on', false);`)
  return db
}

const today = async db => (await db.query(`select (now() at time zone 'Asia/Tashkent')::date::text as d`)).rows[0].d

async function writeOff(db, args) {
  const date = args.date || await today(db)
  const result = await db.query(
    `select public.write_off_stock($1, $2, $3::date, $4, $5, $6, $7, $8, $9, $10) as row`,
    [args.id, args.kind, date, args.quantity, args.reason || 'missing', args.note || '',
      args.productKey ?? null, args.menuItemId ?? null, args.groupId ?? '', args.optionId ?? '']
  )
  return result.rows[0].row
}

const item = async (db, itemId) => (await db.query('select stock_count, option_groups from public.menu_items where id = $1', [itemId])).rows[0]
const variantStock = (row, optionId) => row.option_groups[0].options.find(option => option.id === optionId).stock_count

test('an ingredient write-off freezes the bazaar cost price and deducts nothing', async () => {
  const db = await setup()
  const row = await writeOff(db, { id: id(1), kind: 'ingredient', productKey: 'gosht', quantity: 10, reason: 'missing', note: ' gone ' })
  assert.equal(Number(row.quantity), 10)
  assert.equal(row.unit, 'kg')
  assert.equal(Number(row.unit_cost), 95000.5)
  assert.equal(Number(row.total_value), 950005)
  assert.equal(row.cost_source, 'bazaar')
  assert.equal(row.note, 'gone')
  assert.equal(row.created_by_name, 'Test Admin')
  assert.equal(row.item_names.ru, "Go'sht")

  // A never-bought ingredient uses the estimate price.
  const salt = await writeOff(db, { id: id(2), kind: 'ingredient', productKey: 'tuz', quantity: 0.5 })
  assert.equal(salt.cost_source, 'estimate')
  assert.equal(Number(salt.total_value), 1500)

  // A later price change does not move the saved value.
  await db.exec(`update public.bazaar_product_catalog set cost_unit_price = 1 where product_key = 'gosht'`)
  const list = (await db.query(`select public.get_stock_write_offs($1::date, $1::date) as data`, [await today(db)])).rows[0].data
  assert.equal(Number(list.total), 951505)
  assert.equal(list.write_offs.length, 2)
  assert.equal((await db.query('select count(*)::int as n from public.expenses')).rows[0].n, 0)
})

test('before migration 313 the estimate price values an ingredient', async () => {
  const db = await setup({ withCostPrice: false })
  const row = await writeOff(db, { id: id(1), kind: 'ingredient', productKey: 'gosht', quantity: 2 })
  assert.equal(row.cost_source, 'estimate')
  assert.equal(Number(row.total_value), 180000)
})

test('a product write-off lowers the shelf count and refuses more than is there', async () => {
  const db = await setup()
  const row = await writeOff(db, { id: id(1), kind: 'product', menuItemId: 'bun', quantity: 5, reason: 'spoiled' })
  assert.equal(Number(row.total_value), 20000)
  assert.equal(row.cost_source, 'product')
  assert.equal(row.parent_stock_deducted, 5)
  assert.equal((await item(db, 'bun')).stock_count, 10)

  await assert.rejects(
    writeOff(db, { id: id(2), kind: 'product', menuItemId: 'bun', quantity: 11 }),
    error => error.hint === 'WRITE_OFF_EXCEEDS_STOCK' && error.detail === '10'
  )
  assert.equal((await item(db, 'bun')).stock_count, 10)
  await assert.rejects(
    writeOff(db, { id: id(3), kind: 'product', menuItemId: 'bun', quantity: 1.5 }),
    error => error.hint === 'WRITE_OFF_QUANTITY_INVALID'
  )

  // Not counted (0): the loss is recorded and the count stays.
  const tea = await writeOff(db, { id: id(4), kind: 'product', menuItemId: 'tea', quantity: 100 })
  assert.equal(Number(tea.total_value), 100000)
  assert.equal(tea.parent_stock_deducted, 0)
  assert.equal((await item(db, 'tea')).stock_count, 0)

  // Sold by weight: decimals allowed, no count.
  const meat = await writeOff(db, { id: id(5), kind: 'product', menuItemId: 'meat', quantity: 1.25 })
  assert.equal(meat.unit, 'kg')
  assert.equal(Number(meat.total_value), 100000)
})

test('a variant write-off lowers that variant, uses its cost and needs a variant', async () => {
  const db = await setup()
  await assert.rejects(
    writeOff(db, { id: id(1), kind: 'product', menuItemId: 'fanta', quantity: 1 }),
    error => error.hint === 'WRITE_OFF_VARIANT_REQUIRED'
  )
  await assert.rejects(
    writeOff(db, { id: id(1), kind: 'product', menuItemId: 'fanta', quantity: 1, groupId: 'variants', optionId: 'nope' }),
    error => error.hint === 'WRITE_OFF_ITEM_NOT_FOUND'
  )
  await assert.rejects(
    writeOff(db, { id: id(1), kind: 'product', menuItemId: 'fanta', quantity: 48, groupId: 'variants', optionId: 'half' }),
    error => error.hint === 'WRITE_OFF_EXCEEDS_STOCK' && error.detail === '47'
  )

  const row = await writeOff(db, { id: id(1), kind: 'product', menuItemId: 'fanta', quantity: 40, groupId: 'variants', optionId: 'half' })
  assert.equal(row.cost_source, 'variant')
  assert.equal(Number(row.total_value), 240000)
  assert.equal(row.variant_names.en, '0.5 L')
  assert.equal(row.stock_deducted, 40)
  assert.equal(row.parent_stock_deducted, 30)
  let fanta = await item(db, 'fanta')
  assert.equal(variantStock(fanta, 'half'), 7)
  assert.equal(variantStock(fanta, 'litre'), 0)
  assert.equal(fanta.stock_count, 0)
  assert.equal(fanta.option_groups[0].options[0].price, 8000)

  // The uncounted variant falls back to the product cost and keeps its zero.
  const litre = await writeOff(db, { id: id(2), kind: 'product', menuItemId: 'fanta', quantity: 3, groupId: 'variants', optionId: 'litre' })
  assert.equal(litre.cost_source, 'product')
  assert.equal(Number(litre.total_value), 15000)
  assert.equal(litre.stock_deducted, 0)
  fanta = await item(db, 'fanta')
  assert.equal(variantStock(fanta, 'litre'), 0)
})

test('the same id twice changes nothing, and a different request with that id is refused', async () => {
  const db = await setup()
  const first = await writeOff(db, { id: id(1), kind: 'product', menuItemId: 'bun', quantity: 5 })
  const again = await writeOff(db, { id: id(1), kind: 'product', menuItemId: 'bun', quantity: 5 })
  assert.deepEqual(again, first)
  assert.equal((await item(db, 'bun')).stock_count, 10)
  assert.equal((await db.query('select count(*)::int as n from public.stock_write_offs')).rows[0].n, 1)
  assert.equal((await db.query('select count(*)::int as n from public.ingredient_investor_notifications')).rows[0].n, 1)
  await assert.rejects(writeOff(db, { id: id(1), kind: 'product', menuItemId: 'bun', quantity: 6 }), /already used/)
})

test('cancelling keeps the row, restores the count once and tells Investor', async () => {
  const db = await setup()
  await writeOff(db, { id: id(1), kind: 'product', menuItemId: 'fanta', quantity: 40, groupId: 'variants', optionId: 'half' })
  await writeOff(db, { id: id(2), kind: 'ingredient', productKey: 'gosht', quantity: 1 })

  const cancelled = (await db.query(`select public.cancel_stock_write_off($1, $2) as row`, [id(1), 'found them'])).rows[0].row
  assert.ok(cancelled.cancelled_at)
  assert.equal(cancelled.cancel_note, 'found them')
  assert.equal(cancelled.cancelled_by_name, 'Test Admin')
  let fanta = await item(db, 'fanta')
  assert.equal(variantStock(fanta, 'half'), 47)
  assert.equal(fanta.stock_count, 30)

  await db.query(`select public.cancel_stock_write_off($1, '')`, [id(1)])
  fanta = await item(db, 'fanta')
  assert.equal(variantStock(fanta, 'half'), 47)
  assert.equal(fanta.stock_count, 30)

  const day = await today(db)
  const list = (await db.query(`select public.get_stock_write_offs($1::date, $1::date) as data`, [day])).rows[0].data
  assert.equal(list.write_offs.length, 2)
  assert.equal(Number(list.total), 95001)
  const totals = (await db.query(`select public.get_stock_write_off_totals($1::date, $1::date) as data`, [day])).rows[0].data
  assert.equal(Number(totals.total), 95001)
  assert.equal(Number(totals.count), 1)
  assert.deepEqual(totals.days, [{ date: day, total: 95001 }])

  const events = (await db.query('select event_type, snapshot from public.ingredient_investor_notifications order by id')).rows
  assert.deepEqual(events.map(event => event.event_type), ['stock_written_off', 'stock_written_off', 'stock_write_off_cancelled'])
  assert.equal(events[0].snapshot.event_type, 'stock_written_off')
  assert.equal(Number(events[0].snapshot.month_total), 240000)
  assert.equal(Number(events[2].snapshot.month_total), 95001)
  assert.equal(events[2].snapshot.actor_name, 'Test Admin')
  await assert.rejects(db.query(`select public.cancel_stock_write_off($1, '')`, [id(9)]), error => error.hint === 'WRITE_OFF_NOT_FOUND')
})

test('dates: only today and three days back, never a closed month', async () => {
  const db = await setup()
  const offset = async days => (await db.query(`select ((now() at time zone 'Asia/Tashkent')::date + $1::int)::text as d`, [days])).rows[0].d
  await assert.rejects(
    writeOff(db, { id: id(1), kind: 'ingredient', productKey: 'tuz', quantity: 1, date: await offset(1) }),
    error => error.hint === 'WRITE_OFF_DATE_OUT_OF_RANGE'
  )
  await assert.rejects(
    writeOff(db, { id: id(1), kind: 'ingredient', productKey: 'tuz', quantity: 1, date: await offset(-4) }),
    error => error.hint === 'WRITE_OFF_DATE_OUT_OF_RANGE'
  )
  const back = await offset(-3)
  await writeOff(db, { id: id(1), kind: 'ingredient', productKey: 'tuz', quantity: 1, date: back })

  // Close the month that holds every allowed date.
  await db.exec(`insert into public.accounting_month_closes values (date_trunc('month', (now() at time zone 'Asia/Tashkent')::date)::date)`)
  await assert.rejects(
    writeOff(db, { id: id(2), kind: 'ingredient', productKey: 'tuz', quantity: 1 }),
    error => error.hint === 'WRITE_OFF_MONTH_CLOSED'
  )
  await assert.rejects(db.query(`select public.cancel_stock_write_off($1, '')`, [id(1)]), error => error.hint === 'WRITE_OFF_MONTH_CLOSED')
})

test('only an owner or admin with Ingredients access writes, cancels and reads', async () => {
  const db = await setup()
  await writeOff(db, { id: id(1), kind: 'product', menuItemId: 'bun', quantity: 1 })
  await db.exec(`select set_config('test.manage', 'off', false)`)
  const day = await today(db)
  await assert.rejects(writeOff(db, { id: id(2), kind: 'product', menuItemId: 'bun', quantity: 1 }), error => error.code === '42501')
  await assert.rejects(writeOff(db, { id: id(1), kind: 'product', menuItemId: 'bun', quantity: 1 }), error => error.code === '42501')
  await assert.rejects(db.query(`select public.cancel_stock_write_off($1, '')`, [id(1)]), error => error.code === '42501')
  await assert.rejects(db.query(`select public.get_stock_write_offs($1::date, $1::date)`, [day]), error => error.code === '42501')
  await assert.rejects(db.query(`select public.get_stock_write_off_totals($1::date, $1::date)`, [day]), error => error.code === '42501')
  assert.equal((await item(db, 'bun')).stock_count, 14)

  // Money pages may read the totals without Ingredients access.
  await db.exec(`select set_config('test.money', 'on', false)`)
  const totals = (await db.query(`select public.get_stock_write_off_totals($1::date, $1::date) as data`, [day])).rows[0].data
  assert.equal(Number(totals.total), 4000)

  // The table itself is closed to the app roles; only the four RPCs are callable.
  const grants = (await db.query(`
    select grantee, privilege_type from information_schema.role_table_grants
    where table_name = 'stock_write_offs' and grantee in ('anon', 'authenticated')
  `)).rows
  assert.deepEqual(grants, [])
  // The Telegram reports read the day's total with the service role, read-only.
  const serviceGrants = (await db.query(`
    select privilege_type from information_schema.role_table_grants
    where table_name = 'stock_write_offs' and grantee = 'service_role' order by 1
  `)).rows.map(row => row.privilege_type)
  assert.deepEqual(serviceGrants, ['SELECT'])
  const callable = (await db.query(`
    select p.proname from pg_proc p
    where p.pronamespace = 'public'::regnamespace and has_function_privilege('authenticated', p.oid, 'execute')
      and p.proname in ('write_off_stock', 'cancel_stock_write_off', 'get_stock_write_offs', 'get_stock_write_off_totals',
        'stock_write_off_json', 'queue_stock_write_off_investor_notification', 'menu_item_set_variant_stock', 'menu_item_variant_stock')
    order by 1
  `)).rows.map(row => row.proname)
  assert.deepEqual(callable, ['cancel_stock_write_off', 'get_stock_write_off_totals', 'get_stock_write_offs', 'write_off_stock'])
  const anonCallable = (await db.query(`
    select count(*)::int as n from pg_proc p
    where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute')
      and p.proname like '%write_off%'
  `)).rows[0].n
  assert.equal(anonCallable, 0)
})
