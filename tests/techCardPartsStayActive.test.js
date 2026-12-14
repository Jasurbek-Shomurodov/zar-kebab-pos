import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { parseTechCardPartInUse } from '../src/lib/techCards.js'

// Migration 304: nothing an active Tech Card uses may be archived, and dishes
// archived while still inside an active set are restored hidden.

const migration = readFileSync(new URL('../migrations/304_keep_tech_card_parts_active.sql', import.meta.url), 'utf8')

async function setup() {
  const db = new PGlite()
  await db.exec(`
    create role anon; create role authenticated;
    create table public.menu_items (id text primary key, deleted_at timestamptz, public_hidden boolean default false, waiter_hidden boolean default false, show_in_cashier_quick_items boolean default false);
    create table public.menu_item_tech_card_components (menu_item_id text, variant_option_id text default '', component_menu_item_id text);
    create table public.menu_item_tech_card_ingredients (menu_item_id text, variant_option_id text default '', name text);
    create table public.bazaar_product_catalog (product_key text primary key, product_name text, is_active boolean, updated_at timestamptz);
    insert into public.menu_items (id, deleted_at) values
      ('set', null), ('old_set', now()), ('kofte', now()), ('rulet', now()), ('plain', null), ('gone', now()), ('only_old', null);
    insert into public.menu_item_tech_card_components values
      ('set', '', 'kofte'), ('set', 'big', 'rulet'), ('old_set', '', 'gone'), ('old_set', '', 'only_old');
    insert into public.menu_item_tech_card_ingredients values ('set', '', ' Tuz '), ('old_set', '', 'anchous');
    insert into public.bazaar_product_catalog values ('tuz', 'tuz', true, null), ('anchous', 'anchous', false, null), ('yog', 'yog''', true, null);
  `)
  await db.exec(migration)
  return db
}

test('restores dishes an active set still includes, hidden, and leaves the rest archived', async () => {
  const db = await setup()
  const { rows } = await db.query('select id, deleted_at is null as active, public_hidden, waiter_hidden from public.menu_items order by id')
  const byId = Object.fromEntries(rows.map(row => [row.id, row]))
  assert.deepEqual(byId.kofte, { id: 'kofte', active: true, public_hidden: true, waiter_hidden: true })
  assert.equal(byId.rulet.active, true)
  assert.equal(byId.gone.active, false) // only an archived set used it
  assert.equal(byId.old_set.active, false)
  assert.equal(byId.plain.public_hidden, false)
})

test('archiving a dish inside an active Tech Card is refused with the sets listed', async () => {
  const db = await setup()
  await assert.rejects(db.query("update public.menu_items set deleted_at = now() where id = 'kofte'"), error => {
    assert.equal(error.hint, 'MENU_ITEM_USED_IN_TECH_CARD')
    assert.deepEqual(JSON.parse(error.detail), [{ menu_item_id: 'set', variant_option_id: '' }])
    return true
  })
  // Unused dishes, dishes only an archived set uses, and the set itself still archive.
  await db.query("update public.menu_items set deleted_at = now() where id in ('plain', 'only_old', 'set')")
  await db.query("update public.menu_items set deleted_at = now() where id = 'kofte'")
})

test('archiving an ingredient an active Tech Card uses is refused; unused ones archive', async () => {
  const db = await setup()
  await assert.rejects(db.query("update public.bazaar_product_catalog set is_active = false where product_key = 'tuz'"), error => {
    assert.equal(error.hint, 'INGREDIENT_USED_IN_TECH_CARD')
    assert.deepEqual(JSON.parse(error.detail), [{ menu_item_id: 'set', variant_option_id: '' }])
    return true
  })
  await db.query("update public.bazaar_product_catalog set is_active = false where product_key = 'yog'")
  const { rows: [anchous] } = await db.query("select is_active from public.bazaar_product_catalog where product_key = 'anchous'")
  assert.equal(anchous.is_active, false) // used only by an archived dish
})

test('the app reads the refusal from the PostgREST error', () => {
  assert.deepEqual(
    parseTechCardPartInUse({ hint: 'MENU_ITEM_USED_IN_TECH_CARD', details: '[{"menu_item_id":"set","variant_option_id":"big"}]' }),
    { kind: 'dish', users: [{ menuItemId: 'set', variantOptionId: 'big' }] },
  )
  assert.equal(parseTechCardPartInUse({ hint: 'INGREDIENT_USED_IN_TECH_CARD', details: 'x' }).kind, 'ingredient')
  assert.equal(parseTechCardPartInUse({ message: 'other' }), null)
  assert.equal(parseTechCardPartInUse(null), null)
})

test('helpers stay private and return ids only', () => {
  assert.match(migration, /revoke all on function public\.menu_item_tech_card_includers\(text\) from public, anon, authenticated/)
  assert.match(migration, /revoke all on function public\.ingredient_tech_card_users\(text\) from public, anon, authenticated/)
  assert.doesNotMatch(migration, /'(?:quantity|unit_price_uzs|cost)'/)
})
