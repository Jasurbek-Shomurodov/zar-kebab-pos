import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ExcelJS from 'exceljs'
import { earnedIncomeBreakdown, summarizeEarnedIncome } from '../src/lib/expenses.js'
import { loadEarnedIncome } from '../src/lib/earnedIncomeData.js'
import { buildMonthGlance } from '../src/lib/dashboardInsights.js'
import { dailyTable } from '../src/lib/assistant/datasets.js'
import { createDatasetLoader } from '../api/assistant/_lib/loaders.js'
import { getDailyCloseout } from '../src/lib/closeout.js'
import { buildDailyReceiptRows, createPeriodReportWorkbook } from '../src/lib/periodReportExport.js'

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const entries = [
  { id: '1', entry_type: 'income', category: 'catering_income', payment_method: 'cash', amount: 5000, expense_date: '2026-10-01' },
  { id: '2', entry_type: 'income', category: 'uzum_income', payment_method: 'card', amount: 200, expense_date: '2026-10-02' },
  { id: '3', entry_type: 'income', category: 'investor_support', payment_method: 'cash', amount: 9000, expense_date: '2026-10-01' },
  { id: '4', entry_type: 'expense', category: 'rent', payment_method: 'cash', amount: 300, expense_date: '2026-10-01' },
]

test('earned income holds Uzum, Yandex and catering, never investor support or expenses', () => {
  const summary = summarizeEarnedIncome(entries)
  assert.equal(summary.total, 5200)
  assert.deepEqual(summary.byMethod, { cash: 5000, card: 200 })
  assert.equal(earnedIncomeBreakdown(summary, 'en', String), 'Catering: 5000 · Uzum: 200')
  assert.equal(summarizeEarnedIncome(null).total, 0)
})

function client(result) {
  const calls = []
  const query = new Proxy({}, { get: (_, name) => (...args) => {
    calls.push([name, ...args])
    return name === 'range' ? Promise.resolve(result) : query
  } })
  return { calls, from: table => { calls.push(['from', table]); return query } }
}

test('the loader reads only income rows in the range and fails loudly', async () => {
  const db = client({ data: entries.slice(0, 3), error: null })
  const earned = await loadEarnedIncome('2026-10-01', '2026-10-02', { dbClient: db })
  assert.equal(earned.total, 5200)
  assert.deepEqual(earned.byDate, { '2026-10-01': 5000, '2026-10-02': 200 })
  assert.ok(db.calls.some(call => call.join() === 'eq,entry_type,income'))
  assert.ok(db.calls.some(call => call.join() === 'gte,expense_date,2026-10-01'))
  assert.ok(db.calls.some(call => call.join() === 'lte,expense_date,2026-10-02'))
  await assert.rejects(loadEarnedIncome('2026-10-01', '2026-10-02', { dbClient: client({ data: null, error: new Error('down') }) }), /down/)
})

test('the month so far adds it to what is left, not to sales, average or forecast', () => {
  const input = { dailyRows: [{ date: '2026-11-01', cafe_income: 1000 }], spending: { categories: [{ key: 'rent', current: 400, previous: 0 }] }, today: '2026-11-02' }
  const without = buildMonthGlance(input)
  const withIncome = buildMonthGlance({ ...input, otherIncome: 5000 })
  assert.equal(without.left, 600)
  assert.equal(withIncome.left, 5600)
  assert.equal(withIncome.totalIncome, 6000)
  for (const key of ['incomeToDate', 'averageDaily', 'forecast', 'bestDay']) assert.deepEqual(withIncome[key], without[key])
})

test('the assistant daily table shows it as its own column and counts it in left', async () => {
  const day = { date: '2026-10-01', total: 300, salaries: 0, bazaar: 0, meals: 0, other: 300 }
  assert.equal(dailyTable([day], new Map()).rows[0].left, -300)
  const dbClient = { rpc: async name => (name === 'get_accounting_daily_cafe_income'
    ? { data: [{ date: '2026-10-01', cafe_income: 1000, order_count: 4, cost_total: 200 }], error: null }
    : { data: { expenses: entries }, error: null }) }
  const { table } = await createDatasetLoader({ dbClient, today: '2026-10-15' }).load({ dataset: 'daily', from: '2026-10-01', to: '2026-10-01' })
  assert.deepEqual([table.rows[0].cafeIncome, table.rows[0].orderCount, table.rows[0].otherIncome, table.rows[0].left], [1000, 4, 5000, 5700])
})

test('the Reports Excel lists it above expenses only when there is some', () => {
  const lines = expenses => {
    const closeout = getDailyCloseout([], '2026-10-01', '2026-10-01')
    const sheet = createPeriodReportWorkbook(ExcelJS, {
      lang: 'en', periodLabel: '1 October 2026', filterLabel: '', revenue: 0, orders: 0, averageOrder: 0, priceModes: [], closeout,
      daily: buildDailyReceiptRows([], '2026-10-01', '2026-10-01'),
      expenses: { total: 300, employeeMeals: 0, net: 4700, leftByMethod: { cash: 4700, card: 0, terminal: 0 }, rows: [], ...expenses },
    }).getWorksheet('Overview')
    const rows = []
    sheet.eachRow(row => rows.push([row.getCell(1).value, row.getCell(2).value, row.getCell(4).value]))
    return rows.filter(row => row[0] === 'Other income')
  }
  assert.deepEqual(lines({ otherIncome: 5000, otherIncomeNote: 'Catering: 5000' }), [['Other income', 5000, 'Catering: 5000']])
  assert.deepEqual(lines({}), [])
})

test('Reports and the Dashboard count it in profit and keep sales as POS orders', () => {
  const reports = read('src/pages/Reports.jsx')
  assert.match(reports, /const cashflowLeft = kpiRevenue - expenseSummary\.total \+ earnedIncome\.total/)
  assert.match(reports, /kpiRevenue \/ kpiOrders/)
  const dashboard = read('src/pages/AdminDashboard.jsx')
  assert.match(dashboard, /todayNetProfit: currentTotalProfit/)
  assert.match(dashboard, /const currentTotalProfit = currentNetProfit \+ todayOtherIncome/)
  assert.match(dashboard, /canViewPage\([^\n]*'expenses'\)/)
  // A failed read says so with a retry instead of quietly showing a lower profit.
  assert.match(dashboard, /earned\.status === 'error' && \([\s\S]{0,200}l\.otherIncomeFailed[\s\S]{0,120}setEarnedRetry/)
  assert.match(read('src/components/MonthGlancePanel.jsx'), /loadEarnedIncome\(/)
})
