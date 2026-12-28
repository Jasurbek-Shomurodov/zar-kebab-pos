import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { createHash } from 'node:crypto'
import { createZarAssistant } from '../api/assistant/_lib/assistant.js'
import { createZarMcp, gatewaySecret, withoutSalaryDetail } from '../api/assistant/_lib/mcp.js'
import { expensesTable } from '../src/lib/assistant/datasets.js'
import { canConnectAgent, redirectHost, signOutScope } from '../src/lib/agentAccess.js'

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const FEATURES = ['assistant', 'expenses', 'financial_analysis', 'reports']
const VIEWER = { id: 'u1', email: 'agent@example.test', role: 'viewer', status: 'active', feature_access: FEATURES }
const token = claims => `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y`
const AGENT_TOKEN = token({ sub: 'u1', client_id: 'chatgpt' })

const MENU = {
  menu_categories: [
    { id: 'c1', name_en: 'Kebabs', sort_order: 1 },
    { id: 'c2', name_en: 'Hidden', sort_order: 2, hidden: true },
  ],
  menu_items: [
    { id: 'i1', category_id: 'c1', name_en: 'Beef kebab', price: 30000, available: true, stock_count: 0, option_groups: [], cost: 12345 },
    { id: 'i2', category_id: 'c1', name_en: 'Cola', price: 9000, available: false, stock_count: 7, option_groups: [] },
    { id: 'i3', category_id: 'c2', name_en: 'Secret dish', price: 1, available: true, stock_count: 0, option_groups: [] },
  ],
}

function fakeClient({ profile = VIEWER, readOnly = true, signedIn = true } = {}) {
  const query = rows => {
    const chain = new Proxy({}, {
      get(_, key) {
        if (key === 'then') return (resolve, reject) => Promise.resolve({ data: rows, error: null }).then(resolve, reject)
        if (key === 'maybeSingle') return async () => ({ data: profile, error: null })
        return () => chain
      },
    })
    return chain
  }
  return {
    auth: { getUser: async () => (signedIn ? { data: { user: { id: 'u1' } }, error: null } : { data: {}, error: new Error('bad token') }) },
    from: table => query(MENU[table] || []),
    rpc: async name => (name === 'agent_token_is_read_only' ? { data: readOnly, error: null } : { data: null, error: new Error(name) }),
  }
}

const EXPENSES = expensesTable([
  { entry_type: 'expense', category: 'rent', amount: 700, expense_date: '2026-12-01', payment_method: 'card' },
  { entry_type: 'expense', category: 'salary_waiter', amount: 500, expense_date: '2026-12-02', vendor: 'Waiter Name' },
])

function mcp(client = fakeClient(), load = async () => ({ table: EXPENSES, period: { from: '2026-12-01', to: '2026-12-02' } })) {
  return createZarMcp({
    env: { SUPABASE_URL: 'https://ref.supabase.co' },
    createUserClient: () => client,
    createLoader: () => ({ load }),
    register: async () => {},
  })
}

function request(method, params, bearer = AGENT_TOKEN) {
  return new Request('http://admin.zarkebab.uz/api/assistant?mcp=server', {
    method: 'POST',
    headers: {
      host: 'admin.zarkebab.uz',
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2025-06-18',
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
}

async function rpc(server, method, params) {
  const response = await server.handle(request(method, params))
  assert.equal(response.status, 200)
  const text = await response.text()
  const line = text.split('\n').find(row => row.startsWith('data: {'))
  return JSON.parse(line ? line.slice(6) : text).result
}

const callTool = (server, name, args = {}) => rpc(server, 'tools/call', { name, arguments: args })

test('an agent without a token is sent to the sign-in server', async () => {
  const response = await mcp().handle(request('tools/list', {}, ''))
  assert.equal(response.status, 401)
  assert.match(response.headers.get('www-authenticate'), /resource_metadata="https:\/\/admin\.zarkebab\.uz\/\.well-known\/oauth-protected-resource\/api\/mcp"/)
  assert.equal((await mcp(fakeClient({ signedIn: false })).handle(request('tools/list', {}))).status, 401)

  const metadata = await (await mcp().handle(new Request('http://admin.zarkebab.uz/x', { headers: { host: 'admin.zarkebab.uz' } }), 'metadata')).json()
  assert.equal(metadata.resource, 'https://admin.zarkebab.uz/api/mcp')
  assert.deepEqual(metadata.authorization_servers, ['https://ref.supabase.co/auth/v1'])
  const spoofed = await (await mcp().handle(new Request('http://evil.test/x', { headers: { host: 'evil.test' } }), 'metadata')).json()
  assert.equal(spoofed.resource, 'https://admin.zarkebab.uz/api/mcp')
})

test('only an OAuth token of an active Viewer with the assistant feature is served, and only behind 319', async () => {
  const status = async (client, bearer) => (await mcp(client).handle(request('tools/list', {}, bearer))).status
  assert.equal(await status(fakeClient()), 200)
  assert.equal(await status(fakeClient(), token({ sub: 'u1' })), 403)
  assert.equal(await status(fakeClient({ profile: { ...VIEWER, role: 'owner', feature_access: null } })), 403)
  assert.equal(await status(fakeClient({ profile: { ...VIEWER, role: 'admin' } })), 403)
  assert.equal(await status(fakeClient({ profile: { ...VIEWER, status: 'disabled' } })), 403)
  assert.equal(await status(fakeClient({ profile: { ...VIEWER, feature_access: ['reports'] } })), 403)
  assert.equal(await status(fakeClient({ readOnly: false })), 403)
})

test('an agent completes the handshake and sees only read-only tools for its features', async () => {
  const hello = await rpc(mcp(), 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } })
  assert.equal(hello.serverInfo.name, 'zar-kebab-pos')

  const { tools } = await rpc(mcp(), 'tools/list', {})
  assert.deepEqual(tools.map(tool => tool.name).sort(), ['get_data', 'get_menu', 'get_stock'])
  for (const tool of tools) assert.equal(tool.annotations.readOnlyHint, true)
  assert.deepEqual(tools.find(tool => tool.name === 'get_data').inputSchema.properties.dataset.enum,
    ['summary', 'daily', 'monthly', 'categories', 'expenses', 'dish_sales'])

  const limited = await rpc(mcp(fakeClient({ profile: { ...VIEWER, feature_access: ['assistant', 'reports'] } })), 'tools/list', {})
  assert.deepEqual(limited.tools.find(tool => tool.name === 'get_data').inputSchema.properties.dataset.enum, ['dish_sales'])
})

test('expenses leave out individual salary rows', async () => {
  const text = (await callTool(mcp(), 'get_data', { dataset: 'expenses' })).content[0].text
  const result = JSON.parse(text)
  assert.equal(result.rowCount, 1)
  assert.equal(result.rows[0].category, 'rent')
  assert.doesNotMatch(text, /Waiter Name|salary_waiter/)
})

test('salary categories become one total', () => {
  const { rows } = withoutSalaryDetail({ dataset: 'categories', columns: [], rows: [
    { category: 'salary_manager', amount: 500, sharePct: 50, count: 1 },
    { category: 'rent', amount: 400, sharePct: 40, count: 1 },
    { category: 'salary_waiter', amount: 100, sharePct: 10, count: 2 },
  ] })
  assert.deepEqual(rows, [
    { category: 'salaries', amount: 600, sharePct: 60, count: null },
    { category: 'rent', amount: 400, sharePct: 40, count: 1 },
  ])
})

test('the merged salary row is named Salaries, not Other', async () => {
  const table = { dataset: 'categories', columns: [{ key: 'category', type: 'text' }], rows: [{ category: 'salary_waiter', amount: 100, sharePct: 100, count: 1 }] }
  const server = mcp(fakeClient(), async () => ({ table, period: null }))
  for (const [lang, label] of [['uz', 'Maoshlar'], ['ru', 'Зарплаты'], ['en', 'Salaries']]) {
    const result = JSON.parse((await callTool(server, 'get_data', { dataset: 'categories', lang })).content[0].text)
    assert.deepEqual(result.labels.category, { salaries: label })
  }
})

test('a changed gateway secret is registered again once, then refused', async () => {
  const refusal = Object.assign(new Error('Agents may only connect through the MCP server'), { code: '42501' })
  const serverThatAccepts = needed => {
    let registrations = 0
    const client = fakeClient()
    const server = createZarMcp({
      env: {},
      register: async () => { registrations += 1 },
      createUserClient: () => ({ ...client, auth: { getUser: async () => { if (registrations < needed) throw refusal; return client.auth.getUser() } } }),
    })
    return { server, count: () => registrations }
  }
  const recovers = serverThatAccepts(2)
  assert.equal((await recovers.server.handle(request('tools/list', {}))).status, 200)
  assert.equal(recovers.count(), 2)
  const never = serverThatAccepts(99)
  assert.equal((await never.server.handle(request('tools/list', {}))).status, 403)
  assert.equal(never.count(), 2)
})

test('the assistant chat refuses agent tokens', async () => {
  const chat = createZarAssistant({ env: {}, createUserClient: () => fakeClient(), quotaStore: { load: async () => null, record: async () => {} } })
  const ask = bearer => chat.handle(new Request('http://localhost/api/assistant', { headers: { authorization: `Bearer ${bearer}` } }))
  assert.equal((await ask(AGENT_TOKEN)).status, 403)
  assert.notEqual((await ask(token({ sub: 'u1' }))).status, 403)
})

test('menu and stock carry no costs or hidden dishes', async () => {
  const menuText = (await callTool(mcp(), 'get_menu')).content[0].text
  const { dishes } = JSON.parse(menuText)
  assert.deepEqual(dishes.map(dish => [dish.dish, dish.price, dish.available]), [['Beef kebab', 30000, true], ['Cola', 9000, false]])
  assert.doesNotMatch(menuText, /12345|Secret dish/)

  const { products } = JSON.parse((await callTool(mcp(), 'get_stock')).content[0].text)
  assert.deepEqual(products, [{ category: 'Kebabs', product: 'Cola', inStock: 7 }])
})

test('a failed load tells the agent nothing internal', async t => {
  t.mock.method(console, 'error', () => {})
  const result = await callTool(mcp(fakeClient(), async () => { throw new Error('relation secret_table') }), 'get_data', { dataset: 'summary' })
  assert.equal(result.isError, true)
  assert.doesNotMatch(result.content[0].text, /secret_table/)
})

test('319 makes every request with an agent token read-only and leaves app sessions alone', async () => {
  const db = new PGlite()
  await db.exec(`
    create role anon; create role authenticated; create role service_role; create role authenticator;
    create table public.notes (id int);
    grant select, insert on public.notes to authenticated;
    ${['expenses', 'orders', 'order_items', 'loyalty_cards', 'loyalty_transactions', 'profiles'].map(table => `
      create table public.${table} (id int); insert into public.${table} values (1);
      alter table public.${table} enable row level security; grant select on public.${table} to authenticated;
      create policy staff_read on public.${table} for select to authenticated using (true);`).join('')}
    create function public.definer_write() returns void language sql security definer as 'insert into public.notes values (2)';
  `)
  const sql = read('migrations/319_agent_tokens_read_only.sql')
  await db.exec(sql)
  await db.exec(sql)
  const { rows } = await db.query("select unnest(setconfig) as setting from pg_db_role_setting")
  assert.deepEqual(rows, [{ setting: 'pgrst.db_pre_request=public.restrict_agent_tokens' }])

  const secret = gatewaySecret({ SUPABASE_SERVICE_ROLE_KEY: 'service-key' })
  const hash = createHash('sha256').update(secret).digest('hex')
  await db.exec(`set role service_role; select public.register_agent_gateway('${'0'.repeat(64)}'); select public.register_agent_gateway('${hash}'); reset role`)
  await assert.rejects(db.transaction(async tx => {
    await tx.exec('set local role authenticated')
    await tx.query('select public.register_agent_gateway($1)', [hash])
  }), /permission denied/)

  // What PostgREST does for one request.
  const asRequest = (claims, statement, headers = JSON.stringify({ 'x-agent-gateway': secret })) => db.transaction(async tx => {
    await tx.exec('set local role authenticated')
    await tx.query("select set_config('request.jwt.claims', $1, true)", [claims])
    await tx.query("select set_config('request.headers', $1, true)", [headers])
    await tx.query('select public.restrict_agent_tokens()')
    return (await tx.query(statement)).rows
  })
  const agent = JSON.stringify({ role: 'authenticated', client_id: 'chatgpt' })
  const app = JSON.stringify({ role: 'authenticated' })

  assert.deepEqual(await asRequest(agent, 'select public.agent_token_is_read_only() as ok'), [{ ok: true }])
  assert.deepEqual(await asRequest(app, 'select public.agent_token_is_read_only() as ok'), [{ ok: false }])
  await assert.rejects(asRequest(agent, 'insert into public.notes values (1)'), /read-only transaction/)
  await assert.rejects(asRequest(agent, 'select public.definer_write()'), /read-only transaction/)
  await assert.rejects(asRequest(agent, "select set_config('transaction_read_only', 'off', true)"), /read-write mode/)
  for (const headers of ['', '{}', '{"x-agent-gateway":""}', '{"x-agent-gateway":"guess"}']) {
    await assert.rejects(asRequest(agent, 'select * from public.notes', headers), /only connect through the MCP server/)
  }
  await asRequest(app, 'insert into public.notes values (1)', '')

  // Realtime: RLS only, no pre-request function and no gateway header.
  const overRealtime = (claims, table) => db.transaction(async tx => {
    await tx.exec('set local role authenticated')
    await tx.query("select set_config('request.jwt.claims', $1, true)", [claims])
    return (await tx.query(`select * from public.${table}`)).rows.length
  })
  for (const table of ['expenses', 'orders', 'order_items', 'loyalty_cards', 'loyalty_transactions', 'profiles']) {
    assert.equal(await overRealtime(agent, table), 0, table)
    assert.equal(await overRealtime(app, table), 1, table)
    assert.equal((await asRequest(agent, `select * from public.${table}`)).length, 1, table)
  }
  await asRequest('', 'insert into public.notes values (3)')
  assert.equal((await db.query('select count(*)::int as n from public.notes')).rows[0].n, 2)

  await db.exec("alter role authenticator set pgrst.db_pre_request = 'public.other'")
  await assert.rejects(db.exec(sql), /combine it with 319/)
  await db.close()
})

test('the consent page accepts the same accounts and the routes reach the shared function', () => {
  assert.equal(canConnectAgent(VIEWER), true)
  assert.equal(canConnectAgent({ ...VIEWER, role: 'owner' }), false)
  assert.equal(canConnectAgent({ ...VIEWER, status: 'pending' }), false)
  assert.equal(canConnectAgent(null), false)
  assert.equal(signOutScope(VIEWER), 'local')
  assert.equal(signOutScope({ ...VIEWER, role: 'owner' }), 'global')
  assert.equal(signOutScope(null), 'global')
  assert.equal(redirectHost('https://chatgpt.com/connector/oauth/1'), 'chatgpt.com')
  assert.equal(redirectHost('http://localhost:3118/callback'), 'localhost:3118')
  assert.equal(redirectHost('nonsense'), 'nonsense')

  const { rewrites } = JSON.parse(read('vercel.json'))
  assert.equal(rewrites.find(rule => rule.source === '/api/mcp').destination, '/api/assistant?mcp=server')
  assert.equal(rewrites.find(rule => rule.source === '/.well-known/oauth-protected-resource/:path*').destination, '/api/assistant?mcp=metadata')
  assert.match(read('src/App.jsx'), /path="\/oauth\/consent"/)
})
