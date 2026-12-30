import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { createHash } from 'node:crypto'
import { createZarAssistant } from '../api/assistant/_lib/assistant.js'
import { createZarMcp, gatewaySecret, withoutSalaryDetail } from '../api/assistant/_lib/mcp.js'
import { createAgentLimits } from '../api/assistant/_lib/agentLimits.js'
import { loadSalaries } from '../api/assistant/_lib/payrollData.js'
import { loadOpenTables } from '../api/assistant/_lib/pageData.js'
import { FEATURE_KEYS } from '../src/lib/permissions.js'
import { expensesTable } from '../src/lib/assistant/datasets.js'
import { getBearerToken } from '../api/telegram/_lib/http.js'
import { requireAdminRole, requireMenuEditAccess } from '../api/menu-image/_lib/auth.js'
import { canConnectAgent, isKnownAgentAddress, redirectHost } from '../src/lib/agentAccess.js'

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

function fakeClient({ profile = VIEWER, readOnly = true, signedIn = true, reports = {}, tables = {} } = {}) {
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
    from: table => query(tables[table] || MENU[table] || []),
    rpc: async name => (name === 'agent_token_is_read_only' ? { data: readOnly, error: null }
      : name in reports ? { data: reports[name], error: null } : { data: null, error: new Error(name) }),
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

test('only an OAuth token of an active staff account is served, and only behind 319', async () => {
  const status = async (client, bearer) => (await mcp(client).handle(request('tools/list', {}, bearer))).status
  assert.equal(await status(fakeClient()), 200)
  assert.equal(await status(fakeClient(), token({ sub: 'u1' })), 403)
  assert.equal(await status(fakeClient({ profile: { ...VIEWER, role: 'owner', feature_access: null } })), 200)
  assert.equal(await status(fakeClient({ profile: { ...VIEWER, role: 'admin' } })), 200)
  assert.equal(await status(fakeClient({ profile: { ...VIEWER, role: 'customer', feature_access: null } })), 403)
  assert.equal(await status(fakeClient({ profile: { ...VIEWER, status: 'disabled' } })), 403)
  assert.equal(await status(fakeClient({ profile: { ...VIEWER, feature_access: ['reports'] } })), 200)
  assert.equal(await status(fakeClient({ profile: { ...VIEWER, role: 'guest', feature_access: ['reports'] } })), 403)
  assert.equal(await status(fakeClient({ readOnly: false })), 403)
})

test('an agent completes the handshake and sees only read-only tools for its features', async () => {
  const hello = await rpc(mcp(), 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } })
  assert.equal(hello.serverInfo.name, 'zar-kebab-pos')

  const { tools } = await rpc(mcp(), 'tools/list', {})
  assert.deepEqual(tools.map(tool => tool.name).sort(), ['get_data', 'get_financial_analysis', 'get_menu', 'get_paid_orders', 'get_salaries', 'get_sales_report', 'get_stock'])
  for (const tool of tools) assert.equal(tool.annotations.readOnlyHint, true)
  assert.deepEqual(tools.find(tool => tool.name === 'get_data').inputSchema.properties.dataset.enum,
    ['summary', 'daily', 'monthly', 'categories', 'expenses', 'dish_sales'])

  const limited = await rpc(mcp(fakeClient({ profile: { ...VIEWER, feature_access: ['assistant', 'reports'] } })), 'tools/list', {})
  assert.deepEqual(limited.tools.find(tool => tool.name === 'get_data').inputSchema.properties.dataset.enum, ['dish_sales'])
  assert.equal(limited.tools.some(tool => tool.name === 'get_financial_analysis'), false)
  assert.equal(limited.tools.some(tool => tool.name === 'get_salaries'), false)
})

test('expenses leave out individual salary rows', async () => {
  const text = (await callTool(mcp(), 'get_data', { dataset: 'expenses' })).content[0].text
  const result = JSON.parse(text)
  assert.equal(result.rowCount, 1)
  assert.equal(result.rows[0].category, 'rent')
  assert.doesNotMatch(text, /Waiter Name|salary_waiter/)
})

test('an agent gets exactly the pages of its account in Team access', async () => {
  const always = ['get_menu', 'get_stock']
  const byPage = {
    dashboard: ['get_open_tables', 'get_paid_orders'],
    tables: ['get_open_tables'],
    menu: [],
    off_premise_orders: [],
    cashier: ['get_open_tables', 'get_paid_orders'],
    loyalty: ['get_loyalty_cards'],
    expenses: ['get_data', 'get_salaries'],
    financial_analysis: [], // needs Accounting too
    bazaar: ['add_bazaar_purchase', 'get_bazaar_purchases'],
    ingredients: ['get_ingredients'],
    inventory: ['get_inventory'],
    tech_cards: ['get_tech_cards'],
    team: ['get_team'],
    reports: ['get_data', 'get_paid_orders', 'get_sales_report'],
    assistant: [],
    audit: ['get_audit_log'],
    settings: ['get_settings'],
    delete_paid_orders: [],
  }
  assert.deepEqual(Object.keys(byPage), FEATURE_KEYS, 'a new Team permission needs a decision about agents')
  const names = async (role, access) => (await rpc(mcp(fakeClient({ profile: { ...VIEWER, role, feature_access: access } })), 'tools/list', {}))
    .tools.map(tool => tool.name).sort()
  for (const [key, tools] of Object.entries(byPage)) {
    assert.deepEqual(await names('admin', [key]), [...always, ...tools].sort(), key)
  }
  assert.deepEqual(await names('viewer', ['bazaar']), [...always, 'get_bazaar_purchases'].sort(), 'only owners and admins enter purchases')
  assert.deepEqual(await names('viewer', ['audit']), always, 'the database gives the audit log to owners and admins only')
})

const PAYROLL = {
  employee_salary_profiles: [
    { id: 's1', employee_name: 'Ali', job_function: 'waiter', joined_at: '2026-12-01', is_active: true },
    { id: 's2', employee_name: 'Vali', job_function: 'cook', joined_at: '2026-12-01', is_active: true },
    { id: 's3', employee_name: 'Gone', job_function: 'cook', joined_at: '2026-01-01', ended_at: '2026-01-02', is_active: false, deleted_at: '2026-01-03' },
  ],
  employee_salary_rates: [
    { id: 'r1', salary_profile_id: 's1', effective_from: '2026-12-01', amount: 100, daily_amount: 100, rate_unit: 'daily' },
    { id: 'r2', salary_profile_id: 's2', effective_from: '2026-12-01', amount: 200, daily_amount: 200, rate_unit: 'daily' },
  ],
  employee_salary_payments: [
    { id: 'p1', salary_profile_id: 's1', amount: 300, paid_date: '2026-12-02', payment_method: 'cash', payment_kind: 'salary', note: 'First' },
    { id: 'p2', salary_profile_id: 's1', amount: 200, paid_date: '2026-12-04', payment_method: 'cash', payment_kind: 'advance' },
    { id: 'p3', salary_profile_id: 's2', amount: 900, paid_date: '2026-12-04', payment_method: 'cash', payment_kind: 'salary' },
    { id: 'p4', salary_profile_id: 's1', amount: 40, paid_date: '2026-12-05', payment_method: 'salary', payment_kind: 'salary' },
  ],
  employee_salary_bonuses: [{ id: 'b1', salary_profile_id: 's2', amount: 70, bonus_date: '2026-12-04', accrues_to_salary: true }],
  employee_salary_fines: [{ id: 'f1', salary_profile_id: 's1', amount: 30, fine_date: '2026-12-03', reason: 'Late' }],
  employee_salary_absences: [{ id: 'a1', salary_profile_id: 's1', absence_date: '2026-12-02' }],
}

const payrollClient = () => fakeClient({
  tables: PAYROLL,
  reports: { get_reports_accounting: {
    expenses: [
      { id: 'e1', entry_type: 'expense', category: 'salary_one_time', amount: 50, expense_date: '2026-12-03', vendor: 'Helper', description: 'One day' },
      { id: 'e2', entry_type: 'expense', category: 'rent', amount: 700, expense_date: '2026-12-01' },
    ],
    employee_meals: [],
    salary: { profiles: PAYROLL.employee_salary_profiles, payments: PAYROLL.employee_salary_payments, bonuses: PAYROLL.employee_salary_bonuses, team: [] },
  } },
})

test('salaries per worker add up to Accounting and use the Salaries page balance', async () => {
  const loaded = await loadSalaries(payrollClient(), { from: '2026-12-01', to: '2026-12-05', today: '2026-12-05' })
  assert.equal(loaded.totalPaid, 1490)
  assert.deepEqual(loaded.workers.map(row => row.worker), ['Vali', 'Ali'])
  assert.deepEqual(loaded.workers[1], {
    worker: 'Ali', job: 'waiter', status: 'active', paid: 540, advances: 200, ordersFromSalary: 40, payments: 3,
    basePay: 400, bonuses: 0, fines: 30, absentDays: 1,
    rateToday: { amount: 100, per: 'day', since: '2026-12-01' }, balanceToday: 400 - 30 - 540,
  })
  assert.equal(loaded.workers[0].balanceToday, 5 * 200 + 70 - 900)
  assert.deepEqual(loaded.oneTimePayments, [{ date: '2026-12-03', name: 'Helper', description: 'One day', amount: 50 }])

  const { workers: [ali], ...rest } = await loadSalaries(payrollClient(), { from: '2026-12-01', to: '2026-12-05', worker: 'ali', today: '2026-12-05' })
  assert.deepEqual(Object.keys(rest), ['period'])
  assert.deepEqual(ali.history.map(row => `${row.date} ${row.type} ${row.amount}`).sort(), [
    '2026-12-02 absence 0', '2026-12-02 payment 300', '2026-12-03 fine 30', '2026-12-04 advance 200', '2026-12-05 payment 40',
  ])
  await assert.rejects(loadSalaries(payrollClient(), { worker: 'nobody', today: '2026-12-05' }), /No worker has that name/)
})

test('a staff email saved in place of a name is not sent', async () => {
  const client = fakeClient({ tables: {
    orders: [{ id: 'o1', table_id: 't1', waiter_name: 'staff@example.test', opened_by_name: 'Ali', items: [] }, { id: 'o2', opened_by_name: 'staff@example.test', items: [] }],
    restaurant_tables: [{ id: 't1', name: 'Stol 1' }, { id: 't2', name: 'Stol 2' }],
  } })
  const { openOrders, tables } = await loadOpenTables(client)
  assert.deepEqual(openOrders.map(order => order.waiter), ['Ali', null])
  assert.deepEqual(tables.map(table => table.hasOpenOrder), [true, false])
})

test('page readers never ask for contact details, card tokens or order notes', () => {
  const source = read('api/assistant/_lib/pageData.js')
  const selects = [...source.matchAll(/\.select\(\s*(['`])([\s\S]*?)\1/g)].map(match => match[2]).join('\n')
    + source.match(/ORDER_COLUMNS = '([^']+)'/)[1]
  assert.doesNotMatch(selects, /phone|public_token|telegram|customer_id|reservation_notes/)
  assert.doesNotMatch(source.match(/ORDER_COLUMNS = '([^']+)'/)[1], /notes/)
  assert.equal([...selects.matchAll(/\bemail\b/g)].length, 1, 'the email only tells which accounts always have every page')
  assert.doesNotMatch(source, /email: |phone: /)
})

test('the sales report carries the Reports breakdowns', async () => {
  const client = fakeClient({ reports: {
    get_reports_overview: {
      kpi: { revenue: 900, loyalty: 10, orders: 3 }, cashback: 5, cancelled_count: 1,
      payment_methods: [{ method: 'cash', revenue: 900, rows_count: 3 }],
      order_types: [{ type: 'dine_in', orders: 3, revenue: 900, items: 7 }],
      price_modes: [{ mode: 'tourist', orders: 1, revenue: 400 }],
      hourly: [{ hour: 13, revenue: 900, orders: 3 }],
      waiters: [{ name: 'Ali', revenue: 900, orders: 3, items: 7 }, { name: 'staff@example.test', revenue: 5, orders: 1, items: 1 }],
    },
    get_reports_item_sales: { by_category: [{ category_id: 'c1', revenue: 800, qty: 7 }, { category_id: null, revenue: 20, qty: 1 }] },
  } })
  const report = JSON.parse((await callTool(mcp(client), 'get_sales_report', { from: '2026-12-01', to: '2026-12-02' })).content[0].text)
  assert.deepEqual(report.period, { from: '2026-12-01', to: '2026-12-02' })
  assert.deepEqual(report.totals, { revenue: 900, orders: 3, paidWithLoyalty: 10, cashbackIssued: 5, cancelledOrders: 1 })
  assert.deepEqual(report.byHour, [{ hour: 13, revenue: 900, orders: 3 }])
  assert.deepEqual(report.byWaiter, [{ waiter: 'Ali', revenue: 900, orders: 3, items: 7 }, { waiter: 'Unknown', revenue: 5, orders: 1, items: 1 }])
  assert.deepEqual(report.byMenuCategory, [
    { category: 'Kebabs', itemRevenue: 800, quantity: 7 }, { category: 'Uncategorized', itemRevenue: 20, quantity: 1 },
  ])
  const badDates = await callTool(mcp(client), 'get_sales_report', { from: '2026-02-31' })
  assert.equal(badDates.isError, true)
  assert.match(badDates.content[0].text, /real YYYY-MM-DD/)
})

test('financial analysis merges salaries and names what it could not read', async t => {
  t.mock.method(console, 'error', () => {})
  const client = fakeClient({ reports: {
    get_accounting_all_time_balance: { balance: 1234 },
    get_accounting_monthly_breakdown: {
      spending: [['salaries', 500], ['salary_one_time', 50], ['rent', 300]]
        .map(([category, amount]) => ({ month_start: '2026-12-01', category, amount })),
      income: [{ month_start: '2026-12-01', order_type: 'dine_in', price_mode: 'tourist', order_count: 2, amount: 700 }],
    },
    get_monthly_expense_plans: { month_start: '2026-12-01', plans: [{ category: 'charcoal', planned_amount: 90 }, { category: 'salary_one_time', planned_amount: 77 }] },
  } })
  const text = (await callTool(mcp(client), 'get_financial_analysis')).content[0].text
  const result = JSON.parse(text)
  assert.equal(result.allTimeBalance, 1234)
  assert.deepEqual(result.monthlySpending, [{ month: '2026-12', categories: { salaries: 550, rent: 300 } }])
  assert.deepEqual(result.monthlyOrderIncome, [{ month: '2026-12', orderType: 'dine_in', priceMode: 'tourist', orders: 2, amount: 700 }])
  assert.deepEqual(result.expensePlanThisMonth, [{ category: 'charcoal', planned: 90 }])
  assert.equal(result.otherDebts, null)
  assert.equal(result.breakEven, null)
  assert.deepEqual(result.unavailable.sort(), ['breakEven', 'otherDebts', 'ownerProfit'])
  assert.doesNotMatch(text, /salary_one_time/)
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

// These endpoints act with the service role, so 319 does not limit them: an owner's
// agent could otherwise delete users or upload photos.
test('every other endpoint treats an agent token as no sign-in', async () => {
  const req = bearer => ({ headers: { authorization: `Bearer ${bearer}` } })
  assert.equal(getBearerToken(req(AGENT_TOKEN)), '')
  assert.equal(getBearerToken(req(token({ sub: 'u1' }))), token({ sub: 'u1' }))
  assert.equal(getBearerToken(req('cron-secret')), 'cron-secret')
  for (const check of [requireAdminRole, requireMenuEditAccess]) {
    await assert.rejects(check(req(AGENT_TOKEN)), error => error.status === 401)
  }
  const readers = readdirSync(new URL('../api', import.meta.url), { recursive: true })
    .filter(file => file.endsWith('.js') && /headers\.authorization|headers\[.authorization|headers\.get\(.authorization/i.test(read(`api/${file}`)))
  assert.deepEqual(readers.sort(), ['assistant/_lib/assistant.js', 'telegram/_lib/http.js'])
})

test('an approval can only be sent to Claude, ChatGPT or this computer', () => {
  for (const uri of ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback',
    'https://chatgpt.com/connector_platform_oauth_redirect', 'https://chatgpt.com/connector/oauth/abc_1', 'http://localhost:3118/callback', 'http://127.0.0.1:5000/cb',
    'https://claude.ai/api/mcp/auth_callback?code=a&state=b', 'https://chatgpt.com/connector/oauth/abc_1?code=a', 'http://localhost:3118/callback?code=a']) {
    assert.equal(isKnownAgentAddress(uri), true, uri)
  }
  for (const uri of ['https://evil.test/api/mcp/auth_callback', 'https://claude.ai.evil.test/api/mcp/auth_callback', 'https://claude.ai@evil.test/api/mcp/auth_callback',
    'https://evil.test/cb?next=https://claude.ai/api/mcp/auth_callback', 'https://evil.test/#https://claude.ai/api/mcp/auth_callback', 'https://chatgpt.com/other', 'http://localhost.evil.test/cb', 'http://localhost@evil.test/cb', 'javascript:alert(1)', '', undefined]) {
    assert.equal(isKnownAgentAddress(uri), false, String(uri))
  }
  // Supabase remembers an approval per agent, not per address, so the automatic
  // way back after an earlier approval has to pass the same check.
  const page = read('src/pages/AgentAccess.jsx')
  assert.match(page, /disabled=\{Boolean\(busy\) \|\| !known\}/)
  assert.match(page, /if \(data\?\.redirect_url\) returnToAgent\(data\.redirect_url\)/)
  assert.match(page, /if \(action === 'approve'\) returnToAgent\(data\.redirect_url\)/)
  assert.match(page, /if \(isKnownAgentAddress\(url\)\) window\.location\.assign\(url\)/)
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
    ${['expenses', 'orders', 'order_items', 'loyalty_cards', 'loyalty_transactions', 'profiles', 'restaurant_tables'].map(table => `
      create table public.${table} (id int); insert into public.${table} values (1);
      alter table public.${table} enable row level security; grant select on public.${table} to authenticated;
      create policy staff_read on public.${table} for select to authenticated using (true);`).join('')}
    create function public.definer_write() returns void language sql security definer as 'insert into public.notes values (2)';
  `)
  const sql = read('migrations/319_agent_tokens_read_only.sql')
  await db.exec(sql)
  await db.exec(sql)
  await db.exec(read('migrations/324_agent_guard_restaurant_tables.sql'))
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
  for (const table of ['expenses', 'orders', 'order_items', 'loyalty_cards', 'loyalty_transactions', 'profiles', 'restaurant_tables']) {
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
  assert.equal(canConnectAgent({ ...VIEWER, role: 'owner', feature_access: null }), true)
  assert.equal(canConnectAgent({ ...VIEWER, feature_access: ['reports'] }), true)
  assert.equal(canConnectAgent({ ...VIEWER, role: 'customer', feature_access: null }), false)
  assert.equal(canConnectAgent({ ...VIEWER, status: 'pending' }), false)
  assert.equal(canConnectAgent(null), false)
  assert.equal(redirectHost('https://chatgpt.com/connector/oauth/1'), 'chatgpt.com')
  assert.equal(redirectHost('http://localhost:3118/callback'), 'localhost:3118')
  assert.equal(redirectHost('nonsense'), 'nonsense')

  const { rewrites } = JSON.parse(read('vercel.json'))
  assert.equal(rewrites.find(rule => rule.source === '/api/mcp').destination, '/api/assistant?mcp=server')
  assert.equal(rewrites.find(rule => rule.source === '/.well-known/oauth-protected-resource/:path*').destination, '/api/assistant?mcp=metadata')
  assert.match(read('src/App.jsx'), /path="\/oauth\/consent"/)
})

test('an agent cannot crowd out the POS: questions per minute and reads at a time are limited', async () => {
  let time = 0
  let running = 0
  let most = 0
  const limited = createAgentLimits({ perMinute: 5, concurrent: 2, now: () => time })
  const read = async () => {
    most = Math.max(most, ++running)
    await new Promise(resolve => setTimeout(resolve, 5))
    running -= 1
    return 'ok'
  }
  // A failed read gives its place back.
  await assert.rejects(limited('u1', async () => { throw new Error('db') }), /db/)
  assert.deepEqual(await Promise.all([1, 2, 3, 4].map(() => limited('u1', read))), ['ok', 'ok', 'ok', 'ok'])
  assert.equal(most, 2)
  await assert.rejects(limited('u1', read), /Too many questions/)
  assert.equal(await limited('u2', read), 'ok')
  time = 60_001
  assert.equal(await limited('u1', read), 'ok')

  const server = createZarMcp({
    env: { SUPABASE_URL: 'https://ref.supabase.co' }, createUserClient: () => fakeClient(), register: async () => {},
    createLoader: () => ({ load: async () => ({ table: EXPENSES, period: null }) }),
    limits: createAgentLimits({ perMinute: 1 }),
  })
  assert.notEqual((await callTool(server, 'get_data', { dataset: 'expenses' })).isError, true)
  const refused = await callTool(server, 'get_menu')
  assert.equal(refused.isError, true)
  assert.match(refused.content[0].text, /Too many questions/)
})

test('a client cannot hold a stream open, which would keep the function running', async () => {
  const version = '2026-07-28'
  const listen = new Request('http://admin.zarkebab.uz/api/assistant?mcp=server', {
    method: 'POST',
    headers: {
      host: 'admin.zarkebab.uz', 'content-type': 'application/json', accept: 'application/json, text/event-stream',
      'mcp-protocol-version': version, 'mcp-method': 'subscriptions/listen', authorization: `Bearer ${AGENT_TOKEN}`,
    },
    body: JSON.stringify({
      jsonrpc: '2.0', id: 1, method: 'subscriptions/listen',
      params: {
        notifications: { toolsListChanged: true },
        _meta: {
          'io.modelcontextprotocol/protocolVersion': version,
          'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1' },
          'io.modelcontextprotocol/clientCapabilities': {},
        },
      },
    }),
  })
  const response = await mcp().handle(listen)
  assert.doesNotMatch(response.headers.get('content-type') || '', /event-stream/)
  assert.match(await response.text(), /Subscription limit reached/)
})
