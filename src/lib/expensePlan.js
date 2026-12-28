import { supabase } from './supabase.js'
import { collectPagedRows } from './orderHistory.js'
import { loadMonthlyEstimateBundle } from './accountingSummary.js'
import { composeSalaryProfiles, SALARY_GROUP_CATEGORY } from './accountingAnalysis.js'
import {
  buildSalaryBonusExpenseRows,
  buildSalaryPaymentExpenseRows,
  getSalaryAccruedAmount,
  getSalaryBalance,
  getSalaryMonthEndDate,
  getSelectedMonthSalaryOperatingSummary,
  normalizeExpenseAmount,
  normalizeExpenseEntryType,
  summarizeExpenses,
} from './expenses.js'

// Plan and actual for one month (Financial analysis). Three plans already
// exist: payroll (the month's salary cost, the same figure Monthly estimate
// uses), and rent and utilities from Settings. Every other category takes its
// plan from monthly_expense_plans (migration 300). Actuals are the month's
// recorded spending. Salary uses only the selected month on both sides (the
// owner's rule, 14 Dec 2026): what each employee earned in the month against
// the salary paid to them during it, whatever older debt that money settled.

// Categories whose plan the owner types in. Must match migration 300.
export const PLAN_EDITABLE_CATEGORIES = [
  'products_bazaar', 'charcoal', 'equipment', 'tax', 'delivery',
  'marketing', 'repair', 'investment', 'salary_one_time', 'other',
]
export const MAX_PLANNED_AMOUNT = 100000000000
const FIXED_ROWS = [SALARY_GROUP_CATEGORY, 'rent', 'utilities', 'products_bazaar']

function isMissingRpc(error, name) {
  const text = `${error?.message || ''} ${error?.details || ''} ${error?.hint || ''}`
  return error?.code === 'PGRST202' || error?.code === '42883' || text.includes(name)
}

export function isMissingExpensePlansRpc(error) {
  return isMissingRpc(error, 'get_monthly_expense_plans') || isMissingRpc(error, 'set_monthly_expense_plan')
}

export function planMonthStart(date) {
  return `${String(date || '').slice(0, 7)}-01`
}

export function normalizeExpensePlans(data = {}) {
  const byCategory = {}
  const since = {}
  for (const row of Array.isArray(data?.plans) ? data.plans : []) {
    const amount = normalizeExpenseAmount(row?.planned_amount)
    if (!PLAN_EDITABLE_CATEGORIES.includes(row?.category) || amount <= 0) continue
    byCategory[row.category] = amount
    since[row.category] = String(row?.since || '').slice(0, 10)
  }
  return { monthStart: String(data?.month_start || '').slice(0, 10), canEdit: data?.can_edit === true, byCategory, since }
}

export async function loadExpensePlans(monthStart, options = {}) {
  const dbClient = options.dbClient || supabase
  const { data, error } = await dbClient.rpc('get_monthly_expense_plans', { p_month_start: monthStart })
  if (error) throw error
  return normalizeExpensePlans(data || {})
}

// Whole UZS, digits only; an empty field or 0 removes the plan. null = not a valid amount.
export function parsePlannedAmount(value) {
  const digits = String(value ?? '').replace(/\s/g, '')
  if (digits === '') return 0
  if (!/^\d{1,12}$/.test(digits)) return null
  const number = Number(digits)
  return number <= MAX_PLANNED_AMOUNT ? number : null
}

// An upsert on (month, category): saving the same value again is harmless.
export async function saveExpensePlan(monthStart, category, plannedAmount, options = {}) {
  if (!PLAN_EDITABLE_CATEGORIES.includes(category)) throw new Error('This category cannot have a monthly plan')
  const dbClient = options.dbClient || supabase
  const { data, error } = await dbClient.rpc('set_monthly_expense_plan', {
    p_month_start: monthStart,
    p_category: category,
    p_planned_amount: plannedAmount,
  })
  if (error) throw error
  return normalizeExpensePlans(data || {})
}

// The month's expense rows and the full salary ledger in one round trip (the
// Monthly estimate bundle, migration 233). Sales are not needed here, so the
// bundle is asked for no completed sales and a one-day comparison range.
export async function loadExpensePlanMonth(monthStart, options = {}) {
  const monthEnd = getSalaryMonthEndDate(monthStart)
  const bundle = await loadMonthlyEstimateBundle({
    monthStart,
    monthEnd,
    completedSalesTo: null,
    previousStart: monthStart,
    previousEnd: monthStart,
  }, options)
  if (!bundle) throw new Error('get_monthly_estimate is not available')
  const { salary } = bundle
  return {
    monthStart,
    monthEnd,
    expenses: bundle.current.expenses,
    salaryProfiles: composeSalaryProfiles(
      salary.profiles, salary.rates, salary.payments, salary.bonuses, salary.fines, salary.absences, salary.team,
    ),
  }
}

function planRow(key, source, planned, actual, editable) {
  const hasPlan = planned != null && planned > 0
  return {
    key,
    source,
    editable,
    planned: hasPlan ? planned : null,
    actual,
    remaining: hasPlan ? Math.max(0, planned - actual) : null,
    overBy: hasPlan ? Math.max(0, actual - planned) : 0,
    usedPct: hasPlan ? Math.round((actual / planned) * 1000) / 10 : null,
  }
}

// The part of the month a plan is measured over: a finished month in full, a
// running month up to today.
function planWindow(monthStart, today) {
  const monthEnd = getSalaryMonthEndDate(monthStart)
  const status = today > monthEnd ? 'closed' : today < monthStart ? 'future' : 'open'
  return { monthEnd, status, cutoff: status === 'closed' ? monthEnd : status === 'future' ? monthStart : today }
}

function planExpenses(expenses, monthStart, cutoff) {
  return (expenses || []).filter(row => {
    const date = String(row?.expense_date || '').slice(0, 10)
    return normalizeExpenseEntryType(row?.entry_type) === 'expense' && date >= monthStart && date <= cutoff
  })
}

// Hand-recorded salary rows (not one-time) belong to the Salaries row.
function isRecordedSalaryCategory(key) {
  return String(key || '').startsWith('salary_') && key !== 'salary_one_time'
}

// The Salaries row from the employees behind it. Left to pay is the sum of what
// each employee is still short for the month: one employee paid more than they
// earned never hides what another is owed, so it is not planned minus paid.
function salaryPlanRow(salary, recordedSalary) {
  const planned = salary.totals.planned
  const hasPlan = planned > 0
  return {
    key: SALARY_GROUP_CATEGORY,
    source: 'payroll',
    editable: false,
    planned: hasPlan ? planned : null,
    actual: salary.totals.paid + recordedSalary,
    remaining: hasPlan ? salary.totals.remaining : null,
    overBy: 0,
    usedPct: hasPlan ? Math.round(((planned - salary.totals.remaining) / planned) * 1000) / 10 : null,
  }
}

export function buildExpensePlan({
  monthStart,
  today,
  salaryProfiles = [],
  expenses = [],
  monthlyRentUzs = 0,
  monthlyUtilitiesUzs = 0,
  plans = null,
}) {
  const { monthEnd, status, cutoff } = planWindow(monthStart, today)
  const manual = planExpenses(expenses, monthStart, cutoff)
  const byCategory = { ...summarizeExpenses(manual).byCategory }
  const salary = buildSalaryPlanPeople({ monthStart, today, salaryProfiles, expenses })
  // Hand-recorded salary rows (not one-time) are salary money too, outside the payroll plan.
  let recordedSalary = 0
  for (const key of Object.keys(byCategory)) {
    if (isRecordedSalaryCategory(key)) {
      recordedSalary += byCategory[key]
      delete byCategory[key]
    }
  }

  const planFor = key => (plans?.byCategory?.[key] > 0 ? plans.byCategory[key] : null)
  const rows = [
    salaryPlanRow(salary, recordedSalary),
    planRow('rent', 'settings', normalizeExpenseAmount(monthlyRentUzs), byCategory.rent || 0, false),
    planRow('utilities', 'settings', normalizeExpenseAmount(monthlyUtilitiesUzs), byCategory.utilities || 0, false),
    planRow('products_bazaar', 'plan', planFor('products_bazaar'), byCategory.products_bazaar || 0, true),
  ]
  const rest = new Set([...Object.keys(byCategory), ...Object.keys(plans?.byCategory || {})])
  const others = [...rest]
    .filter(key => !FIXED_ROWS.includes(key))
    .map(key => {
      const editable = PLAN_EDITABLE_CATEGORIES.includes(key)
      return planRow(key, 'plan', editable ? planFor(key) : null, byCategory[key] || 0, editable)
    })
    .filter(row => row.planned != null || row.actual > 0)
    .sort((a, b) => Math.max(b.planned || 0, b.actual) - Math.max(a.planned || 0, a.actual) || a.key.localeCompare(b.key))
  rows.push(...others)

  const totals = rows.reduce((sum, row) => ({
    planned: sum.planned + (row.planned || 0),
    actual: sum.actual + row.actual,
    remaining: sum.remaining + (row.remaining || 0),
    overBy: sum.overBy + row.overBy,
    unplanned: sum.unplanned + (row.planned == null ? row.actual : 0),
  }), { planned: 0, actual: 0, remaining: 0, overBy: 0, unplanned: 0 })
  // The total counts each row the way the row itself does: salaries as planned
  // minus left (paying older salary is not using this month's plan), the other
  // planned rows as what was paid, overspending included.
  const used = rows.reduce((sum, row) => {
    if (row.planned == null) return sum
    return sum + (row.key === SALARY_GROUP_CATEGORY ? row.planned - row.remaining : row.actual)
  }, 0)
  totals.usedPct = totals.planned > 0 ? Math.round((used / totals.planned) * 1000) / 10 : null

  const shown = new Set(rows.map(row => row.key))
  return {
    monthStart,
    monthEnd,
    status,
    rows,
    totals,
    // Categories that can still get a plan and are not in the table yet.
    addable: PLAN_EDITABLE_CATEGORIES.filter(key => !shown.has(key)),
    // Salary paid in the month beyond what those employees earned in it
    // (advances, earlier months' salary). It is part of the row's paid amount.
    salaryPaidBeyondMonth: salary.totals.extra,
  }
}

// Behind the Salaries row: each employee's month, from the same payroll
// helpers as the row. `salary` is what their rate gives for the days they were
// employed in the month with no day missed: 9 000 000 for 300 000 a day in a
// 30-day month, and half of that for someone who joined on the 16th. What is
// actually owed for the month, `planned`, is that salary minus the days marked
// absent, plus bonuses, minus fines, so
//   planned = salary - absenceCut + bonuses - fines
// holds for every employee. `paid` is the salary paid to them during the same
// month and nothing else. Planned, paid and left add up to the row (paid
// together with `recordedSalary`: salary typed into Accounting by hand, which
// has no employee). A deleted employee's row keeps the month's figures, so the
// row above never loses money really paid, but carries no balance: the debt to
// staff leaves deleted records out, like the Salaries page.
export function buildSalaryPlanPeople({ monthStart, today, salaryProfiles = [], expenses = [] }) {
  const { monthEnd, cutoff } = planWindow(monthStart, today)
  const [year, month] = String(monthStart).split('-').map(Number)
  const dayBefore = new Date(Date.UTC(year, month - 1, 0, 12)).toISOString().slice(0, 10)
  const people = (salaryProfiles || [])
    .map(profile => {
      const summary = getSelectedMonthSalaryOperatingSummary([profile], cutoff)
      const bonuses = summary.accruedBonuses + summarizeExpenses(buildSalaryBonusExpenseRows([profile], monthStart, cutoff)).total
      const planned = summary.expectedSalaryCost + bonuses - summary.accruedBonuses
      // Paid: salary payments dated in the month (to today in a running
      // month), plus bonuses handed over in cash, which are paid as they are given.
      const paid = summarizeExpenses(buildSalaryPaymentExpenseRows([profile], monthStart, cutoff)).total + bonuses - summary.accruedBonuses
      const salary = getSalaryAccruedAmount({ ...profile, absences: [] }, monthStart, monthEnd)
      const absenceCut = salary - summary.projectedSalary
      const absentDays = new Set((profile?.absences || [])
        .map(absence => String(absence?.absence_date || '').slice(0, 10))
        .filter(date => date >= monthStart && date <= monthEnd)).size
      const remaining = Math.max(0, planned - paid)
      const extra = Math.max(0, paid - planned)
      // Salary of earlier months still unpaid when this month began (the signed
      // payroll ledger the day before it). Money paid above the month's salary
      // settles that first; only what is left over is paid ahead.
      // balanceBefore is that ledger, signed (below zero = paid ahead). balanceEnd
      // is everything owed once this month is counted, earlier months included:
      //   balanceEnd = balanceBefore + planned - paid
      // For a finished month that is the ledger at its last day; a running month
      // counts the whole month's salary, like `planned` does.
      const balanceBefore = getSalaryBalance(profile, dayBefore)
      const deleted = Boolean(profile?.deleted_at)
      const balanceEnd = deleted ? null : balanceBefore + planned - paid
      const owedBefore = Math.max(0, balanceBefore)
      const inMonth = planned > 0 || salary > 0 || paid > 0
      const extraOlder = Math.min(extra, owedBefore)
      return {
        id: String(profile?.id || ''),
        name: profile?.employee_name || profile?.profile?.full_name || profile?.profile?.email || '',
        salary,
        absentDays,
        absenceCut,
        bonuses,
        // Fines that lowered this month's salary (never more than the month itself).
        fines: salary - absenceCut + bonuses - planned,
        planned,
        paid,
        remaining,
        // Paid in the month above what was earned in it: older salary, then an advance.
        extra,
        owedBefore,
        balanceBefore,
        balanceEnd,
        deleted,
        // false: nothing earned or paid this month, listed only for an older debt.
        inMonth,
        extraOlder,
        extraAhead: extra - extraOlder,
        paidPct: planned > 0 ? Math.round((Math.min(paid, planned) / planned) * 1000) / 10 : null,
        status: !inMonth ? 'none' : remaining <= 0 ? 'paid' : paid > 0 ? 'partial' : 'unpaid',
      }
    })
    // Someone with no salary this month stays listed while an older salary is unpaid.
    .filter(row => row.inMonth || row.balanceEnd > 0)
    .sort((a, b) => b.remaining - a.remaining || b.planned - a.planned || a.name.localeCompare(b.name))
  const recordedSalary = planExpenses(expenses, monthStart, cutoff)
    .filter(row => isRecordedSalaryCategory(row?.category))
    .reduce((sum, row) => sum + normalizeExpenseAmount(row?.amount), 0)
  const totals = people.reduce((sum, row) => ({
    salary: sum.salary + row.salary,
    absenceCut: sum.absenceCut + row.absenceCut,
    bonuses: sum.bonuses + row.bonuses,
    fines: sum.fines + row.fines,
    planned: sum.planned + row.planned,
    paid: sum.paid + row.paid,
    remaining: sum.remaining + row.remaining,
    extra: sum.extra + row.extra,
    balanceBefore: sum.balanceBefore + row.balanceBefore,
    balanceEnd: sum.balanceEnd + row.balanceEnd,
    // Per employee and never below zero, so one advance cannot hide another debt.
    debt: sum.debt + Math.max(0, row.balanceEnd),
  }), { salary: 0, absenceCut: 0, bonuses: 0, fines: 0, planned: 0, paid: 0, remaining: 0, extra: 0, balanceBefore: 0, balanceEnd: 0, debt: 0 })
  return {
    people,
    totals,
    recordedSalary,
    counts: {
      paid: people.filter(row => row.status === 'paid').length,
      partial: people.filter(row => row.status === 'partial').length,
      unpaid: people.filter(row => row.status === 'unpaid').length,
    },
  }
}

// Behind any other row: the month's recorded payments of that category,
// newest first. They add up to the row's paid amount.
export function buildPlanCategoryPayments({ monthStart, today, expenses = [], category }) {
  const { cutoff } = planWindow(monthStart, today)
  const wanted = category === SALARY_GROUP_CATEGORY ? isRecordedSalaryCategory : key => key === category
  return planExpenses(expenses, monthStart, cutoff)
    .filter(row => wanted(row?.category))
    .map(row => ({
      id: String(row.id),
      date: String(row.expense_date || '').slice(0, 10),
      vendor: row.vendor || '',
      description: row.description || '',
      method: row.payment_method || 'cash',
      amount: normalizeExpenseAmount(row.amount),
    }))
    .filter(row => row.amount > 0)
    .sort((a, b) => b.date.localeCompare(a.date) || b.amount - a.amount)
}

// Investor help received between two dates: income entries recorded as
// investor support, newest first, each with who gave it (the entry's "from"
// field), the note, and who typed it in and when. It is money in, so it is
// never counted as spending or as cafe income.
export function buildInvestorSupport({ dateFrom, dateTo, expenses = [] }) {
  const entries = (expenses || [])
    .filter(row => {
      const date = String(row?.expense_date || '').slice(0, 10)
      return normalizeExpenseEntryType(row?.entry_type) === 'income' && row?.category === 'investor_support' && date >= dateFrom && date <= dateTo
    })
    .map(row => ({
      id: String(row.id),
      date: String(row.expense_date || '').slice(0, 10),
      vendor: String(row.vendor || '').trim(),
      description: String(row.description || '').trim(),
      method: row.payment_method || 'cash',
      amount: normalizeExpenseAmount(row.amount),
      recordedBy: String(row.created_by_name || '').trim(),
      recordedAt: row.created_at || '',
    }))
    .filter(row => row.amount > 0)
    .sort((a, b) => b.date.localeCompare(a.date) || b.amount - a.amount)
  return { entries, total: entries.reduce((sum, row) => sum + row.amount, 0) }
}

// The same entries for the plan's month (to today in a running month).
export function buildPlanInvestorSupport({ monthStart, today, expenses = [] }) {
  const { cutoff } = planWindow(monthStart, today)
  return buildInvestorSupport({ dateFrom: monthStart, dateTo: cutoff, expenses })
}

// Every investor help entry since opening, for the popup behind "Total
// invested". Paged, because PostgREST caps a select at 1000 rows.
export async function loadAllInvestorSupport(today, options = {}) {
  const dbClient = options.dbClient || supabase
  const rows = await collectPagedRows((from, to) => dbClient.from('expenses')
    .select('id, entry_type, expense_date, category, payment_method, amount, vendor, description, created_by_name, created_at')
    .eq('entry_type', 'income').eq('category', 'investor_support')
    .order('id').range(from, to))
  return buildInvestorSupport({ dateFrom: '0000-01-01', dateTo: String(today).slice(0, 10), expenses: rows })
}

// Who gave how much: the entries grouped by their "from" field as it was
// typed (an empty one is its own group), largest first, with each share.
export function groupInvestorSupportByGiver(entries = []) {
  const total = entries.reduce((sum, row) => sum + row.amount, 0)
  const groups = new Map()
  for (const row of entries) {
    const group = groups.get(row.vendor) || { name: row.vendor, amount: 0, count: 0 }
    group.amount += row.amount
    group.count += 1
    groups.set(row.vendor, group)
  }
  return [...groups.values()]
    .map(group => ({ ...group, sharePct: total > 0 ? Math.round((group.amount / total) * 1000) / 10 : 0 }))
    .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name))
}

// The chart view of Plan and actual: rows that have a plan, most left to pay
// first (a row over its plan comes before all of them), and spending that has
// no plan, largest first, each with its share of the largest one for the bar.
export function buildPlanProgress(rows = []) {
  const planned = (rows || [])
    .filter(row => row.planned != null)
    .sort((a, b) => b.overBy - a.overBy || b.remaining - a.remaining || b.planned - a.planned)
  const loose = (rows || []).filter(row => row.planned == null && row.actual > 0).sort((a, b) => b.actual - a.actual)
  const max = loose[0]?.actual || 0
  return {
    planned,
    unplanned: loose.map(row => ({ ...row, sharePct: max > 0 ? Math.round((row.actual / max) * 1000) / 10 : 0 })),
    unplannedTotal: loose.reduce((sum, row) => sum + row.actual, 0),
  }
}
