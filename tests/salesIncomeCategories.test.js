import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { getAccountingHistoryPageSummary, getAccountingPageSummaryFromOrderSummary, groupAccountingHistoryRows } from '../src/lib/accounting.js'
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, expenseCategoryLabel } from '../src/lib/expenses.js'

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')
const migration = read('../migrations/322_sales_income_categories.sql')

test('Uzum, Yandex and catering count as earned income, apart from investor support', () => {
  const income = (category, amount) => ({ entry_type: 'income', category, amount, expense_date: '2026-12-10', payment_method: 'card' })
  const summary = getAccountingPageSummaryFromOrderSummary({}, [
    income('investor_support', 1000), income('uzum_income', 200), income('yandex_income', 30), income('catering_income', 4),
  ], '2026-12-01', '2026-12-31')
  assert.equal(summary.investorSupportTotal, 1000)
  assert.equal(summary.otherIncomeTotal, 234)
  assert.equal(summary.netIncome, 1234)
  assert.equal(summary.expenseSummary.total, 0)
  assert.equal(expenseCategoryLabel('catering_income', 'ru'), 'Кейтеринг')
  assert.equal(expenseCategoryLabel('catering_income', 'uz'), 'Ketring')
})

test('All accounting totals the new income per period and per day', () => {
  const rows = [
    { entry_type: 'income', category: 'investor_support', amount: 1000, expense_date: '2026-12-10' },
    { entry_type: 'income', category: 'catering_income', amount: 500, expense_date: '2026-12-10' },
  ]
  assert.equal(getAccountingHistoryPageSummary(rows, [], '2026-12-01', '2026-12-31').otherIncomeTotal, 500)
  const [day] = groupAccountingHistoryRows(rows, rows, [])
  assert.equal(day.investorIncome, 1000)
  assert.equal(day.otherIncome, 500)
})

test('the database accepts every category the app can write and still rejects unknown ones', async () => {
  const db = new PGlite()
  await db.exec("create table public.expenses (category text constraint expenses_category_check check (category in ('other')))")
  await db.exec(migration)
  // employee_meals rows are calculated, never stored.
  for (const { key } of [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES, { key: 'other_income' }].filter(item => item.key !== 'employee_meals')) {
    await db.query('insert into public.expenses values ($1)', [key])
  }
  await assert.rejects(db.query("insert into public.expenses values ('unknown')"), /expenses_category_check/)
  await db.close()
})

test('only investor support is announced in the Investor group', () => {
  assert.match(read('../src/pages/Expenses.jsx'), /if \(payload\.category === 'investor_support'\) try \{\s+await notifyInvestorIncome/)
})
