import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'
import { addBazaarPurchase } from '../api/assistant/_lib/bazaarEntry.js'
import { createZarMcp, gatewaySecret } from '../api/assistant/_lib/mcp.js'
import { buildInvestorExpenseGroupMessage } from '../api/telegram/_lib/investorIncomeMessages.js'

// Migration 325: an agent may add a Daily Bazaar purchase and nothing else.
// Runs the real save_bazaar_purchase behind the real request guard (319 + 325).

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const OWNER = '00000000-0000-4000-8000-0000000000b1'
const BUYER = '00000000-0000-4000-8000-0000000000b2'
const CLIENT = '00000000-0000-4000-8000-0000000000c1'
const TODAY = '2026-12-30'
const secret = gatewaySecret({ SUPABASE_SERVICE_ROLE_KEY: 'service-key' })

function functionSource(sql, name) {
  const start = sql.indexOf(`create or replace function public.${name}(`)
  assert.notEqual(start, -1, name)
  return sql.slice(start, sql.indexOf('\n$$;', start) + 4)
}

async function setup() {
  const db = new PGlite()
  const bazaar = read('migrations/097_daily_bazaar.sql')
  const guard = read('migrations/319_agent_tokens_read_only.sql')
  await db.exec(`
    create role anon; create role authenticated; create role service_role; create role authenticator;
    create schema auth;
    create function auth.uid() returns uuid language sql as $$ select '${OWNER}'::uuid $$;
    grant usage on schema auth to authenticated;
    create table auth.oauth_clients (id uuid primary key, client_name text);
    create table auth.sessions (id serial, user_id uuid, oauth_client_id uuid, created_at timestamptz default now(), refreshed_at timestamp, not_after timestamptz);
    create table auth.oauth_consents (user_id uuid, client_id uuid, revoked_at timestamptz);
    create schema storage; create table storage.objects (bucket_id text);
    create policy "Public can read menu images" on storage.objects for select using (true);
    create policy "Authenticated users can upload menu images" on storage.objects for insert to authenticated with check (true);
    create policy "Authenticated users can update menu images" on storage.objects for update to authenticated using (true);
    insert into auth.oauth_clients values ('${CLIENT}', ' Chat
GPT ');
    create table public.permission (granted boolean); insert into public.permission values (true);
    create function public.current_staff_can_write(feature text) returns boolean language sql security definer as $$ select granted from public.permission $$;
    create function public.current_staff_can_manage_bazaar_ingredients() returns boolean language sql as $$ select true $$;
    create table public.profiles (id uuid primary key, full_name text, email text, role text, status text);
    insert into public.profiles values ('${OWNER}', 'Owner', '', 'owner', 'active'), ('${BUYER}', 'Buyer Ali', '', 'admin', 'active');
    create table public.expenses (
      id uuid primary key default gen_random_uuid(), entry_type text, expense_date date, category text, payment_method text,
      amount integer, vendor text, description text, created_by uuid, created_by_name text, created_at timestamptz, updated_at timestamptz
    );
    create table public.bazaar_purchases (
      id uuid primary key default gen_random_uuid(), request_key uuid unique, expense_id uuid, purchase_date date, payment_method text,
      buyer_profile_id uuid, buyer_name text, notes text, total_amount integer, entry_source text,
      created_by uuid, created_by_name text, created_at timestamptz default now(), updated_at timestamptz default now()
    );
    create table public.bazaar_purchase_items (
      id uuid primary key, purchase_id uuid references public.bazaar_purchases(id), product_name text, product_key text, category text,
      quantity numeric, unit text, line_total integer, sort_order integer, notes text
    );
    create table public.bazaar_product_catalog (
      product_key text primary key, product_name text, category text, unit text, last_purchase_date date, normal_unit_price integer,
      is_active boolean default true, is_catalog_managed boolean default true, created_at timestamptz, updated_at timestamptz
    );
    insert into public.bazaar_product_catalog (product_key, product_name, category, unit, last_purchase_date, normal_unit_price) values
      ('piyoz', 'Piyoz', 'vegetables', 'kg', '2026-01-01', 3500),
      ('qizil sabzi', 'Sabzi', 'vegetables', 'kg', '2026-01-01', 8000),
      ('patir', 'Patir', 'bakery', 'pcs', '2026-01-01', 15000);
    create table public.bazaar_purchase_audit (
      id uuid default gen_random_uuid(), purchase_id uuid, action text, old_snapshot jsonb, new_snapshot jsonb,
      changed_by uuid, changed_by_name text, changed_at timestamptz default now()
    );
    create function public.normalize_bazaar_category(value text) returns text language sql as $$ select lower(btrim(value)) $$;
    create function public.is_valid_bazaar_category(value text) returns boolean language sql as $$ select value <> '' $$;
    create function public.build_bazaar_purchase_snapshot(value uuid) returns jsonb language sql as $$ select '{}'::jsonb $$;
    ${functionSource(bazaar, 'normalize_bazaar_product_key')}
    ${functionSource(bazaar, 'save_bazaar_purchase')}
    grant select, insert, update on all tables in schema public to authenticated;
  `)
  await db.exec(read('migrations/182_rename_bazaar_ingredients.sql'))
  // 319 without its Realtime policies, whose tables are not needed here.
  await db.exec(guard.replace(/^drop policy[\s\S]*?agent_request_allowed\(\)\);\n(?=\n)/m, ''))
  await db.exec('set role service_role')
  await db.query('select public.register_agent_gateway($1)', [createHash('sha256').update(secret).digest('hex')])
  await db.exec('reset role')
  const sql = read('migrations/325_agent_bazaar_entry.sql')
  await db.exec(sql)
  await db.exec(sql)
  const security = read('migrations/326_agent_security.sql')
  await db.exec(security)
  await db.exec(security)
  return db
}

const AGENT = JSON.stringify({ role: 'authenticated', client_id: CLIENT })
const APP = JSON.stringify({ role: 'authenticated' })
const RPC_PATH = '/rpc/agent_save_bazaar_purchase'

/** What PostgREST does for one request. */
const asRequest = (db, statement, values, { claims = AGENT, method = 'POST', path = RPC_PATH, gateway = secret } = {}) => db.transaction(async tx => {
  await tx.exec('set local role authenticated')
  for (const [key, value] of Object.entries({
    'request.jwt.claims': claims, 'request.method': method, 'request.path': path, 'request.headers': JSON.stringify({ 'x-agent-gateway': gateway }),
  })) await tx.query('select set_config($1, $2, true)', [key, value])
  await tx.query('select public.restrict_agent_tokens()')
  return (await tx.query(statement, values)).rows
})
const SAVE = 'select public.agent_save_bazaar_purchase($1::jsonb) as saved'

/** The few supabase-js calls the entry makes, answered by the real database. */
function clientFor(db) {
  return {
    from(table) {
      const filters = {}
      const run = async () => {
        const { rows } = await db.query(`select t.*, t::text as _ from public.${table} t`)
        const data = rows.filter(row => Object.entries(filters).every(([key, value]) => (key === 'purchase_date' ? row[key].toISOString().slice(0, 10) : row[key]) === value))
        if (table !== 'bazaar_purchases') return { data, error: null }
        const { rows: items } = await db.query('select purchase_id, product_key, quantity::float8 as quantity, line_total from public.bazaar_purchase_items')
        return { data: data.map(row => ({ ...row, bazaar_purchase_items: items.filter(item => item.purchase_id === row.id) })), error: null }
      }
      const chain = {
        select: () => chain, order: () => chain, neq: () => chain,
        eq: (key, value) => { filters[key] = value; return chain },
        range: async from => (from === 0 ? run() : { data: [], error: null }),
        maybeSingle: async () => ({ data: (await run()).data[0] || null, error: null }),
        then: (resolve, reject) => run().then(resolve, reject),
      }
      return chain
    },
    rpc: (name, { payload }) => asRequest(db, `select public.${name}($1::jsonb) as saved`, [JSON.stringify(payload)], { path: `/rpc/${name}` })
      .then(rows => ({ data: rows[0].saved, error: null }), error => ({ data: null, error })),
  }
}

const count = async (db, table) => (await db.query(`select count(*)::int as n from public.${table}`)).rows[0].n
const INPUT = { payment: 'cash', items: [{ ingredient: 'piyoz', quantity: 10, unit: 'kg', totalPaid: 35000 }, { ingredient: 'SABZI', quantity: 500, unit: 'g', totalPaid: 4000 }] }

/** An agent that behaves: the preview first, then the same details with its code. */
const confirming = call => async input => {
  if (!input.confirmed) return call(input)
  const preview = await call({ ...input, confirmed: undefined })
  return call({ ...input, previewCode: preview.previewCode })
}

test('an agent token can write through one function only, and only through the MCP server', async t => {
  const db = await setup()
  t.after(() => db.close())
  const payload = JSON.stringify({
    request_key: '00000000-0000-4000-8000-000000000001', purchase_date: TODAY, payment_method: 'cash', buyer_profile_id: BUYER,
    items: [{ product_key: 'piyoz', product_name: 'Piyoz', category: 'vegetables', unit: 'kg', quantity: 1, line_total: 3500 }],
  })
  const insert = 'insert into public.expenses (amount) values (1) returning id'
  for (const options of [{ path: '/expenses' }, { path: '/rpc/save_bazaar_purchase' }, { path: '/rpc/agent_save_bazaar_purchase_x' }, { path: '/x/rpc/agent_save_bazaar_purchase' }, { path: '' }, { method: 'GET' }]) {
    await assert.rejects(asRequest(db, insert, [], options), /read-only transaction/, JSON.stringify(options))
    await assert.rejects(asRequest(db, SAVE, [payload], options), /read-only transaction/, JSON.stringify(options))
  }
  await assert.rejects(asRequest(db, SAVE, [payload], { gateway: 'guess' }), /only connect through the MCP server/)
  await assert.rejects(asRequest(db, SAVE, [payload], { claims: APP }), /Only a connected agent/)
  assert.equal(await count(db, 'expenses'), 0)

  for (const [index, path] of [RPC_PATH, RPC_PATH.slice(1), `/rest/v1${RPC_PATH}`].entries()) {
    const [{ saved }] = await asRequest(db, SAVE, [payload.replace('000000000001', `00000000000${index + 1}`)], { path })
    assert.equal(saved.total_amount, 3500)
  }
  const { rows } = await db.query('select added_via, created_by_name, buyer_name from public.bazaar_purchases limit 1')
  assert.deepEqual(rows, [{ added_via: 'Chat GPT', created_by_name: 'Owner', buyer_name: 'Buyer Ali' }])

  const { rows: [{ id }] } = await db.query('select id from public.bazaar_purchases limit 1')
  await assert.rejects(asRequest(db, SAVE, [JSON.stringify({ ...JSON.parse(payload), id })]), /only add a new purchase/)
  await db.exec('update public.permission set granted = false')
  await assert.rejects(asRequest(db, SAVE, [payload.replace('000000000001', '000000000009')]), /write access is required/)
})

test('a purchase is shown first, saved once after a yes, and its image is sent', async t => {
  const db = await setup()
  t.after(() => db.close())
  const sent = []
  let delivery = { ok: true, status: 'sent' }
  const add = confirming(input => addBazaarPurchase({ dbClient: clientFor(db), profile: { id: OWNER } }, input,
    { today: TODAY, secret, notify: async (...args) => { sent.push(args); return delivery } }))

  const preview = await add(INPUT)
  assert.equal(preview.saved, false)
  assert.deepEqual([preview.purchase.date, preview.purchase.buyer, preview.purchase.total], [TODAY, 'Owner', 39000])
  assert.deepEqual(preview.purchase.items[1], { ingredient: 'Sabzi', quantity: 0.5, unit: 'kg', totalPaid: 4000, usualTotal: 4000 })
  assert.deepEqual([await count(db, 'expenses'), sent.length], [0, 0])

  delivery = { ok: false, status: 'failed' }
  const failed = await add({ ...INPUT, date: TODAY, confirmed: true })
  assert.deepEqual([failed.saved, failed.telegramImage], [true, 'not sent'])
  delivery = { ok: true, status: 'sent' }
  const again = await add({ ...INPUT, date: TODAY, confirmed: true })
  assert.deepEqual([again.telegramImage, Boolean(again.alreadySaved)], ['sent', true])
  assert.deepEqual([await count(db, 'expenses'), await count(db, 'bazaar_purchases')], [1, 1])
  const { rows: [expense] } = await db.query('select id, amount, created_by from public.expenses')
  assert.deepEqual([expense.amount, expense.created_by], [39000, OWNER])
  assert.deepEqual(sent, [[OWNER, expense.id], [OWNER, expense.id]])

  // The same lines with another note or order are the same trip unless the person says otherwise.
  const reworded = { ...INPUT, note: 'Bozor', items: [...INPUT.items].reverse() }
  assert.ok((await add(reworded)).possibleDuplicate)
  await assert.rejects(add({ ...reworded, date: TODAY, confirmed: true }), /already saved for this date/)
  await add({ ...INPUT, date: TODAY, confirmed: true, secondIdenticalPurchase: true })
  await add({ ...INPUT, date: TODAY, confirmed: true, secondIdenticalPurchase: true })
  assert.equal(await count(db, 'bazaar_purchases'), 2)
})

test('unclear input is refused with what to ask, and nothing is saved', async t => {
  t.mock.method(console, 'error', () => {})
  const db = await setup()
  t.after(() => db.close())
  const client = clientFor(db)
  const add = (input, dbClient = client) => confirming(given => addBazaarPurchase({ dbClient, profile: { id: OWNER } }, given, { today: TODAY, secret, notify: async () => ({ ok: true }) }))({ ...INPUT, date: TODAY, confirmed: true, ...input })
  const line = extra => ({ items: [{ ...INPUT.items[0], ...extra }] })

  await assert.rejects(add(line({ ingredient: 'Mango' })), /"Mango" is not in the ingredient list[\s\S]*Only an owner[\s\S]*Piyoz \(kg\)/)
  await assert.rejects(add(line({ unit: 'bag' })), /Piyoz is bought in kg, not bag/)
  await assert.rejects(add(line({ ingredient: 'patir', unit: 'pcs', quantity: 1.5 })), /whole number/)
  await assert.rejects(add({ buyer: 'Nobody' }), /No active staff account[\s\S]*Buyer Ali/)
  await assert.rejects(add({ date: '2026-12-31' }), /in the future/)
  // Without the date a repeat after midnight would be another purchase.
  await assert.rejects(add({ date: undefined }), /Give `date` as well/)
  await assert.rejects(add({ date: '2026-02-31' }), /real YYYY-MM-DD/)
  const failing = error => ({ ...client, rpc: async () => ({ data: null, error }) })
  await assert.rejects(add({}, failing({ code: '22007', message: 'Expense date must be on or after 2026-12-27' })), /Not saved: Expense date/)
  await assert.rejects(add({}, failing({ message: 'fetch failed' })), /not known whether[\s\S]*not be saved twice/)
  assert.equal(await count(db, 'expenses'), 0)

  const far = await add({ ...line({ totalPaid: 350000 }), confirmed: false, buyer: 'ali' })
  assert.match(far.purchase.items[0].warning, /far from usual/)
  assert.equal(far.purchase.buyer, 'Buyer Ali')
})

test('only the purchase that was shown can be saved', async t => {
  const db = await setup()
  t.after(() => db.close())
  const add = (input, id = OWNER, key = secret) => addBazaarPurchase({ dbClient: clientFor(db), profile: { id } }, { ...INPUT, date: TODAY, ...input }, { today: TODAY, secret: key, notify: async () => ({ ok: true }) })
  const { previewCode } = await add({})
  const changed = { items: [{ ...INPUT.items[0], totalPaid: 350000 }, INPUT.items[1]] }
  for (const attempt of [{}, { previewCode: 'guess' }, { previewCode, payment: 'card' }, { previewCode, ...changed }]) {
    await assert.rejects(add({ ...attempt, confirmed: true }), /not the details the person saw/)
  }
  await assert.rejects(add({ previewCode, confirmed: true }, BUYER), /not the details/)
  await assert.rejects(add({ previewCode, confirmed: true }, OWNER, 'other'), /not the details/)
  assert.equal(await count(db, 'expenses'), 0)
  assert.equal((await add({ previewCode, confirmed: true })).saved, true)
  // The code of the first purchase does not open the way to a second one.
  await assert.rejects(add({ previewCode, confirmed: true, secondIdenticalPurchase: true }), /not the details/)
  assert.equal(await count(db, 'expenses'), 1)
})

test('an agent can add at most 10 purchases and 30 million in 24 hours; people are not limited', async t => {
  const db = await setup()
  t.after(() => db.close())
  const save = (n, total, name = 'agent_save_bazaar_purchase', options) => asRequest(db, `select public.${name}($1::jsonb) as saved`, [JSON.stringify({
    request_key: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, purchase_date: TODAY, payment_method: 'cash', buyer_profile_id: BUYER,
    items: [{ product_key: 'piyoz', product_name: 'Piyoz', category: 'vegetables', unit: 'kg', quantity: 1, line_total: total }],
  })], options)
  await save(100, 90000000, 'save_bazaar_purchase', { claims: APP })
  await assert.rejects(save(1, 30000001), /at most 10 purchases/)
  for (let n = 1; n <= 10; n += 1) await save(n, 1000)
  await assert.rejects(save(11, 1000), /at most 10 purchases/)
  assert.equal(await count(db, 'expenses'), 11, 'a refused purchase leaves nothing behind')
  assert.equal((await save(3, 1000))[0].saved.idempotent_replay, true)
  await db.exec("update public.bazaar_purchases set created_at = now() - interval '25 hours'")
  await save(11, 1000)
})

test('an owner sees connected agents and cuts one off; nobody else can', async t => {
  const db = await setup()
  t.after(() => db.close())
  const OTHER = '00000000-0000-4000-8000-0000000000c2'
  await db.exec(`
    insert into auth.oauth_clients values ('${OTHER}', 'Claude');
    insert into auth.sessions (user_id, oauth_client_id) values ('${BUYER}', '${CLIENT}'), ('${BUYER}', '${CLIENT}'), ('${BUYER}', '${OTHER}'), ('${BUYER}', null);
    insert into auth.oauth_consents values ('${BUYER}', '${CLIENT}', null), ('${BUYER}', '${OTHER}', null);
  `)
  const list = 'select * from public.list_agent_connections()'
  const cut = [`select public.disconnect_agent('${BUYER}', '${CLIENT}')`, []]
  const app = { claims: APP, path: '/rpc/x' }
  const rows = await asRequest(db, list, [], app)
  assert.deepEqual(rows.map(row => [row.account_name, row.agent_name.replace(/\s+/g, ' ').trim()]).sort(), [['Buyer Ali', 'Chat GPT'], ['Buyer Ali', 'Claude']])

  await assert.rejects(asRequest(db, list, []), /Only an owner/)
  await assert.rejects(asRequest(db, ...cut, { path: '/rpc/disconnect_agent' }), /Only an owner|read-only/)
  await db.exec(`update public.profiles set role = 'admin' where id = '${OWNER}'`)
  await assert.rejects(asRequest(db, list, [], app), /Only an owner/)
  await assert.rejects(asRequest(db, ...cut, app), /Only an owner/)
  await db.exec(`update public.profiles set role = 'owner' where id = '${OWNER}'`)

  await asRequest(db, ...cut, app)
  assert.deepEqual((await db.query('select oauth_client_id as id from auth.sessions order by id')).rows, [{ id: OTHER }, { id: null }])
  assert.deepEqual((await db.query('select client_id from auth.oauth_consents where revoked_at is null')).rows, [{ client_id: OTHER }])
  assert.deepEqual((await db.query('select policyname from pg_policies where schemaname = $1', ['storage'])).rows, [{ policyname: 'Public can read menu images' }])
  assert.match(read('src/pages/AdminSettings.jsx'), /isOwner && <AgentConnections/)
})

test('the tool tells agents that it writes, and what to do first', async () => {
  const profile = { id: OWNER, email: 'a@example.test', role: 'admin', status: 'active', feature_access: ['bazaar'] }
  const chain = new Proxy({}, { get: (_, key) => (key === 'maybeSingle' ? async () => ({ data: profile, error: null }) : key === 'then' ? undefined : () => chain) })
  const server = createZarMcp({
    env: { SUPABASE_URL: 'https://ref.supabase.co' },
    register: async () => {},
    createUserClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: OWNER } }, error: null }) }, from: () => chain, rpc: async () => ({ data: true, error: null }) }),
  })
  const bearer = `x.${Buffer.from(JSON.stringify({ client_id: CLIENT })).toString('base64url')}.y`
  const response = await server.handle(new Request('http://admin.zarkebab.uz/x', {
    method: 'POST',
    headers: { host: 'admin.zarkebab.uz', 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-06-18', authorization: `Bearer ${bearer}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
  }))
  const text = await response.text()
  const { tools } = JSON.parse(text.split('\n').find(row => row.startsWith('data: {'))?.slice(6) || text).result
  const tool = tools.find(row => row.name === 'add_bazaar_purchase')
  assert.equal(tool.annotations.readOnlyHint, false)
  assert.match(tool.description, /first without `confirmed`/)
  assert.deepEqual(tools.filter(row => !row.annotations.readOnlyHint).map(row => row.name), ['add_bazaar_purchase'])
})

test('the Telegram caption and the history name the agent', () => {
  const expense = { amount: 1000, expense_date: TODAY, category: 'products_bazaar', actor_name: 'Owner' }
  assert.match(buildInvestorExpenseGroupMessage({ ...expense, added_via: 'Chat<GPT' }, 'ru'), /Добавил\(а\): Owner\n🤖 через ИИ-агента: <b>Chat&lt;GPT<\/b>/)
  assert.doesNotMatch(buildInvestorExpenseGroupMessage({ ...expense, added_via: '' }, 'ru'), /🤖/)
  assert.match(read('api/telegram/employee-notification.js'), /added_via: bazaarPurchase\.added_via/)
  assert.match(read('api/telegram/employee-notification.js'), /description: shortenText\(claimed\.data\.description, 500\)/)
  assert.equal((read('src/pages/DailyBazaar.jsx').match(/purchase\.added_via && /g) || []).length, 2)
})
