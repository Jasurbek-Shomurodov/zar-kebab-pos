import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

// Migration 303 is an owner-approved, audited exception to immutable paid
// costs: two order items saved from a Tech Card unit typo. It must change only
// those rows, only while they hold the known wrong value, and record each change.

const migration = readFileSync(new URL('../migrations/303_correct_tech_card_unit_typo_costs.sql', import.meta.url), 'utf8')
const MANGO = '3b725d7e-94cc-4ead-b0c6-fd5f9635236f'
const ASSORTI = '920bfd84-def0-4fe8-b1bd-305cf750e22c'
const OTHER = '00000000-0000-4000-8000-000000000001'

async function setup() {
  const db = new PGlite()
  await db.exec(`
    create role anon; create role authenticated;
    create table public.orders (id text primary key, paid_at timestamptz);
    create table public.order_items (id uuid primary key, order_id text not null, price integer not null, cost_price integer not null);
    create table public.order_item_tech_card_ingredient_snapshots (order_item_id uuid primary key, ingredients jsonb not null);
    create function public.guard_paid_order_items() returns trigger language plpgsql as $$
    begin
      if exists (select 1 from public.orders where id = new.order_id and paid_at is not null) then
        raise exception 'Items for paid order % are locked', new.order_id;
      end if;
      return new;
    end $$;
    create trigger guard_paid_order_items before update on public.order_items for each row execute function public.guard_paid_order_items();
    insert into public.orders values ('o1794747010120', now()), ('o1793530612598', now()), ('o-other', now());
    insert into public.order_items values
      ('${MANGO}', 'o1794747010120', 54000, 13901000),
      ('${ASSORTI}', 'o1793530612598', 420000, 34104757),
      ('${OTHER}', 'o-other', 50000, 59158);
    insert into public.order_item_tech_card_ingredient_snapshots values
      ('${MANGO}', '[
        {"name":"Mango pyure","unit":"kg","unit_price_uzs":160000,"quantity_per_portion":40},
        {"name":"Marakuya pyuresi","unit":"kg","unit_price_uzs":160000,"quantity_per_portion":40},
        {"name":"Limon","unit":"kg","unit_price_uzs":25000,"quantity_per_portion":30},
        {"name":"Ko''k choy","unit":"kg","unit_price_uzs":70000,"quantity_per_portion":5},
        {"name":"Yalpiz","unit":"g","unit_price_uzs":500,"quantity_per_portion":2}]'),
      ('${ASSORTI}', '[
        {"name":"go''sht shashlik kuskavoy","unit":"kg","unit_price_uzs":200000,"quantity_per_portion":0.18181818181818182},
        {"name":"qo''y go''shti","unit":"g","unit_price_uzs":170000,"quantity_per_portion":200},
        {"name":"kartoshka","unit":"g","unit_price_uzs":5,"quantity_per_portion":200}]');
  `)
  return db
}

function lineCost(lines) {
  return lines.reduce((sum, line) => sum + line.unit_price_uzs * line.quantity_per_portion, 0)
}

test('corrects only the two typo costs and their ingredient lines, with an audit row each', async () => {
  const db = await setup()
  await db.exec(migration)

  const { rows: items } = await db.query('select id, price, cost_price from public.order_items order by id')
  const cost = Object.fromEntries(items.map(row => [row.id, row.cost_price]))
  assert.equal(cost[MANGO], 14900)
  assert.equal(cost[ASSORTI], 138757)
  assert.equal(cost[OTHER], 59158)
  assert.deepEqual(items.map(row => row.price).sort(), [420000, 50000, 54000])

  const { rows: snaps } = await db.query('select order_item_id, ingredients from public.order_item_tech_card_ingredient_snapshots')
  const mango = snaps.find(row => row.order_item_id === MANGO).ingredients
  assert.deepEqual(mango.map(line => line.quantity_per_portion), [0.04, 0.04, 0.03, 0.005, 2])
  assert.equal(Math.round(lineCost(mango)), 14900)
  const assorti = snaps.find(row => row.order_item_id === ASSORTI).ingredients
  const lamb = assorti.find(line => line.name === "qo'y go'shti")
  assert.deepEqual({ unit: lamb.unit, quantity: lamb.quantity_per_portion }, { unit: 'kg', quantity: 0.2 })
  assert.equal(assorti[0].quantity_per_portion, 0.18181818181818182)
  assert.equal(assorti[2].unit, 'g')

  const { rows: audit } = await db.query('select order_item_id, cost_before, cost_after, ingredients_before is not null as has_before from public.order_item_cost_corrections order by cost_before')
  assert.deepEqual(audit.map(row => [row.order_item_id, row.cost_before, row.cost_after, row.has_before]), [
    [MANGO, 13901000, 14900, true],
    [ASSORTI, 34104757, 138757, true],
  ])

  // The paid-order guard is back on afterwards.
  await assert.rejects(db.query(`update public.order_items set cost_price = 1 where id = '${OTHER}'`), /locked/)

  // Re-running changes nothing and adds no audit rows.
  await db.exec(migration)
  const { rows: [{ count }] } = await db.query('select count(*)::int as count from public.order_item_cost_corrections')
  assert.equal(count, 2)
  const { rows: [again] } = await db.query(`select cost_price from public.order_items where id = '${MANGO}'`)
  assert.equal(again.cost_price, 14900)
})

test('leaves a row alone when it no longer holds the known wrong cost', async () => {
  const db = await setup()
  await db.exec(`alter table public.order_items disable trigger guard_paid_order_items; update public.order_items set cost_price = 20000 where id = '${MANGO}'; alter table public.order_items enable trigger guard_paid_order_items;`)
  await db.exec(migration)
  const { rows: [mango] } = await db.query(`select cost_price from public.order_items where id = '${MANGO}'`)
  assert.equal(mango.cost_price, 20000)
  const { rows: [snap] } = await db.query(`select ingredients from public.order_item_tech_card_ingredient_snapshots where order_item_id = '${MANGO}'`)
  assert.equal(snap.ingredients[0].quantity_per_portion, 40)
  const { rows: audit } = await db.query('select order_item_id from public.order_item_cost_corrections')
  assert.deepEqual(audit.map(row => row.order_item_id), [ASSORTI])
})

test('the correction touches nothing beyond cost and ingredient snapshots', () => {
  assert.doesNotMatch(migration, /update public\.(?:orders|order_payments|payments|menu_items|menu_item_costs)\b/)
  assert.doesNotMatch(migration, /delete from/)
  assert.match(migration, /revoke all on table public\.order_item_cost_corrections from public, anon, authenticated/)
  assert.match(migration, /continue when current_cost is distinct from fix\.wrong_cost/)
})
