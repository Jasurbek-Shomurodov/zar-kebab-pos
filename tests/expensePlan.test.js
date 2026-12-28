import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  PLAN_EDITABLE_CATEGORIES,
  buildExpensePlan,
  buildInvestorSupport,
  buildPlanInvestorSupport,
  groupInvestorSupportByGiver,
  buildPlanProgress,
  buildPlanCategoryPayments,
  buildSalaryPlanPeople,
  isMissingExpensePlansRpc,
  loadExpensePlanMonth,
  loadExpensePlans,
  normalizeExpensePlans,
  parsePlannedAmount,
  planMonthStart,
  saveExpensePlan,
} from '../src/lib/expensePlan.js'
import { getSalaryBalance, getSelectedMonthSalaryOperatingSummary } from '../src/lib/expenses.js'
import { readPageSource } from './helpers/sourceGuard.js'

const migration = readFileSync(new URL('../migrations/300_monthly_expense_plans.sql', import.meta.url), 'utf8')

const expense = (category, amount, date, extra = {}) => ({ entry_type: 'expense', category, amount, expense_date: date, payment_method: 'cash', ...extra })

// One cook on a 3 000 000 monthly rate, 1 000 000 of it paid on the 10th.
const cook = {
  id: 'sp1',
  joined_at: '2026-11-01',
  monthly_salary: 3000000,
  rates: [{ id: 'r1', salary_profile_id: 'sp1', effective_from: '2026-11-01', amount: 3000000, rate_unit: 'monthly' }],
  payments: [{ id: 'p1', salary_profile_id: 'sp1', paid_date: '2026-11-10', amount: 1000000 }],
  bonuses: [],
  fines: [],
  absences: [],
}

test('plan and actual lists salary, rent, utilities and bazaar first, then other categories', () => {
  const plan = buildExpensePlan({
    monthStart: '2026-11-01',
    today: '2026-12-13',
    salaryProfiles: [cook],
    monthlyRentUzs: 20000000,
    monthlyUtilitiesUzs: 3000000,
    plans: normalizeExpensePlans({ plans: [
      { category: 'products_bazaar', planned_amount: 40000000, since: '2026-10-01' },
      { category: 'marketing', planned_amount: 2000000, since: '2026-11-01' },
    ] }),
    expenses: [
      expense('rent', 20000000, '2026-11-05'),
      expense('utilities', 3500000, '2026-11-20'),
      expense('products_bazaar', 30000000, '2026-11-12'),
      expense('repair', 700000, '2026-11-15'),
      expense('employee_meals', 900000, '2026-11-15'),
      expense('rent', 5000000, '2026-12-01'),
      { entry_type: 'income', category: 'investor_support', amount: 9000000, expense_date: '2026-11-02' },
    ],
  })
  const salary = getSelectedMonthSalaryOperatingSummary([cook], '2026-11-30')
  assert.equal(plan.status, 'closed')
  assert.deepEqual(plan.rows.map(row => row.key), ['salaries', 'rent', 'utilities', 'products_bazaar', 'marketing', 'repair'])

  const byKey = Object.fromEntries(plan.rows.map(row => [row.key, row]))
  // Salary: what the month's payroll says was earned, against the salary paid
  // during the same month (the cook's 1 000 000 on the 10th).
  assert.equal(byKey.salaries.planned, salary.expectedSalaryCost)
  assert.equal(byKey.salaries.actual, 1000000)
  assert.equal(byKey.salaries.remaining, salary.expectedSalaryCost - 1000000)
  assert.equal(byKey.salaries.editable, false)
  assert.deepEqual([byKey.rent.planned, byKey.rent.actual, byKey.rent.remaining, byKey.rent.usedPct], [20000000, 20000000, 0, 100])
  // Over plan: nothing left, the excess is reported, never a negative remainder.
  assert.deepEqual([byKey.utilities.remaining, byKey.utilities.overBy, byKey.utilities.usedPct], [0, 500000, 116.7])
  assert.deepEqual([byKey.products_bazaar.planned, byKey.products_bazaar.remaining, byKey.products_bazaar.usedPct], [40000000, 10000000, 75])
  assert.deepEqual([byKey.marketing.planned, byKey.marketing.actual, byKey.marketing.remaining], [2000000, 0, 2000000])
  // Spending without a plan is shown, with no remainder invented for it.
  assert.deepEqual([byKey.repair.planned, byKey.repair.remaining, byKey.repair.usedPct, byKey.repair.actual], [null, null, null, 700000])

  assert.equal(plan.totals.planned, salary.expectedSalaryCost + 20000000 + 3000000 + 40000000 + 2000000)
  assert.equal(plan.totals.actual, 1000000 + 20000000 + 3500000 + 30000000 + 700000)
  assert.equal(plan.totals.unplanned, 700000)
  assert.equal(plan.totals.overBy, 500000)
  // Staff meals are information (296) and December rows belong to December.
  assert.ok(!plan.rows.some(row => row.key === 'employee_meals'))
  assert.ok(!plan.addable.includes('marketing') && plan.addable.includes('tax'))
})

test('an open month counts spending up to today and a zero Settings plan reads as no plan', () => {
  const plan = buildExpensePlan({
    monthStart: '2026-12-01',
    today: '2026-12-13',
    expenses: [expense('rent', 4000000, '2026-12-02'), expense('tax', 100000, '2026-12-20')],
  })
  assert.equal(plan.status, 'open')
  const rent = plan.rows.find(row => row.key === 'rent')
  assert.deepEqual([rent.planned, rent.actual, rent.remaining], [null, 4000000, null])
  assert.ok(!plan.rows.some(row => row.key === 'tax'))
  assert.equal(plan.totals.usedPct, null)
  assert.equal(buildExpensePlan({ monthStart: '2027-01-01', today: '2026-12-13' }).status, 'future')
})

test('plan amounts are whole UZS and only plannable categories are sent to the RPC', async () => {
  assert.equal(parsePlannedAmount('40 000 000'), 40000000)
  assert.equal(parsePlannedAmount(''), 0)
  assert.equal(parsePlannedAmount('12.5'), null)
  assert.equal(parsePlannedAmount('-5'), null)
  assert.equal(parsePlannedAmount('100000000001'), null)
  assert.equal(planMonthStart('2026-12-13'), '2026-12-01')

  const calls = []
  const dbClient = { rpc: async (name, args) => {
    calls.push([name, args])
    return { data: { month_start: '2026-12-01', can_edit: true, plans: [{ category: 'tax', planned_amount: 500000, since: '2026-12-01' }, { category: 'rent', planned_amount: 1 }] }, error: null }
  } }
  const saved = await saveExpensePlan('2026-12-01', 'tax', 500000, { dbClient })
  assert.deepEqual(calls[0], ['set_monthly_expense_plan', { p_month_start: '2026-12-01', p_category: 'tax', p_planned_amount: 500000 }])
  assert.deepEqual(saved.byCategory, { tax: 500000 })
  assert.equal(saved.canEdit, true)
  await assert.rejects(saveExpensePlan('2026-12-01', 'rent', 1, { dbClient }), /cannot have a monthly plan/)
  await assert.rejects(saveExpensePlan('2026-12-01', 'salary_cook', 1, { dbClient }))
  assert.deepEqual((await loadExpensePlans('2026-12-01', { dbClient })).since, { tax: '2026-12-01' })
  assert.ok(isMissingExpensePlansRpc({ code: 'PGRST202' }))
  assert.ok(!isMissingExpensePlansRpc({ code: '42501', message: 'Financial analysis access is required' }))
})

test('the month loads through the Monthly estimate bundle without asking for sales', async () => {
  const calls = []
  const dbClient = { rpc: async (name, args) => {
    calls.push([name, args])
    return { data: { current: { expenses: [expense('rent', 1, '2026-11-02')] }, salary: { profiles: [{ id: 'sp1', profile_id: 'u1' }], payments: [{ id: 'p1', salary_profile_id: 'sp1' }], team: [{ id: 'u1', role: 'cook' }] } }, error: null }
  } }
  const month = await loadExpensePlanMonth('2026-11-01', { dbClient })
  assert.deepEqual(calls, [['get_monthly_estimate', {
    p_month_start: '2026-11-01', p_month_end: '2026-11-30', p_completed_sales_to: null, p_previous_start: '2026-11-01', p_previous_end: '2026-11-01',
  }]])
  assert.equal(month.expenses.length, 1)
  assert.equal(month.salaryProfiles[0].payments.length, 1)
  assert.equal(month.salaryProfiles[0].profile.role, 'cook')
  await assert.rejects(loadExpensePlanMonth('2026-11-01', { dbClient: { rpc: async () => ({ data: null, error: { code: 'PGRST202', message: 'get_monthly_estimate' } }) } }))
})

test('Financial analysis shows plan and actual with a table and chart switch', () => {
  const page = readPageSource('src/pages/AccountingAnalysis.jsx')
  assert.match(page, /<PlanVsActualCard\b/)
  assert.match(page, /buildExpensePlan\(/)
  // Math stays in the shared helpers: the page and card never total salary themselves.
  assert.doesNotMatch(readFileSync(new URL('../src/components/analysis/AnalysisPlan.jsx', import.meta.url), 'utf8'), /getSelectedMonthSalaryOperatingSummary|summarizeExpenses/)
  const card = readFileSync(new URL('../src/components/analysis/AnalysisPlan.jsx', import.meta.url), 'utf8')
  assert.match(card, /<Segmented[\s\S]*?planViewTable[\s\S]*?planViewChart/)
  // The chart view is one horizontal paid-against-plan bar per category (the
  // owner asked for it in place of the column chart on 14 Dec 2026).
  assert.match(card, /function PlanChart/)
  assert.match(card, /buildPlanProgress\(plan\.rows\)/)
  assert.match(card, /planChartUnplanned/)
  assert.match(card, /function PlanShimmer/)
  // A failed save is checked against the stored plan before it is reported.
  assert.match(page, /saveExpensePlan\(planMonth, category, amount\)[\s\S]*?loadExpensePlans\(planMonth\)/)
  // The category list in the app and in the migration are the same.
  for (const key of PLAN_EDITABLE_CATEGORIES) assert.ok(migration.includes(`'${key}'`), key)
  assert.doesNotMatch(migration, /'rent'|'utilities'|'salary_cook'/)
})

test('migration 300 runs: plans carry forward, finished months are locked, access is enforced', async t => {
  const { PGlite } = await import('@electric-sql/pglite')
  const db = new PGlite(); t.after(() => db.close())
  await db.exec(`
    create role anon; create role authenticated; create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
    create function public.current_staff_can_access(text) returns boolean language sql as $$ select coalesce(current_setting('test.allowed', true), 'yes') = 'yes' $$;
  `)
  await db.exec(migration)
  await db.exec(migration)

  const month = async offset => (await db.query(
    "select (date_trunc('month', timezone('Asia/Tashkent', now())) + make_interval(months => $1))::date::text d", [offset],
  )).rows[0].d
  const [last, current, next, later] = [await month(-1), await month(0), await month(1), await month(2)]
  const get = async at => normalizeExpensePlans((await db.query('select public.get_monthly_expense_plans($1) r', [at])).rows[0].r)
  const set = (at, category, amount) => db.query('select public.set_monthly_expense_plan($1, $2, $3) r', [at, category, amount])

  assert.deepEqual((await get(current)).byCategory, {})
  const saved = normalizeExpensePlans((await set(current, 'products_bazaar', 40000000)).rows[0].r)
  assert.deepEqual(saved.byCategory, { products_bazaar: 40000000 })
  // A mid-month date means that month; saving again replaces the amount.
  await set(`${current.slice(0, 8)}15`, 'products_bazaar', 45000000)
  await set(next, 'tax', 500000)
  await set(later, 'products_bazaar', 0)

  const now = await get(current)
  assert.deepEqual(now.byCategory, { products_bazaar: 45000000 })
  assert.equal(now.canEdit, true)
  // The plan stays in force until a later month changes it; 0 ends it.
  assert.deepEqual((await get(next)).byCategory, { products_bazaar: 45000000, tax: 500000 })
  assert.deepEqual((await get(next)).since, { products_bazaar: current, tax: next })
  assert.deepEqual((await get(later)).byCategory, { tax: 500000 })
  const before = await get(last)
  assert.deepEqual(before.byCategory, {})
  assert.equal(before.canEdit, false)

  await assert.rejects(set(last, 'tax', 1), /finished month/)
  await assert.rejects(set(await month(13), 'tax', 1), /12 months ahead/)
  await assert.rejects(set(current, 'rent', 1), /cannot have a monthly plan/)
  await assert.rejects(set(current, 'salary_cook', 1), /cannot have a monthly plan/)
  await assert.rejects(set(current, 'tax', -1), /between 0 and/)
  await assert.rejects(set(current, 'tax', null), /between 0 and/)

  await db.exec("set test.allowed = 'no'")
  await assert.rejects(get(current), /access is required/)
  await assert.rejects(set(current, 'tax', 1), /access is required/)
  await db.exec("set test.allowed = 'yes'")

  const grants = (await db.query(`
    select grantee, privilege_type from information_schema.role_table_grants
    where table_name = 'monthly_expense_plans' and grantee in ('anon', 'authenticated') order by 1, 2`)).rows
  assert.deepEqual(grants, [{ grantee: 'authenticated', privilege_type: 'SELECT' }])
  const execs = (await db.query(`
    select routine_name, grantee from information_schema.role_routine_grants
    where routine_name in ('get_monthly_expense_plans', 'set_monthly_expense_plan') and grantee in ('anon', 'authenticated', 'PUBLIC') order by 1, 2`)).rows
  assert.deepEqual(execs.map(row => row.grantee), ['authenticated', 'authenticated'])
})

test('the Salaries row opens into employees whose figures add up to the row', () => {
  // A waiter paid in full, a cook paid in part, a cleaner not paid at all.
  const waiter = { ...cook, id: 'sp2', employee_name: 'Waiter', monthly_salary: 2000000,
    rates: [{ id: 'r2', salary_profile_id: 'sp2', effective_from: '2026-11-01', amount: 2000000, rate_unit: 'monthly' }],
    payments: [{ id: 'p2', salary_profile_id: 'sp2', paid_date: '2026-11-28', amount: 2000000 }] }
  const cleaner = { ...cook, id: 'sp3', employee_name: 'Cleaner', monthly_salary: 1500000,
    rates: [{ id: 'r3', salary_profile_id: 'sp3', effective_from: '2026-11-01', amount: 1500000, rate_unit: 'monthly' }],
    payments: [] }
  const input = {
    monthStart: '2026-11-01',
    today: '2026-12-13',
    salaryProfiles: [waiter, { ...cook, employee_name: 'Cook' }, cleaner],
    expenses: [
      expense('salary_kitchen', 400000, '2026-11-18', { id: 'e1', vendor: 'Helper' }),
      expense('salary_one_time', 300000, '2026-11-19', { id: 'e2' }),
      expense('repair', 700000, '2026-11-15', { id: 'e3', vendor: 'Plumber', description: 'Pipe' }),
      expense('repair', 900000, '2026-11-25', { id: 'e4' }),
      expense('repair', 500000, '2026-12-02', { id: 'e5' }),
      { id: 'e6', entry_type: 'income', category: 'repair', amount: 1, expense_date: '2026-11-15' },
    ],
  }
  const detail = buildSalaryPlanPeople(input)
  const row = buildExpensePlan(input).rows.find(item => item.key === 'salaries')

  // Most still owed first.
  assert.deepEqual(detail.people.map(person => [person.name, person.status]), [['Cook', 'partial'], ['Cleaner', 'unpaid'], ['Waiter', 'paid']])
  assert.deepEqual(detail.counts, { paid: 1, partial: 1, unpaid: 1 })
  const cookRow = detail.people[0]
  assert.equal(cookRow.paid, 1000000)
  assert.equal(cookRow.remaining, cookRow.planned - 1000000)
  // Every row explains itself: monthly salary, minus absent days, plus bonuses, minus fines.
  for (const person of detail.people) assert.equal(person.salary - person.absenceCut + person.bonuses - person.fines, person.planned, person.name)
  assert.deepEqual(detail.people.map(person => person.salary), [3000000, 1500000, 2000000])
  assert.equal(detail.people[2].paidPct, 100)
  assert.equal(detail.people[1].paidPct, 0)

  // The popup never disagrees with the row it opens from.
  assert.equal(detail.totals.planned, row.planned)
  // Salary typed into Accounting by hand has no employee: it counts as paid on the row only.
  assert.equal(detail.totals.remaining, row.remaining)
  assert.equal(detail.recordedSalary, 400000)
  assert.equal(detail.totals.paid + detail.recordedSalary, row.actual)

  // Other rows open into the month's payments, newest first, adding up to Paid.
  const repairs = buildPlanCategoryPayments({ ...input, category: 'repair' })
  assert.deepEqual(repairs.map(item => item.id), ['e4', 'e3'])
  assert.deepEqual(repairs[1], { id: 'e3', date: '2026-11-15', vendor: 'Plumber', description: 'Pipe', method: 'cash', amount: 700000 })
  assert.equal(repairs.reduce((sum, item) => sum + item.amount, 0), buildExpensePlan(input).rows.find(item => item.key === 'repair').actual)
  // Salary typed into Accounting by hand is listed under Salaries; one-time salary is its own row.
  assert.deepEqual(buildPlanCategoryPayments({ ...input, category: 'salaries' }).map(item => item.id), ['e1'])
  assert.deepEqual(buildPlanCategoryPayments({ ...input, category: 'salary_one_time' }).map(item => item.id), ['e2'])
})

test('salary detail of a running month stops at today', () => {
  const detail = buildSalaryPlanPeople({ monthStart: '2026-12-01', today: '2026-12-13', salaryProfiles: [], expenses: [expense('salary_hall', 100000, '2026-12-14', { id: 'x' }), expense('salary_hall', 50000, '2026-12-13', { id: 'y' })] })
  assert.deepEqual(detail.people, [])
  assert.equal(detail.recordedSalary, 50000)
  assert.deepEqual(buildSalaryPlanPeople({ monthStart: '2026-12-01', today: '2026-12-13' }).totals, { salary: 0, absenceCut: 0, bonuses: 0, fines: 0, planned: 0, paid: 0, remaining: 0, extra: 0, balanceBefore: 0, balanceEnd: 0, debt: 0 })
})

test('Plan and actual rows open a popup that only draws the shared figures', () => {
  const card = readFileSync(new URL('../src/components/analysis/AnalysisPlan.jsx', import.meta.url), 'utf8')
  const detail = readFileSync(new URL('../src/components/analysis/AnalysisPlanDetail.jsx', import.meta.url), 'utf8')
  assert.match(card, /onClick=\{\(\) => onOpenRow\(row\.key\)\}/)
  assert.match(card, /aria-haspopup="dialog"/)
  assert.match(card, /<PlanRowDialog/)
  assert.match(detail, /<WorkspaceDialog/)
  assert.match(detail, /buildSalaryPlanPeople\(/)
  assert.match(detail, /buildPlanCategoryPayments\(/)
  // No payroll math in the component.
  assert.doesNotMatch(detail, /getSelectedMonthSalaryOperatingSummary|getEstimatedMonthlyExpenseSummary|getSalaryDue/)
})

test('the chart view orders rows by what is left and lists unplanned spending apart', () => {
  const row = (key, planned, actual) => ({ key, planned, actual, remaining: planned == null ? null : Math.max(0, planned - actual), overBy: planned == null ? 0 : Math.max(0, actual - planned) })
  const progress = buildPlanProgress([row('salaries', 90, 50), row('rent', 24, 24), row('utilities', 8, 10), row('repair', null, 8), row('products_bazaar', null, 80), row('charcoal', null, 0)])
  assert.deepEqual(progress.planned.map(item => item.key), ['utilities', 'salaries', 'rent'])
  assert.deepEqual(progress.unplanned.map(item => [item.key, item.sharePct]), [['products_bazaar', 100], ['repair', 10]])
  assert.equal(progress.unplannedTotal, 88)
  assert.deepEqual(buildPlanProgress([]), { planned: [], unplanned: [], unplannedTotal: 0 })
})

test('a daily-rate employee: 300 000 a day is 9 000 000 for November, changed by absences, a bonus and a fine', () => {
  // The owner's own check (14 Dec 2026): both are on 300 000 a day.
  const daily = (id, name, extra) => ({
    id, employee_name: name, joined_at: '2026-08-16',
    rates: [{ id: `r-${id}`, salary_profile_id: id, effective_from: '2026-08-16', amount: 300000, daily_amount: 300000, rate_unit: 'daily' }],
    payments: [], bonuses: [], fines: [], absences: [], ...extra,
  })
  const withBonus = daily('a', 'With bonus', {
    absences: [{ id: 'ab1', absence_date: '2026-11-09' }],
    bonuses: [{ id: 'b1', bonus_date: '2026-11-13', amount: 2400000, accrues_to_salary: true }],
  })
  const withFine = daily('b', 'With fine', {
    absences: ['2026-11-02', '2026-11-08', '2026-11-15', '2026-11-22'].map((date, index) => ({ id: `x${index}`, absence_date: date })),
    fines: [{ id: 'f1', fine_date: '2026-11-20', amount: 20000 }],
  })
  const detail = buildSalaryPlanPeople({ monthStart: '2026-11-01', today: '2026-12-14', salaryProfiles: [withBonus, withFine] })
  const byName = Object.fromEntries(detail.people.map(person => [person.name, person]))
  assert.deepEqual(
    [byName['With bonus'].salary, byName['With bonus'].absentDays, byName['With bonus'].absenceCut, byName['With bonus'].bonuses, byName['With bonus'].fines, byName['With bonus'].planned],
    [9000000, 1, 300000, 2400000, 0, 11100000],
  )
  assert.deepEqual(
    [byName['With fine'].salary, byName['With fine'].absentDays, byName['With fine'].absenceCut, byName['With fine'].bonuses, byName['With fine'].fines, byName['With fine'].planned],
    [9000000, 4, 1200000, 0, 20000, 7780000],
  )
  assert.equal(detail.totals.salary, 18000000)
  assert.equal(detail.totals.planned, buildExpensePlan({ monthStart: '2026-11-01', today: '2026-12-14', salaryProfiles: [withBonus, withFine] }).rows[0].planned)
})

test('investor help of the month is listed beside the plan and never counted as spending', () => {
  const income = (category, amount, date, id) => ({ id, entry_type: 'income', category, amount, expense_date: date, payment_method: 'cash' })
  const input = {
    monthStart: '2026-11-01',
    today: '2026-12-14',
    expenses: [
      income('investor_support', 3000000, '2026-11-04', 'i1'),
      income('investor_support', 5000000, '2026-11-20', 'i2'),
      income('investor_support', 9000000, '2026-10-31', 'i3'),
      income('investor_support', 7000000, '2026-12-01', 'i4'),
      income('other_income', 1000000, '2026-11-10', 'i5'),
      expense('repair', 700000, '2026-11-15', { id: 'e1' }),
    ],
  }
  const support = buildPlanInvestorSupport(input)
  assert.deepEqual(support.entries.map(entry => [entry.id, entry.date, entry.amount]), [['i2', '2026-11-20', 5000000], ['i1', '2026-11-04', 3000000]])
  assert.equal(support.total, 8000000)
  assert.equal(buildExpensePlan(input).totals.actual, 700000)
  // A running month stops at today.
  assert.equal(buildPlanInvestorSupport({ ...input, monthStart: '2026-12-01', expenses: [...input.expenses, income('investor_support', 2000000, '2026-12-20', 'i6')] }).total, 7000000)
  assert.deepEqual(buildPlanInvestorSupport({ monthStart: '2026-11-01', today: '2026-12-14' }), { entries: [], total: 0 })
  // Behind the popup: who gave, when, how, the note, and who recorded it (owner's ask, 14 Dec 2026).
  const rows = [
    { id: 'g1', entry_type: 'income', category: 'investor_support', expense_date: '2026-12-03', amount: 12470800, payment_method: 'cash', vendor: ' Game club ', description: 'for salaries', created_by_name: 'Owner', created_at: '2026-12-03T13:46:00Z' },
    { id: 'g2', entry_type: 'income', category: 'investor_support', expense_date: '2026-12-11', amount: 6000000, payment_method: 'terminal', vendor: 'Game club', description: '', created_by_name: 'Accountant', created_at: '2026-12-11T15:04:00Z' },
    { id: 'g3', entry_type: 'income', category: 'investor_support', expense_date: '2026-12-12', amount: 1529200, payment_method: 'card', vendor: '' },
    { id: 'g4', entry_type: 'income', category: 'investor_support', expense_date: '2026-11-30', amount: 900000, vendor: 'Earlier' },
    { id: 'g5', entry_type: 'expense', category: 'investor_support', expense_date: '2026-12-05', amount: 400000, vendor: 'Not income' },
  ]
  const range = buildInvestorSupport({ dateFrom: '2026-12-01', dateTo: '2026-12-14', expenses: rows })
  assert.deepEqual(range.entries.map(entry => entry.id), ['g3', 'g2', 'g1'])
  assert.equal(range.total, 20000000)
  assert.deepEqual(range.entries[2], { id: 'g1', date: '2026-12-03', vendor: 'Game club', description: 'for salaries', method: 'cash', amount: 12470800, recordedBy: 'Owner', recordedAt: '2026-12-03T13:46:00Z' })
  assert.deepEqual(groupInvestorSupportByGiver(range.entries), [
    { name: 'Game club', amount: 18470800, count: 2, sharePct: 92.4 },
    { name: '', amount: 1529200, count: 1, sharePct: 7.6 },
  ])
  assert.deepEqual(groupInvestorSupportByGiver([]), [])
  // Both investor tiles open the same table popup; neither opens a plain explanation.
  const detail = readPageSource('src/components/analysis/AnalysisPlanDetail.jsx')
  const page = readPageSource('src/pages/AccountingAnalysis.jsx')
  assert.match(detail, /export function PlanInvestorDialog[\s\S]*?<InvestorSupportDialog support=\{support\}/)
  assert.match(page, /buildInvestorSupport\(\{ dateFrom, dateTo, expenses: monthRows \|\| analysis\.entries \}\)/)
  assert.match(page, /label=\{l\.investorSupport\}[\s\S]{0,400}?onClick=\{loading \? null : \(\) => setInvestorOpen\(true\)\}/)
  for (const key of ['planInvestorFrom', 'planInvestorDate', 'planInvestorAmount', 'planInvestorMethod', 'planInvestorNote', 'planInvestorRecorded']) {
    assert.match(detail, new RegExp(`label=\\{l\\.${key}\\}`))
  }
  assert.match(page, /const EXPENSE_COLUMNS = '[^']*created_by_name[^']*'/)
})

test('an employee who joined or left mid-month has only those days as the month\'s salary', () => {
  // The owner's rule (14 Dec 2026): joined half-way through the month, the month's salary is half of the base.
  const person = (id, name, extra) => ({
    id, employee_name: name, joined_at: '2026-08-01', payments: [], bonuses: [], fines: [], absences: [],
    rates: [{ id: `r-${id}`, salary_profile_id: id, effective_from: '2026-08-01', amount: 300000, daily_amount: 300000, rate_unit: 'daily' }], ...extra,
  })
  const joinedHalfway = person('a', 'Joined on the 16th', { joined_at: '2026-11-16', rates: [{ id: 'ra', salary_profile_id: 'a', effective_from: '2026-11-16', amount: 300000, daily_amount: 300000, rate_unit: 'daily' }] })
  const leftHalfway = person('b', 'Left on the 15th', { ended_at: '2026-11-15' })
  const monthlyHalf = person('c', 'Monthly, joined on the 16th', { joined_at: '2026-11-16', rates: [{ id: 'rc', salary_profile_id: 'c', effective_from: '2026-11-16', amount: 9000000, rate_unit: 'monthly' }] })
  const input = { monthStart: '2026-11-01', today: '2026-12-14', salaryProfiles: [joinedHalfway, leftHalfway, monthlyHalf] }
  const byName = Object.fromEntries(buildSalaryPlanPeople(input).people.map(row => [row.name, row]))
  assert.equal(byName['Joined on the 16th'].salary, 4500000)
  assert.equal(byName['Joined on the 16th'].planned, 4500000)
  assert.equal(byName['Left on the 15th'].salary, 4500000)
  assert.equal(byName['Monthly, joined on the 16th'].salary, 4500000)
  assert.equal(buildExpensePlan(input).rows[0].planned, 13500000)
})

test('salary paid counts only payments made in the selected month, whatever older debt they settled', () => {
  // The owner's rule (14 Dec 2026). An employee owed October salary is paid
  // 5 000 000 in November: November shows 5 000 000 paid, not 0, and money
  // paid in October or December stays in those months.
  const owedFromOctober = {
    id: 'a', employee_name: 'Owed from October', joined_at: '2026-10-01',
    rates: [{ id: 'ra', salary_profile_id: 'a', effective_from: '2026-10-01', amount: 300000, daily_amount: 300000, rate_unit: 'daily' }],
    payments: [
      { id: 'p0', salary_profile_id: 'a', paid_date: '2026-10-20', amount: 1000000 },
      { id: 'p1', salary_profile_id: 'a', paid_date: '2026-11-10', amount: 2000000 },
      { id: 'p2', salary_profile_id: 'a', paid_date: '2026-11-25', amount: 3000000 },
      { id: 'p3', salary_profile_id: 'a', paid_date: '2026-12-05', amount: 4000000 },
    ],
    bonuses: [], fines: [], absences: [],
  }
  // Paid more in November than the month's salary: the rest is an advance or older salary.
  const paidAhead = { ...owedFromOctober, id: 'b', employee_name: 'Paid ahead', joined_at: '2026-11-21',
    rates: [{ id: 'rb', salary_profile_id: 'b', effective_from: '2026-11-21', amount: 100000, daily_amount: 100000, rate_unit: 'daily' }],
    payments: [{ id: 'p9', salary_profile_id: 'b', paid_date: '2026-11-30', amount: 1500000 }] }
  const input = { monthStart: '2026-11-01', today: '2026-12-14', salaryProfiles: [owedFromOctober, paidAhead] }
  const detail = buildSalaryPlanPeople(input)
  const byName = Object.fromEntries(detail.people.map(person => [person.name, person]))
  assert.deepEqual(
    [byName['Owed from October'].planned, byName['Owed from October'].paid, byName['Owed from October'].remaining, byName['Owed from October'].extra, byName['Owed from October'].status],
    [9000000, 5000000, 4000000, 0, 'partial'],
  )
  assert.deepEqual(
    [byName['Paid ahead'].planned, byName['Paid ahead'].paid, byName['Paid ahead'].remaining, byName['Paid ahead'].extra, byName['Paid ahead'].paidPct, byName['Paid ahead'].status],
    [1000000, 1500000, 0, 500000, 100, 'paid'],
  )
  // Money above the month's salary settles earlier months' unpaid salary first;
  // only what is left over is an advance. October left 8 300 000 unpaid here.
  assert.deepEqual([byName['Owed from October'].owedBefore, byName['Owed from October'].extraOlder, byName['Owed from October'].extraAhead], [8300000, 0, 0])
  assert.deepEqual([byName['Paid ahead'].owedBefore, byName['Paid ahead'].extraOlder, byName['Paid ahead'].extraAhead], [0, 0, 500000])
  // The full balance next to the month figures (owner's ask, 14 Dec 2026):
  // earlier months + to pay this month − paid = owed at the month's end, from the payroll ledger.
  // November is finished here, so the figure is exactly the payroll ledger at its last day.
  for (const profile of input.salaryProfiles) {
    assert.equal(byName[profile.employee_name].balanceEnd, getSalaryBalance(profile, '2026-11-30'), profile.employee_name)
    assert.equal(byName[profile.employee_name].balanceBefore, getSalaryBalance(profile, '2026-10-31'), profile.employee_name)
  }
  assert.deepEqual([byName['Owed from October'].balanceBefore, byName['Owed from October'].balanceEnd], [8300000, 12300000])
  assert.deepEqual([byName['Paid ahead'].balanceBefore, byName['Paid ahead'].balanceEnd], [0, -500000])
  // Total debt to staff never nets one employee's advance against another's unpaid salary.
  assert.deepEqual([detail.totals.balanceBefore, detail.totals.balanceEnd, detail.totals.debt], [8300000, 11800000, 12300000])
  // Someone who left before the month but is still owed stays listed, outside the month's counts.
  const leftOwed = { ...owedFromOctober, id: 'c', employee_name: 'Left in October', ended_at: '2026-10-31', payments: [] }
  const withLeaver = buildSalaryPlanPeople({ ...input, salaryProfiles: [owedFromOctober, leftOwed] })
  const leaver = withLeaver.people.find(person => person.name === 'Left in October')
  assert.deepEqual([leaver.planned, leaver.paid, leaver.status, leaver.balanceBefore, leaver.balanceEnd], [0, 0, 'none', 9300000, 9300000])
  assert.deepEqual(withLeaver.counts, { paid: 0, partial: 1, unpaid: 0 })
  const catchUp = buildSalaryPlanPeople({ ...input, salaryProfiles: [{ ...owedFromOctober, payments: [
    { id: 'p0', salary_profile_id: 'a', paid_date: '2026-10-20', amount: 1000000 },
    { id: 'p1', salary_profile_id: 'a', paid_date: '2026-11-10', amount: 18000000 },
  ] }] }).people[0]
  // 18 000 000 in November: 9 000 000 is November's, 8 300 000 October's, 700 000 ahead.
  assert.deepEqual([catchUp.planned, catchUp.paid, catchUp.extra, catchUp.extraOlder, catchUp.extraAhead, catchUp.remaining], [9000000, 18000000, 9000000, 8300000, 700000, 0])
  const plan = buildExpensePlan(input)
  const row = plan.rows[0]
  // One employee paid ahead never hides what another is still owed.
  assert.deepEqual([row.planned, row.actual, row.remaining, row.overBy, row.usedPct], [10000000, 6500000, 4000000, 0, 60])
  assert.equal(plan.salaryPaidBeyondMonth, 500000)
  // December, still running on the 14th, takes only December's payment.
  assert.equal(buildSalaryPlanPeople({ ...input, monthStart: '2026-12-01' }).people.find(person => person.name === 'Owed from October').paid, 4000000)
})

test('the total used % counts salaries by what is left, other planned rows by what was paid', () => {
  // Earned 9 000 000 in November; paid 18 000 000 because older salary was settled too.
  const settled = {
    id: 'a', employee_name: 'Settled', joined_at: '2026-10-01',
    rates: [{ id: 'ra', salary_profile_id: 'a', effective_from: '2026-10-01', amount: 300000, daily_amount: 300000, rate_unit: 'daily' }],
    payments: [{ id: 'p1', salary_profile_id: 'a', paid_date: '2026-11-10', amount: 18000000 }],
    bonuses: [], fines: [], absences: [],
  }
  const unpaid = { ...settled, id: 'b', employee_name: 'Unpaid', joined_at: '2026-11-21',
    rates: [{ id: 'rb', salary_profile_id: 'b', effective_from: '2026-11-21', amount: 100000, daily_amount: 100000, rate_unit: 'daily' }], payments: [] }
  const plan = buildExpensePlan({
    monthStart: '2026-11-01', today: '2026-12-14', salaryProfiles: [settled, unpaid],
    monthlyRentUzs: 5000000, monthlyUtilitiesUzs: 5000000,
    expenses: [expense('rent', 2000000, '2026-11-05'), expense('utilities', 8000000, '2026-11-05'), expense('repair', 700000, '2026-11-06')],
  })
  assert.deepEqual(plan.rows.map(row => [row.key, row.usedPct]), [['salaries', 90], ['rent', 40], ['utilities', 160], ['products_bazaar', null], ['repair', null]])
  // 9 000 000 of salary + 2 000 000 rent + 8 000 000 utilities (overspending counts) of 20 000 000.
  assert.equal(plan.totals.planned, 20000000)
  assert.equal(plan.totals.usedPct, 95)
  // The paid figure is still all the money that went out.
  assert.equal(plan.totals.actual, 28700000)
})

test('a deleted employee keeps the month paid but is not in the debt to staff', () => {
  const stays = {
    id: 'a', employee_name: 'Stays', joined_at: '2026-10-01',
    rates: [{ id: 'ra', salary_profile_id: 'a', effective_from: '2026-10-01', amount: 300000, daily_amount: 300000, rate_unit: 'daily' }],
    payments: [{ id: 'p1', salary_profile_id: 'a', paid_date: '2026-11-10', amount: 5000000 }],
    bonuses: [], fines: [], absences: [],
  }
  const gone = { ...stays, id: 'b', employee_name: 'Deleted', ended_at: '2026-11-10', deleted_at: '2026-11-11T09:00:00Z',
    payments: [{ id: 'p2', salary_profile_id: 'b', paid_date: '2026-11-05', amount: 1000000 }] }
  const input = { monthStart: '2026-11-01', today: '2026-12-14' }
  const kept = buildSalaryPlanPeople({ ...input, salaryProfiles: [stays, { ...gone, deleted_at: null }] })
  const detail = buildSalaryPlanPeople({ ...input, salaryProfiles: [stays, gone] })
  for (const key of ['salary', 'planned', 'paid', 'remaining', 'extra', 'balanceBefore']) assert.equal(detail.totals[key], kept.totals[key], key)
  assert.deepEqual(detail.counts, kept.counts)
  const row = detail.people.find(person => person.name === 'Deleted')
  assert.deepEqual([row.deleted, row.paid, row.balanceEnd], [true, 1000000, null])
  const staysOwed = getSalaryBalance(stays, '2026-11-30')
  assert.ok(kept.totals.debt > staysOwed)
  assert.deepEqual([detail.totals.debt, detail.totals.balanceEnd], [staysOwed, staysOwed])
  // With nothing earned or paid in the month there is no row to show.
  const december = buildSalaryPlanPeople({ ...input, monthStart: '2026-12-01', salaryProfiles: [stays, gone] })
  assert.deepEqual(december.people.map(person => person.name), ['Stays'])
})

test('Settings has a Planned expenses tab: rent, utilities and the category plans in one place', () => {
  const settings = readPageSource('src/pages/AdminSettings.jsx')
  const tab = readPageSource('src/components/PlannedExpenseSettings.jsx')
  assert.match(settings, /\{ key: 'planned-expenses', label: nav\.tabs\.plannedExpenses \}/)
  // The tab lives in the URL, so Plan and actual can link straight to it.
  assert.match(settings, /\['checkin-qr', 'planned-expenses'\]\.includes\(searchParams\.get\('tab'\)\)/)
  assert.match(readPageSource('src/pages/AccountingAnalysis.jsx'), /navigate\('\/admin\/settings\?tab=planned-expenses'\)/)
  assert.match(settings, /tab === 'planned-expenses' \? \([\s\S]*?\{fixedCostRows\}[\s\S]*?\{saveBar\}[\s\S]*?<PlannedExpenseSettings/)
  // Rent and utilities are edited once, on that tab.
  assert.equal(settings.split('<SettingRow icon={Home} label={l.monthlyRent}').length, 2)
  assert.equal(settings.split('<SettingRow icon={Zap} label={l.monthlyUtilities}').length, 2)
  // Plans use the shared helpers and reconcile an unknown save before calling it saved.
  assert.match(tab, /loadExpensePlans\(monthStart\)/)
  assert.match(tab, /saveExpensePlan\(monthStart, category, amount\)/)
  assert.match(tab, /saved = await loadExpensePlans\(monthStart\)\.catch\(\(\) => null\)\s*if \(!saved \|\| \(saved\.byCategory\[category\] \|\| 0\) !== amount\) throw error/)
  // A pressed Save shows a spinner and "Saving…"; loading is a content-shaped shimmer.
  for (const source of [tab, readPageSource('src/components/analysis/AnalysisPlan.jsx')]) {
    assert.match(source, /aria-busy=\{(?:state\.)?status === 'saving' \|\| undefined\}/)
    assert.match(source, /<Loader2 size=\{16\} className="animate-spin"/)
  }
  assert.match(tab, /status === 'saving' \? l\.saving/)
  assert.match(tab, /<Shimmer /)
  assert.doesNotMatch(tab, /alert\(|window\.confirm/)
})

test('Financial analysis marks categories and tiles with one shared icon chip', () => {
  const read = file => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8')
  const primitives = read('components/analysis/analysisPrimitives.jsx')
  const plan = read('components/analysis/AnalysisPlan.jsx')
  const css = read('styles/workspace.css')
  assert.match(primitives, /export function categoryVisual\(key\)/)
  assert.match(primitives, /className={`ws-icon-chip /)
  // The colour arrives as --chip, so the dark theme needs no per-colour rule.
  assert.match(primitives, /style={{ '--chip': CHIP_COLORS\[tone\]/)
  assert.match(css, /\.ws-icon-chip \{[^}]*var\(--chip/)
  assert.match(css, /html\[data-theme="dark"\] \.ws-icon-chip/)
  // Table rows and chart rows both take the category's icon; the bar keeps its status colour.
  assert.equal(plan.split('<IconChip {...categoryVisual(row.key)}').length - 1, 2)
  assert.match(plan, /over \? 'bg-\[#c4262c\]' : 'bg-\[#1d7a52\]'/)
})
