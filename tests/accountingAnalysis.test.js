import test from 'node:test'
import assert from 'node:assert/strict'
import { PGlite } from '@electric-sql/pglite'
import { readPageSource } from './helpers/sourceGuard.js'
import { readFileSync } from 'node:fs'
import {
  ANALYSIS_MAX_CATEGORIES,
  ANALYSIS_OTHER_COLOR,
  assignCategoryColors,
  buildAccountingIndicators,
  buildAccountingProfitAndLoss,
  buildAccountingSankey,
  buildAccountingTrend,
  buildTrendBuckets,
  getTrendIntervals,
  buildCategoryComparison,
  buildDailyIncome,
  buildDailySpending,
  buildRunningAverageIncome,
  buildDayMoneyFlow,
  buildGrowthOverview,
  buildLargestPayments,
  buildMonthlyProfitRows,
  buildPaybackSummary,
  buildBreakEvenSummary,
  buildInvestorOverview,
  buildPeriodTotals,
  buildMonthlyIncomeSources,
  buildMonthlySpending,
  incomeSourceOfOrder,
  getPercentChange,
  getPreviousAccountingPeriod,
  getAnalysisMonthPeriod,
  getPreviousAnalysisMonthPeriod,
  getTopExpenseCategories,
} from '../src/lib/accountingAnalysis.js'

test('previous period has the same length and ends before the selected period', () => {
  assert.deepEqual(getPreviousAccountingPeriod('2026-10-01', '2026-10-12'), { dateFrom: '2026-09-19', dateTo: '2026-09-30' })
  assert.deepEqual(getPreviousAccountingPeriod('2026-03-01', '2026-03-01'), { dateFrom: '2026-02-28', dateTo: '2026-02-28' })
})

test('long-tail categories fold into one Other slot with a neutral colour', () => {
  const byCategory = Object.fromEntries(Array.from({ length: 10 }, (_, index) => [`c${index}`, (index + 1) * 100]))
  const top = getTopExpenseCategories(byCategory)
  assert.equal(top.length, ANALYSIS_MAX_CATEGORIES)
  assert.equal(top[0].key, 'c9')
  const other = top.at(-1)
  assert.equal(other.isOther, true)
  assert.equal(other.amount, 100 + 200 + 300 + 400)
  assert.equal(top.reduce((sum, row) => sum + row.amount, 0), 5500)
  assert.equal(assignCategoryColors(top)[other.key], ANALYSIS_OTHER_COLOR)
})

test('sankey balances income and spending with a Left or reserves node', () => {
  const surplus = buildAccountingSankey({ cafeIncome: 1000, investorSupport: 200, categories: [{ key: 'rent', amount: 700 }] })
  assert.equal(surplus.total, 1200)
  assert.deepEqual(surplus.targets.at(-1), { key: '__left__', amount: 500, isLeft: true })

  const deficit = buildAccountingSankey({ cafeIncome: 300, categories: [{ key: 'rent', amount: 700 }] })
  assert.equal(deficit.total, 700)
  assert.deepEqual(deficit.sources.at(-1), { key: 'reserves', amount: 400, isReserve: true })
  assert.equal(deficit.sources.reduce((sum, node) => sum + node.amount, 0), deficit.targets.reduce((sum, node) => sum + node.amount, 0))
})

test('daily spending groups expenses per calendar day and ignores income', () => {
  const days = buildDailySpending([
    { entry_type: 'expense', expense_date: '2026-10-01', category: 'salary_cook', amount: 100 },
    { entry_type: 'expense', expense_date: '2026-10-01', category: 'products_bazaar', amount: 50 },
    { entry_type: 'expense', expense_date: '2026-10-02', category: 'rent', amount: 30 },
    { entry_type: 'income', expense_date: '2026-10-02', category: 'investor_support', amount: 999 },
    { entry_type: 'expense', expense_date: '2026-11-01', category: 'rent', amount: 999 },
  ], '2026-10-01', '2026-10-03')
  assert.deepEqual(days.map(day => day.total), [150, 30, 0])
  assert.equal(days[0].salaries, 100)
  assert.equal(days[0].bazaar, 50)
  assert.equal(days[1].other, 30)
})

test('running average income divides income so far by calendar days so far', () => {
  const days = ['2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04'].map(date => ({ date }))
  assert.deepEqual(buildRunningAverageIncome(days, { '2026-10-01': 900, '2026-10-02': 300, '2026-10-04': 400 }), [900, 600, 400, 400])
  assert.deepEqual(buildRunningAverageIncome(days, {}), [0, 0, 0, 0])
})

test('daily cafe income RPC reuses the Accounting summary rules per day', () => {
  const sql = readFileSync(new URL('../migrations/265_accounting_daily_cafe_income.sql', import.meta.url), 'utf8')
  assert.match(sql, /current_staff_can_access\('expenses'\)/)
  assert.match(sql, /get_accounting_paid_order_summary\(day::date, day::date\)->>'cafe_income'/)
  assert.match(sql, /revoke all on function public\.get_accounting_daily_cafe_income\(date, date\)\s+from public, anon, authenticated/)
})

test('daily income stacks each day by payment method and keeps the cafe income total', () => {
  const days = buildDailyIncome([
    { date: '2026-10-01', cafe_income: 1000, payment_method_income: { cash: 500, card: 200, terminal: 100, qr: 50, salary: 50, loyalty_card: 300 } },
    { date: '2026-10-02', cafe_income: 400, payment_method_income: null },
    { date: '2026-10-03', cafe_income: 100, payment_method_income: { cash: 150, card: 50 } },
  ], '2026-10-01', '2026-10-04')
  assert.equal(days.length, 4)
  assert.deepEqual(days[0], { date: '2026-10-01', total: 1000, cash: 500, card: 200, terminal: 150, salary: 50, other: 100 })
  assert.deepEqual(days[1], { date: '2026-10-02', total: 400, cash: 0, card: 0, terminal: 0, salary: 0, other: 400 })
  const trimmed = days[2]
  assert.equal(trimmed.cash + trimmed.card + trimmed.terminal + trimmed.salary + trimmed.other, 100)
  assert.deepEqual(days[3], { date: '2026-10-04', total: 0, cash: 0, card: 0, terminal: 0, salary: 0, other: 0 })
})

test('daily income RPC adds each day\'s payment method split from the shared summary', () => {
  const sql = readFileSync(new URL('../migrations/286_accounting_daily_income_by_method.sql', import.meta.url), 'utf8')
  assert.match(sql, /current_staff_can_access\('expenses'\)/)
  assert.match(sql, /get_accounting_paid_order_summary\(days\.day::date, days\.day::date\) as summary/)
  assert.match(sql, /'payment_method_income', coalesce\(day_summary\.summary->'payment_method_income'/)
  assert.match(sql, /revoke all on function public\.get_accounting_daily_cafe_income\(date, date\)\s+from public, anon, authenticated/)
})

test('daily income RPC also returns each day\'s orders and cost of sales from the shared summary (321)', async () => {
  const sql = readFileSync(new URL('../migrations/321_accounting_daily_orders_and_cost.sql', import.meta.url), 'utf8')
  const db = new PGlite()
  await db.exec(`
    create role anon; create role authenticated;
    create table access(ok boolean); insert into access values (true);
    create function current_staff_can_access(text) returns boolean language sql stable as 'select ok from access';
    create function get_accounting_paid_order_summary(a date, b date) returns jsonb language sql stable as $f$
      select case when a = '2026-10-01' then '{"cafe_income":1000,"order_count":4,"cost_total":200,"payment_method_income":{"cash":1000}}'::jsonb else '{}'::jsonb end $f$;
  `)
  await db.exec(sql)
  const days = async () => (await db.query(`select get_accounting_daily_cafe_income('2026-10-01','2026-10-02') r`)).rows[0].r
  assert.deepEqual(await days(), [
    { date: '2026-10-01', cafe_income: 1000, payment_method_income: { cash: 1000 }, order_count: 4, cost_total: 200 },
    { date: '2026-10-02', cafe_income: 0, payment_method_income: {}, order_count: 0, cost_total: 0 },
  ])
  await db.exec('update access set ok = false')
  await assert.rejects(days(), /Accounting access is required/)
  await db.close()
})

test('indicators derive ratios from the shared accounting summary', () => {
  const indicators = buildAccountingIndicators({
    cafeIncome: 1000,
    incomeSummary: { total: 0 },
    expenseSummary: { total: 600 },
    productBazaarExpensesTotal: 250,
    salaryExpensesTotal: 300,
    investorSupportTotal: 0,
  }, { dayCount: 10, allTimeBalance: 1200 })
  assert.equal(indicators.left, 400)
  assert.equal(indicators.savingsRatePct, 40)
  assert.equal(indicators.avgDailySpend, 60)
  assert.equal(indicators.runwayDays, 20)
  assert.equal(indicators.foodCostPct, 25)
  assert.equal(indicators.payrollSharePct, 50)
  assert.equal(buildAccountingIndicators({}, {}).savingsRatePct, null)
})

test('category comparison reports change and marks new categories', () => {
  const rows = buildCategoryComparison({ rent: 200, gas: 50 }, { rent: 100, water: 40 })
  assert.deepEqual(rows.map(row => row.key), ['rent', 'gas', 'water'])
  assert.equal(rows[0].changePct, 100)
  assert.equal(rows[1].changePct, null)
  assert.equal(rows[2].changePct, -100)
  assert.equal(getPercentChange(0, 0), 0)
})

test('Financial analysis is its own drawer tab behind its own Team access', () => {
  const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8')
  const sidebar = readFileSync(new URL('../src/components/UnifiedSidebar.jsx', import.meta.url), 'utf8')
  const accounting = readFileSync(new URL('../src/pages/Expenses.jsx', import.meta.url), 'utf8')
  const analysis = readPageSource('src/pages/AccountingAnalysis.jsx')
  assert.match(app, /path="\/admin\/financial-analysis"[\s\S]*?page="financial_analysis"><AccountingAnalysis \/>/)
  assert.match(app, /path="\/admin\/financial-analysis\/estimate"[\s\S]*?page="financial_analysis"><MonthlyEstimate \/>/)
  assert.match(app, /path="\/admin\/accounting\/analysis" element=\{<Navigate to="\/admin\/financial-analysis" replace \/>\}/)
  assert.match(sidebar, /key: 'financial_analysis',\s+accessKey: 'financial_analysis',[\s\S]{0,200}path: '\/admin\/financial-analysis'/)
  assert.match(sidebar, /canViewPage\(profile \|\| \{ role \}, item\.accessKey \|\| item\.key\)/)
  assert.match(sidebar, /startsWith\('\/admin\/financial-analysis'\)\) return 'financial_analysis'/)
  // Accounting is for recording; income/profit and charts live on Financial analysis.
  assert.doesNotMatch(accounting, /accounting-income-heading|ExpenseCategoryChart|l\.netProfit|accounting\/analysis/)
  assert.match(analysis, /getAccountingAnalysisSummary\(/)
  assert.doesNotMatch(analysis, /\balert\(|window\.confirm/)
})

test('profit and loss lists every category, groups them, and nets to the Sankey remainder', () => {
  const pnl = buildAccountingProfitAndLoss({
    cafeIncome: 1000,
    salesCost: 350,
    incomeByCategory: { investor_support: 200 },
    expenseByCategory: { salary_cook: 300, salary_waiter: 100, products_bazaar: 250, utilities: 40, rent: 0 },
  })
  assert.deepEqual(pnl.incomeLines.map(line => line.key), ['__cafe__', 'investor_support'])
  assert.equal(pnl.incomeTotal, 1200)
  assert.equal(pnl.expenseLines.length, 4)
  assert.equal(pnl.expenseTotal, 690)
  assert.deepEqual(pnl.groups.map(group => [group.key, group.amount]), [['salaries', 400], ['bazaar', 250], ['other', 40]])
  assert.equal(pnl.net, 510)
  assert.deepEqual(pnl.gross, { sales: 1000, cost: 350, writeOffs: 0, profit: 650, marginPct: 65 })
  assert.equal(buildAccountingProfitAndLoss({ incomeByCategory: { investor_support: 5 } }).gross, null)
  const sankey = buildAccountingSankey({ cafeIncome: 1000, investorSupport: 200, categories: pnl.expenseLines })
  assert.equal(sankey.targets.find(target => target.isLeft).amount, pnl.net)
})

test('trend buckets are Monday weeks and calendar months clipped to the range', () => {
  assert.deepEqual(buildTrendBuckets('2026-10-01', '2026-10-12', 'week'), [
    { key: '2026-09-28', dateFrom: '2026-10-01', dateTo: '2026-10-04' },
    { key: '2026-10-05', dateFrom: '2026-10-05', dateTo: '2026-10-11' },
    { key: '2026-10-12', dateFrom: '2026-10-12', dateTo: '2026-10-12' },
  ])
  assert.deepEqual(buildTrendBuckets('2026-08-20', '2026-10-03', 'month').map(bucket => [bucket.key, bucket.dateFrom, bucket.dateTo]), [
    ['2026-08', '2026-08-20', '2026-08-31'], ['2026-09', '2026-09-01', '2026-09-30'], ['2026-10', '2026-10-01', '2026-10-03'],
  ])
  assert.equal(buildTrendBuckets('2026-10-01', '2026-10-12', 'day').length, 12)
  assert.deepEqual(buildTrendBuckets('2026-08-05', '2026-09-09', 'decade').map(bucket => [bucket.dateFrom, bucket.dateTo]), [
    ['2026-08-05', '2026-08-10'], ['2026-08-11', '2026-08-20'], ['2026-08-21', '2026-08-31'], ['2026-09-01', '2026-09-09'],
  ])
})

test('trend intervals cap the bucket count and default to a readable one', () => {
  assert.deepEqual(getTrendIntervals('2026-10-01', '2026-10-12'), { available: ['day', 'week', 'decade', 'month'], preferred: 'day' })
  assert.deepEqual(getTrendIntervals('2026-09-01', '2026-10-12'), { available: ['week', 'decade', 'month'], preferred: 'week' })
  assert.deepEqual(getTrendIntervals('2025-01-01', '2026-10-12').available, ['month'])
})

test('trend rows add bucket cafe income to recorded income and group spending', () => {
  const buckets = buildTrendBuckets('2026-10-01', '2026-10-12', 'week')
  const rows = buildAccountingTrend(buckets, { '2026-09-28': 500, '2026-10-05': 900 }, [
    { entry_type: 'expense', expense_date: '2026-10-02', category: 'products_bazaar', amount: 120 },
    { entry_type: 'expense', expense_date: '2026-10-06', category: 'salary_cook', amount: 400, is_salary_payment: true },
    { entry_type: 'expense', expense_date: '2026-10-06', category: 'utilities', amount: 30 },
    { entry_type: 'income', expense_date: '2026-10-12', category: 'investor_support', amount: 70 },
    { entry_type: 'expense', expense_date: '2026-11-01', category: 'utilities', amount: 999 },
  ])
  assert.deepEqual(rows.map(row => [row.income, row.spent, row.left]), [[500, 120, 380], [900, 430, 470], [70, 0, 70]])
  assert.equal(rows[0].bazaar, 120)
  assert.equal(rows[1].salaries, 400)
  assert.equal(rows[1].other, 30)
})

test('trend rows carry the sales sheet columns: average per day, its change and growth, and average check', () => {
  const buckets = buildTrendBuckets('2026-08-01', '2026-08-30', 'decade')
  const rows = buildAccountingTrend(buckets, {
    '2026-08-d1': { cafeIncome: 42900626, orderCount: 400, costTotal: 1 },
    '2026-08-d2': { cafeIncome: 53598913, orderCount: 0 },
    '2026-08-d3': { cafeIncome: 72812100, orderCount: 600 },
  }, [])
  assert.deepEqual(rows.map(row => row.days), [10, 10, 10])
  assert.deepEqual(rows.map(row => row.averageDaily), [4290063, 5359891, 7281210])
  assert.deepEqual(rows.map(row => row.averageDailyChange), [null, 1069828, 1921319])
  assert.deepEqual(rows.map(row => row.growthPct), [null, 24.9, 35.8])
  assert.deepEqual(rows.map(row => row.averageCheck), [107252, null, 121354])
})

test('largest payments skip salaries, staff meals, income, and dates outside the range', () => {
  const rows = buildLargestPayments([
    { id: 1, entry_type: 'expense', expense_date: '2026-10-02', category: 'rent', amount: 23600000, vendor: 'Landlord' },
    { id: 2, entry_type: 'expense', expense_date: '2026-10-03', category: 'salary_cook', amount: 90000000, is_salary_payment: true },
    { id: 3, entry_type: 'expense', expense_date: '2026-10-03', category: 'employee_meals', amount: 9000000 },
    { id: 4, entry_type: 'income', expense_date: '2026-10-03', category: 'investor_support', amount: 50000000 },
    { id: 5, entry_type: 'expense', expense_date: '2026-09-30', category: 'rent', amount: 99000000 },
    { id: 6, entry_type: 'expense', expense_date: '2026-10-05', category: 'utilities', amount: 3000000, payment_method: 'card' },
  ], '2026-10-01', '2026-10-12')
  assert.deepEqual(rows.map(row => [row.id, row.amount, row.method]), [[1, 23600000, 'cash'], [6, 3000000, 'card']])
  assert.equal(rows[0].vendor, 'Landlord')
})

const month = (monthStart, totalIncome, dayCount, orderCount, isFinalized = true) => ({ monthStart, totalIncome, dayCount, averageDailyIncome: 0, orderCount, isFinalized })

test('growth overview compares average sales per day and finds records from completed months', () => {
  const overview = buildGrowthOverview([
    month('2026-05-01', 0, 31, 0),
    month('2026-06-01', 47880000, 20, 1000),
    month('2026-07-01', 118978210, 31, 2400),
    month('2026-08-01', 175449689, 31, 3100),
    month('2026-09-01', 201000000, 30, 3300),
    month('2026-10-01', 62000000, 11, 1100, false),
  ], [{ averageDailyIncome: 7281210, dayCount: 10 }, { averageDailyIncome: 6705435, dayCount: 10 }])
  assert.equal(overview.months[0].monthStart, '2026-06-01')
  assert.equal(overview.latest.monthStart, '2026-10-01')
  assert.equal(overview.latestIsCurrent, true)
  assert.equal(overview.latest.averageDailyIncome, 5636364)
  assert.equal(overview.previous.monthStart, '2026-09-01')
  assert.equal(overview.vsPreviousPct, -15.9)
  assert.equal(overview.threeAgo.monthStart, '2026-07-01')
  assert.equal(overview.monthlyGrowthSpan, 4)
  assert.equal(overview.monthlyGrowthPct, 40.9)
  assert.equal(overview.best.monthStart, '2026-09-01')
  assert.equal(overview.latestOfBestPct, 84.1)
  assert.equal(overview.bestTenDay.averageDailyIncome, 7281210)
  assert.equal(overview.latest.averageCheck, 56364)
})

test('growth overview falls back to the last completed month before the current month has sales', () => {
  const overview = buildGrowthOverview([month('2026-08-01', 100, 31, 1), month('2026-09-01', 300, 30, 3), month('2026-10-01', 0, 0, 0, false)])
  assert.equal(overview.latest.monthStart, '2026-09-01')
  assert.equal(overview.latestIsCurrent, false)
  assert.equal(buildGrowthOverview([month('2026-10-01', 0, 0, 0, false)]), null)
})

test('monthly profit rows exclude investor support and payback uses the last three completed months', () => {
  const rows = buildMonthlyProfitRows([
    { monthStart: '2026-06-01', cafeIncome: 0, otherIncome: 0, spent: 0, salesCost: 0, orderCount: 0, investorSupport: 0 },
    { monthStart: '2026-07-01', cafeIncome: 100, otherIncome: 0, spent: 150, salesCost: 40, orderCount: 2, investorSupport: 500 },
    { monthStart: '2026-08-01', cafeIncome: 200, otherIncome: 10, spent: 150, salesCost: 80, orderCount: 4, investorSupport: 0 },
    { monthStart: '2026-09-01', cafeIncome: 300, otherIncome: 0, spent: 180, salesCost: 90, orderCount: 5, investorSupport: 0 },
    { monthStart: '2026-10-01', cafeIncome: 120, otherIncome: 0, spent: 40, salesCost: 30, orderCount: 2, investorSupport: 0 },
  ], '2026-10-12')
  assert.deepEqual(rows.map(row => [row.key, row.income, row.left, row.days]), [
    ['2026-07', 100, -50, 31], ['2026-08', 210, 60, 31], ['2026-09', 300, 120, 30], ['2026-10', 120, 80, 12],
  ])
  assert.equal(rows[0].grossMarginPct, 60)
  const payback = buildPaybackSummary({ investorSupport: 500, operatingCash: 210 }, rows)
  assert.deepEqual(payback, { invested: 500, generated: 210, paidBackPct: 42, remaining: 290, monthlyPace: 43, monthsLeft: 7 })
  assert.equal(buildPaybackSummary({ investorSupport: 0, operatingCash: 10 }, rows), null)
  assert.equal(buildPaybackSummary({ investorSupport: 100, operatingCash: 150 }, rows).monthsLeft, 0)
})

test('a tapped day becomes its own money flow with every payment, largest first', () => {
  const flow = buildDayMoneyFlow({ cafe_income: 5000000 }, [
    { id: 1, entry_type: 'expense', expense_date: '2026-10-15', category: 'salary_cook', amount: 6400000, is_salary_payment: true, vendor: 'Cook' },
    { id: 2, entry_type: 'expense', expense_date: '2026-10-15', category: 'products_bazaar', amount: 1100000 },
    { id: 3, entry_type: 'expense', expense_date: '2026-10-16', category: 'rent', amount: 9000000 },
    { id: 4, entry_type: 'income', expense_date: '2026-10-15', category: 'investor_support', amount: 1000000 },
  ], '2026-10-15')
  assert.deepEqual(flow.payments.map(row => [row.id, row.group]), [[1, 'salaries'], [2, 'bazaar']])
  assert.equal(flow.sankey.spendTotal, 7500000)
  assert.equal(flow.sankey.incomeTotal, flow.summary.cafeIncome + 1000000)
  assert.ok(flow.sankey.targets.every(target => target.key !== 'rent'))
})

test('overall investor support, year totals and break-even come from the monthly cash rows', () => {
  const rows = buildMonthlyProfitRows([
    { monthStart: '2026-07-01', cafeIncome: 100, otherIncome: 0, spent: 150, salesCost: 40, orderCount: 2, investorSupport: 500, salaries: 60 },
    { monthStart: '2026-08-01', cafeIncome: 200, otherIncome: 10, spent: 150, salesCost: 80, orderCount: 4, investorSupport: 0, salaries: 60 },
    { monthStart: '2026-09-01', cafeIncome: 300, otherIncome: 0, spent: 380, salesCost: 90, orderCount: 5, investorSupport: 100, salaries: 90 },
    { monthStart: '2026-10-01', cafeIncome: 120, otherIncome: 0, spent: 40, salesCost: 30, orderCount: 2, investorSupport: 0, salaries: 0 },
  ], '2026-10-12')

  const investor = buildInvestorOverview({ investorSupport: 900, firstInvestmentMonth: '2026-05' }, rows)
  assert.equal(investor.invested, 900)
  assert.equal(investor.recentTotal, 600)
  assert.equal(investor.supportedMonthCount, 2)
  assert.equal(investor.averagePerSupportedMonth, 300)
  assert.equal(investor.last.key, '2026-09')
  assert.equal(investor.largest.key, '2026-07')
  assert.equal(investor.thisMonth, 0)
  assert.equal(investor.shortfall, 50 + 80)
  assert.equal(investor.shortfallCoveredPct, 100)
  assert.equal(investor.shareOfSpendingPct, 83.3)
  assert.equal(buildInvestorOverview({ investorSupport: 0 }, rows.map(row => ({ ...row, investorSupport: 0 }))), null)

  const totals = buildPeriodTotals(rows)
  assert.equal(totals.cafeIncome, 720)
  assert.equal(totals.income, 730)
  assert.equal(totals.spent, 720)
  assert.equal(totals.left, 10)
  assert.equal(totals.grossProfit, 480)
  assert.equal(totals.salaries, 210)
  assert.equal(totals.investorSupport, 600)
  assert.deepEqual([totals.profitableMonths, totals.completedMonths], [1, 3])
  assert.equal(totals.bestMonth.key, '2026-10')
  assert.equal(totals.worstMonth.key, '2026-09')
  assert.equal(buildPeriodTotals([]), null)

  const overview = { latest: { monthStart: '2026-10-01', averageDailyIncome: 80 }, months: [
    { isFinalized: true, averageDailyIncome: 120 }, { isFinalized: true, averageDailyIncome: 90 }, { isFinalized: false, averageDailyIncome: 80 },
  ] }
  assert.deepEqual(buildBreakEvenSummary(overview, 100), {
    target: 100, latestDaily: 80, latestMonth: '2026-10-01', coveragePct: 80, dailyGap: 20, monthsAbove: 1, completedMonths: 2,
  })
  assert.equal(buildBreakEvenSummary(overview, 0), null)
})

test('overall income lines split paid orders by saved price mode and order type, investor apart', () => {
  assert.equal(incomeSourceOfOrder('take_away', 'tourist'), 'tourist')
  assert.equal(incomeSourceOfOrder('dine_in', 'regular'), 'regular')
  assert.equal(incomeSourceOfOrder('game_club', 'regular'), 'game_club')
  const profitRows = [
    { key: '2026-09', dateFrom: '2026-09-01', otherIncome: 10, investorSupport: 500 },
    { key: '2026-10', dateFrom: '2026-10-01', otherIncome: 0, investorSupport: 0 },
  ]
  const sources = buildMonthlyIncomeSources([
    { monthStart: '2026-09-01', orderType: 'dine_in', priceMode: 'regular', orderCount: 4, amount: 400 },
    { monthStart: '2026-09-01', orderType: 'dine_in', priceMode: 'tourist', orderCount: 2, amount: 300 },
    { monthStart: '2026-09-01', orderType: 'game_club', priceMode: 'regular', orderCount: 1, amount: 50 },
    { monthStart: '2026-10-01', orderType: 'delivery', priceMode: 'regular', orderCount: 1, amount: 40 },
    { monthStart: '2026-08-01', orderType: 'dine_in', priceMode: 'regular', orderCount: 9, amount: 999 },
  ], profitRows)
  assert.deepEqual(sources.series.map(row => row.key), ['regular', 'tourist', 'delivery', 'game_club', 'other_income', 'investor_support'])
  assert.equal(sources.earnedTotal, 800)
  assert.equal(sources.averageMonthly, 760)
  const tourist = sources.series.find(row => row.key === 'tourist')
  assert.deepEqual([tourist.sharePct, tourist.averageCheck, tourist.current, tourist.previous], [37.5, 150, 0, 300])
  assert.equal(sources.series.find(row => row.key === 'investor_support').sharePct, null)
})

test('overall spending folds salary categories and averages finished months only', () => {
  const spending = buildMonthlySpending([
    { monthStart: '2026-09-01', category: 'salaries', amount: 100 },
    { monthStart: '2026-09-01', category: 'salary_cook', amount: 20 },
    { monthStart: '2026-09-01', category: 'products_bazaar', amount: 80 },
    { monthStart: '2026-10-01', category: 'products_bazaar', amount: 30 },
  ], ['2026-09-01', '2026-10-01'])
  assert.equal(spending.total, 230)
  assert.equal(spending.averageMonthly, 200)
  const salaries = spending.categories.find(row => row.key === 'salaries')
  assert.deepEqual([salaries.total, salaries.averagePerMonth, salaries.current, salaries.previous], [120, 120, 0, 120])
  assert.equal(buildMonthlySpending([], ['2026-10-01']), null)
})

test('Financial analysis periods are whole months, compared with the month before', () => {
  // A finished month in full; the current month up to today; never a future month.
  assert.deepEqual(getAnalysisMonthPeriod('2026-11', '2026-12-14'), { month: '2026-11', dateFrom: '2026-11-01', dateTo: '2026-11-30' })
  assert.deepEqual(getAnalysisMonthPeriod('2026-12', '2026-12-14'), { month: '2026-12', dateFrom: '2026-12-01', dateTo: '2026-12-14' })
  assert.deepEqual(getAnalysisMonthPeriod('2028-02-10', '2028-03-01'), { month: '2028-02', dateFrom: '2028-02-01', dateTo: '2028-02-29' })
  assert.equal(getAnalysisMonthPeriod('2027-01', '2026-12-14'), null)
  assert.equal(getAnalysisMonthPeriod('', '2026-12-14'), null)
  assert.equal(getAnalysisMonthPeriod('custom', '2026-12-14'), null)

  // A full month is compared with the whole month before it.
  assert.deepEqual(getPreviousAnalysisMonthPeriod('2026-11-01', '2026-11-30'), { dateFrom: '2026-10-01', dateTo: '2026-10-31' })
  assert.deepEqual(getPreviousAnalysisMonthPeriod('2026-01-01', '2026-01-31'), { dateFrom: '2025-12-01', dateTo: '2025-12-31' })
  assert.deepEqual(getPreviousAnalysisMonthPeriod('2026-03-01', '2026-03-31'), { dateFrom: '2026-02-01', dateTo: '2026-02-28' })
  // A month still running is compared with the same days of the month before.
  assert.deepEqual(getPreviousAnalysisMonthPeriod('2026-12-01', '2026-12-14'), { dateFrom: '2026-11-01', dateTo: '2026-11-14' })
  assert.deepEqual(getPreviousAnalysisMonthPeriod('2026-03-01', '2026-03-30'), { dateFrom: '2026-02-01', dateTo: '2026-02-28' })
  assert.deepEqual(getPreviousAnalysisMonthPeriod('2026-12-01', '2026-12-01'), { dateFrom: '2026-11-01', dateTo: '2026-11-01' })
})

test('the Financial analysis page picks months only', () => {
  const page = readFileSync(new URL('../src/pages/AccountingAnalysis.jsx', import.meta.url), 'utf8')
  assert.match(page, /<CalendarPicker\s+mode="month"/)
  assert.match(page, /max=\{today\.slice\(0, 7\)\}/)
  assert.match(page, /getAnalysisMonthPeriod\(month, today\)/)
  assert.match(page, /getPreviousAnalysisMonthPeriod\(dateFrom, dateTo\)/)
  assert.doesNotMatch(page, /DateRangePicker|getAccountingQuickRange|setDateFrom|setDateTo/)
})
