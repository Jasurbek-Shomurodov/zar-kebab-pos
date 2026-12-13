import { supabase } from './supabase.js'
import { loadMonthlyEstimateBundle } from './accountingSummary.js'
import { composeSalaryProfiles, SALARY_GROUP_CATEGORY } from './accountingAnalysis.js'
import {
  buildSalaryBonusExpenseRows,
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
// recorded spending; salary counts only what was paid toward this month, so
// an advance or an old debt never reads as this month's plan being used up.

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

export function buildExpensePlan({
  monthStart,
  today,
  salaryProfiles = [],
  expenses = [],
  monthlyRentUzs = 0,
  monthlyUtilitiesUzs = 0,
  plans = null,
}) {
  const monthEnd = getSalaryMonthEndDate(monthStart)
  const status = today > monthEnd ? 'closed' : today < monthStart ? 'future' : 'open'
  const cutoff = status === 'closed' ? monthEnd : status === 'future' ? monthStart : today

  const manual = (expenses || []).filter(row => {
    const date = String(row?.expense_date || '').slice(0, 10)
    return normalizeExpenseEntryType(row?.entry_type) === 'expense' && date >= monthStart && date <= cutoff
  })
  const byCategory = { ...summarizeExpenses(manual).byCategory }
  const salary = getSelectedMonthSalaryOperatingSummary(salaryProfiles, cutoff)
  const bonusTotal = summarizeExpenses(buildSalaryBonusExpenseRows(salaryProfiles, monthStart, cutoff)).total
  // Hand-recorded salary rows (not one-time) are salary money too, outside the payroll plan.
  let recordedSalary = 0
  for (const key of Object.keys(byCategory)) {
    if (key.startsWith('salary_') && key !== 'salary_one_time') {
      recordedSalary += byCategory[key]
      delete byCategory[key]
    }
  }

  const planFor = key => (plans?.byCategory?.[key] > 0 ? plans.byCategory[key] : null)
  const rows = [
    planRow(SALARY_GROUP_CATEGORY, 'payroll', salary.expectedSalaryCost + bonusTotal, salary.appliedPayments + bonusTotal + recordedSalary, false),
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
  totals.usedPct = totals.planned > 0 ? Math.round(((totals.actual - totals.unplanned) / totals.planned) * 1000) / 10 : null

  const shown = new Set(rows.map(row => row.key))
  return {
    monthStart,
    monthEnd,
    status,
    rows,
    totals,
    // Categories that can still get a plan and are not in the table yet.
    addable: PLAN_EDITABLE_CATEGORIES.filter(key => !shown.has(key)),
    // Salary paid this month for earlier months or ahead of it: real cash, outside this month's plan.
    salaryPaidOutsideMonth: salary.excludedPayments,
  }
}
