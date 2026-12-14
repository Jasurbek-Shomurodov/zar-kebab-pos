import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildFinancialPosition, buildPositionSteps, buildSalaryOwedPeople } from '../src/lib/financialPosition.js'
import { normalizeBusinessDebts } from '../src/lib/businessDebts.js'
import { buildExpensePlan } from '../src/lib/expensePlan.js'
import { buildPaybackSummary } from '../src/lib/accountingAnalysis.js'
import { getTotalSalaryDue } from '../src/lib/expenses.js'
import { readPageSource } from './helpers/sourceGuard.js'

const profile = (id, joined, payments = []) => ({
  id,
  joined_at: joined,
  monthly_salary: 3000000,
  rates: [{ id: `r-${id}`, salary_profile_id: id, effective_from: joined, amount: 3000000, rate_unit: 'monthly' }],
  payments: payments.map(([paid_date, amount], index) => ({ id: `p-${id}-${index}`, salary_profile_id: id, paid_date, amount })),
  bonuses: [],
  fines: [],
  absences: [],
})

// The cook has worked since November and was paid 1 000 000 in November only,
// so part of November is still owed. The waiter joined on 1 December and was
// already paid 3 000 000: more than is earned by the 13th.
const cook = profile('cook', '2026-11-01', [['2026-11-10', 1000000]])
const waiter = profile('waiter', '2026-12-01', [['2026-12-02', 3000000]])
const today = '2026-12-13'
const rentPaid = { entry_type: 'expense', category: 'rent', amount: 7000000, expense_date: '2026-12-05', payment_method: 'cash' }

const noDebts = normalizeBusinessDebts({})

function plan(salaryProfiles) {
  return buildExpensePlan({
    monthStart: '2026-12-01',
    today,
    salaryProfiles,
    expenses: [rentPaid],
    monthlyRentUzs: 24000000,
    monthlyUtilitiesUzs: 8500000,
    plans: null,
  })
}

test('the position is money on hand minus what is owed now minus unrecovered investor money', () => {
  const salaryProfiles = [cook, waiter]
  const payback = buildPaybackSummary({ investorSupport: 500000000, operatingCash: 120000000 }, [])
  const position = buildFinancialPosition({
    today,
    salaryProfiles,
    currentPlan: plan(salaryProfiles),
    allTimeBalance: 10000000,
    payback,
    otherDebts: noDebts,
  })

  // Salary owed is the payroll helpers' own figure: the waiter's advance never offsets the cook.
  assert.equal(position.salaryOwed, getTotalSalaryDue(salaryProfiles, today))
  assert.ok(position.salaryOwed > 0)
  assert.equal(position.salaryArrears, 2000000)
  assert.equal(position.salaryArrears + position.salaryThisMonthOwed, position.salaryOwed)
  assert.ok(position.salaryAdvances > 0 && position.salaryAdvances < 3000000)

  assert.equal(position.rentDue, 17000000)
  assert.equal(position.utilitiesDue, 8500000)
  assert.equal(position.debts, position.salaryOwed + 25500000)
  assert.equal(position.afterDebts, 10000000 - position.debts)
  assert.ok(position.afterDebts < 0)

  assert.deepEqual(position.investor, { invested: 500000000, earnedBack: 120000000, remaining: 380000000, paidBackPct: 24 })
  assert.equal(position.position, position.afterDebts - 380000000)

  const steps = buildPositionSteps(position)
  assert.deepEqual(steps.map(step => step.key), ['cash', 'salaryOwed', 'rentDue', 'utilitiesDue', 'afterDebts', 'investor', 'position'])
  // The ladder adds up: start plus every debt line gives each total.
  const debtSum = keys => steps.filter(step => keys.includes(step.key)).reduce((sum, step) => sum + step.amount, 0)
  assert.equal(steps[0].amount + debtSum(['salaryOwed', 'rentDue', 'utilitiesDue']), position.afterDebts)
  assert.equal(position.afterDebts + debtSum(['investor']), position.position)
})

test('supplier debts and loans come off the position, and salary is listed by person', () => {
  const salaryProfiles = [{ ...cook, employee_name: 'Aziz' }, { ...waiter, profile: { full_name: 'Dilnoza' } }]
  const otherDebts = normalizeBusinessDebts({ debts: [
    { id: 'a', creditor: 'Meat supplier', kind: 'supplier', amount: 12000000 },
    { id: 'b', creditor: 'Bank', kind: 'loan', amount: 50000000 },
  ] })
  const base = { today, salaryProfiles, currentPlan: plan(salaryProfiles), allTimeBalance: 10000000, payback: null }
  const without = buildFinancialPosition({ ...base, otherDebts: noDebts })
  const withDebts = buildFinancialPosition({ ...base, otherDebts })
  assert.equal(withDebts.otherDebtsTotal, 62000000)
  assert.equal(withDebts.debts, without.debts + 62000000)
  assert.equal(withDebts.afterDebts, without.afterDebts - 62000000)
  assert.equal(withDebts.position, without.position - 62000000)
  const steps = buildPositionSteps(withDebts)
  assert.deepEqual(steps.map(step => step.key), ['cash', 'salaryOwed', 'rentDue', 'utilitiesDue', 'supplierDebts', 'loanDebts', 'afterDebts', 'position'])
  assert.equal(steps.slice(0, 6).reduce((sum, step) => sum + step.amount, 0), withDebts.afterDebts)

  // Only people who are owed appear; the waiter was paid ahead. Rows add up to the payroll total.
  assert.deepEqual(withDebts.salaryPeople.map(person => person.name), ['Aziz'])
  const people = buildSalaryOwedPeople([...salaryProfiles, profile('third', '2026-12-01')], today)
  assert.deepEqual(people.map(person => person.id), ['cook', 'third'])
  assert.equal(people[0].arrears, 2000000)
  assert.equal(people[1].arrears, 0)
  assert.ok(people.every(person => person.arrears + person.thisMonth === person.owed))
  assert.equal(people.reduce((sum, person) => sum + person.owed, 0), getTotalSalaryDue([...salaryProfiles, profile('third', '2026-12-01')], today))
  assert.deepEqual(buildSalaryOwedPeople(null, today), [])
})

test('a figure that did not load stays unknown instead of counting as zero', () => {
  const salaryProfiles = [cook]
  const noCash = buildFinancialPosition({ today, salaryProfiles, currentPlan: plan(salaryProfiles), allTimeBalance: null, payback: null, otherDebts: noDebts })
  assert.equal(noCash.cash, null)
  assert.ok(noCash.debts > 0)
  assert.equal(noCash.afterDebts, null)
  assert.equal(noCash.position, null)
  // payback null means the investor never put money in: nothing to pay back.
  assert.equal(noCash.investor.remaining, 0)

  const noSalary = buildFinancialPosition({ today, salaryProfiles: null, currentPlan: null, allTimeBalance: 5000000 })
  assert.equal(noSalary.salaryOwed, null)
  assert.equal(noSalary.rentDue, null)
  assert.equal(noSalary.debts, null)
  assert.equal(noSalary.afterDebts, null)
  assert.equal(noSalary.investor, null)
  assert.equal(noSalary.position, null)
  assert.equal(buildPositionSteps(noSalary).find(step => step.key === 'salaryOwed').amount, null)
  // Debts that could not be read are one unknown line, and no total is claimed.
  assert.equal(buildPositionSteps(noSalary).find(step => step.key === 'otherDebts').amount, null)
  const debtsUnread = buildFinancialPosition({ today, salaryProfiles, currentPlan: plan(salaryProfiles), allTimeBalance: 5000000, payback: null, otherDebts: null })
  assert.ok(debtsUnread.salaryOwed > 0)
  assert.equal(debtsUnread.debts, null)
  assert.equal(debtsUnread.afterDebts, null)
  assert.equal(debtsUnread.position, null)
  assert.deepEqual(buildPositionSteps(null), [])
})

test('with nothing owed the cafe keeps its money and zero lines are dropped', () => {
  const position = buildFinancialPosition({
    today,
    salaryProfiles: [],
    currentPlan: buildExpensePlan({ monthStart: '2026-12-01', today, salaryProfiles: [], expenses: [], monthlyRentUzs: 0, monthlyUtilitiesUzs: 0, plans: null }),
    allTimeBalance: 4000000,
    payback: null,
    otherDebts: noDebts,
  })
  assert.equal(position.debts, 0)
  assert.equal(position.afterDebts, 4000000)
  assert.equal(position.position, 4000000)
  assert.equal(position.salaryAdvances, 0)
  const steps = buildPositionSteps(position)
  assert.deepEqual(steps.map(step => step.key), ['cash', 'salaryOwed', 'afterDebts', 'position'])
  assert.ok(Object.is(steps[1].amount, 0))
})

test('the Financial analysis page draws the position from the shared helper', () => {
  const page = readPageSource('src/pages/AccountingAnalysis.jsx')
  const card = readFileSync(new URL('../src/components/analysis/AnalysisPosition.jsx', import.meta.url), 'utf8')
  const helper = readFileSync(new URL('../src/lib/financialPosition.js', import.meta.url), 'utf8')
  assert.match(page, /buildFinancialPosition\(/)
  assert.match(page, /<PositionCard\s+position=\{financialPosition\}\s+loading=\{positionLoading\}/)
  // Monthly shows only the picked month: the position (today, since opening)
  // is the first thing on the Overall tab and is neither drawn nor loaded on Monthly.
  assert.match(page, /\{overall \? \(\s+<>\s+<PositionCard/)
  assert.match(page, /\{!overall && \(\s+<PlanVsActualCard/)
  assert.equal(page.match(/<PositionCard/g).length, 1)
  assert.match(page, /if \(!overall\) return undefined\s+let active = true\s+const key = positionKey/)
  assert.match(page, /if \(!overall\) return undefined\s+let active = true\s+setDebts\(/)
  assert.match(page, /loadExpensePlanMonth\(currentMonth\)/)
  assert.doesNotMatch(card, /posMonth|position\.month/)
  assert.match(page, /payback: growth\.cashflow \? payback : undefined/)
  // The card only draws: salary and payback math stays in the shared helpers.
  assert.match(helper, /getTotalSalaryDue\(salaryProfiles, today\)/)
  assert.doesNotMatch(card, /getSalary|\.reduce\(|payments/)
  assert.match(card, /PositionShimmer/)
  assert.doesNotMatch(card, /animate-spin|alert\(|confirm\(|console\.log/)
  // Owner's ask (14 Dec 2026): the card shows how much was invested, not a
  // position netted with the investment, and the figure opens who invested and when.
  assert.match(card, /buildPositionSteps\(position\)\.filter\(step => step\.key !== 'position'\)/)
  assert.match(card, /label=\{l\.posInvested\}\s+value=\{position\.investor \? formatCurrency\(position\.investor\.invested\) : '—'\}/)
  assert.doesNotMatch(card, /<Tile label=\{l\.posPosition\}/)
  assert.match(card, /step\.key === 'investor' && onOpenInvestor \? \(\s*<button type="button" onClick=\{onOpenInvestor\}/)
  assert.match(page, /onOpenInvestor=\{\(\) => setInvestorAllTimeOpen\(true\)\}/)
  assert.match(page, /<InvestorSupportAllTimeDialog\s+today=\{todayDate\}/)
  // Every entry since opening, paged past the 1000-row cap.
  const plan = readFileSync(new URL('../src/lib/expensePlan.js', import.meta.url), 'utf8')
  assert.match(plan, /export async function loadAllInvestorSupport\(today, options = \{\}\) \{[\s\S]*?collectPagedRows\(\(from, to\) => dbClient\.from\('expenses'\)[\s\S]*?\.eq\('entry_type', 'income'\)\.eq\('category', 'investor_support'\)\s*\.order\('id'\)\.range\(from, to\)\)/)
})
