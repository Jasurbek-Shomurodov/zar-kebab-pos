// The Reports and Financial analysis figures for outside agents, from the same
// readers and helpers as those pages, and salaries paid per worker. Read only.
import {
  loadAccountingAllTimeBalance,
  loadAccountingMonthlyBreakdown,
} from '../../../src/lib/accountingSummary.js'
import { groupSalaryCategories, spendingGroupOfCategory } from '../../../src/lib/accountingAnalysis.js'
import { MAX_RANGE_DAYS, clampMonths, resolveRange } from '../../../src/lib/assistant/ranges.js'
import { breakEvenTargetForPeriod, loadBreakEvenTargetHistory, loadLatestDailyBreakEven } from '../../../src/lib/breakEvenTarget.js'
import { loadBusinessDebts } from '../../../src/lib/businessDebts.js'
import { loadExpensePlans, planMonthStart } from '../../../src/lib/expensePlan.js'
import { localizedText } from '../../_lib/posMenu.js'
import { normalizeExpenseAmount, normalizeExpenseEntryType } from '../../../src/lib/expenses.js'
import { DatasetQueryError, isAccessError, loadAccountingEntries } from './loaders.js'

const number = value => Number(value) || 0

async function callReport(dbClient, name, period) {
  const { data, error } = await dbClient.rpc(name, {
    p_from: period.from, p_to: period.to, p_table_id: null, p_waiter_name: null,
  })
  if (error) throw error
  return data || {}
}

/** Reports page: totals and breakdowns of paid orders for a period. */
export async function loadSalesReport(dbClient, { from, to, today, lang }) {
  const period = resolveRange(from, to, today, MAX_RANGE_DAYS)
  if (period.error) throw new DatasetQueryError(period.error)
  const [overview, items, categories] = await Promise.all([
    callReport(dbClient, 'get_reports_overview', period),
    callReport(dbClient, 'get_reports_item_sales', period),
    // Deleted categories too: old sales still belong to them.
    dbClient.from('menu_categories').select('id,name_uz,name_ru,name_en'),
  ])
  if (categories.error) throw categories.error
  const names = new Map((categories.data || []).map(row => [row.id, localizedText(row, 'name', lang)]))
  const sales = row => ({ revenue: number(row.revenue), orders: number(row.orders) })
  return {
    period,
    totals: {
      ...sales(overview.kpi || {}),
      paidWithLoyalty: number(overview.kpi?.loyalty),
      cashbackIssued: number(overview.cashback),
      cancelledOrders: number(overview.cancelled_count),
    },
    byPaymentMethod: (overview.payment_methods || []).map(row => ({ method: row.method, revenue: number(row.revenue) })),
    byOrderType: (overview.order_types || []).map(row => ({ type: row.type, ...sales(row), items: number(row.items) })),
    byPriceMode: (overview.price_modes || []).map(row => ({ mode: row.mode, ...sales(row) })),
    byHour: (overview.hourly || []).map(row => ({ hour: number(row.hour), ...sales(row) })),
    byWaiter: (overview.waiters || []).map(row => ({ waiter: row.name, ...sales(row), items: number(row.items) })),
    byMenuCategory: (items.by_category || []).map(row => ({
      category: names.get(row.category_id) || 'Uncategorized', itemRevenue: number(row.revenue), quantity: number(row.qty),
    })),
  }
}

/**
 * Salary paid to each worker in a period, from the same rows as Accounting's
 * salary expenses, so `total` equals salaryExpenses in the summary dataset.
 */
export async function loadSalariesByWorker(dbClient, { from, to, today }) {
  const period = resolveRange(from, to, today, MAX_RANGE_DAYS)
  if (period.error) throw new DatasetQueryError(period.error)
  const { entries, salaryProfiles } = await loadAccountingEntries(dbClient, period.from, period.to).catch(error => {
    throw isAccessError(error) ? new DatasetQueryError('This account has no access to that data.') : error
  })
  const profiles = new Map(salaryProfiles.map(profile => [profile.id, profile]))
  const advances = new Set(salaryProfiles.flatMap(profile => profile.payments)
    .filter(payment => payment.payment_kind === 'advance').map(payment => payment.id))
  const workers = new Map()
  const oneTimePayments = []
  let total = 0
  for (const row of entries) {
    const amount = normalizeExpenseAmount(row.amount)
    if (normalizeExpenseEntryType(row.entry_type) !== 'expense' || spendingGroupOfCategory(row.category) !== 'salaries' || amount <= 0) continue
    total += amount
    if (!row.salary_profile_id) {
      oneTimePayments.push({ date: row.expense_date, name: row.vendor || null, description: row.description || null, amount })
      continue
    }
    const worker = workers.get(row.salary_profile_id) || {
      worker: row.vendor, job: profiles.get(row.salary_profile_id)?.job_function || null, paid: 0, advances: 0, ordersFromSalary: 0, payments: 0,
    }
    worker.paid += amount
    worker.payments += 1
    if (row.is_salary_payment && advances.has(row.source_id)) worker.advances += amount
    if (row.payment_method === 'salary') worker.ordersFromSalary += amount
    workers.set(row.salary_profile_id, worker)
  }
  return {
    period,
    total,
    workers: [...workers.values()].sort((a, b) => b.paid - a.paid || a.worker.localeCompare(b.worker)),
    oneTimePayments,
  }
}

/**
 * Financial analysis page. A part that cannot be read is null and named in
 * `unavailable`: a failed read must never look like zero.
 */
export async function loadFinancialAnalysis(dbClient, { months, today }) {
  const options = { dbClient }
  const monthStart = planMonthStart(today)
  const parts = {
    allTimeBalance: () => loadAccountingAllTimeBalance(options),
    monthly: () => loadAccountingMonthlyBreakdown(clampMonths(months), options),
    breakEven: async () => {
      const [history, latest] = await Promise.all([loadBreakEvenTargetHistory(options), loadLatestDailyBreakEven(options)])
      if (!history.length && !latest) throw new Error('no break-even figures')
      return {
        averageDailyTargetThisMonth: history.length ? breakEvenTargetForPeriod(history, monthStart, today, today) : null,
        latestDay: latest && { date: latest.businessDate, cafeIncome: latest.cafeIncome, breakEvenIncome: latest.breakEven },
      }
    },
    expensePlanThisMonth: async () => Object.entries((await loadExpensePlans(monthStart, options)).byCategory)
      .filter(([category]) => spendingGroupOfCategory(category) !== 'salaries')
      .map(([category, planned]) => ({ category, planned })),
    // Not salary, rent or utilities owed: the page adds those from payroll and Settings.
    otherDebts: async () => {
      const { total, debts } = await loadBusinessDebts(options)
      return { total, rows: debts.map(({ creditor, kind, amount, dueDate }) => ({ creditor, kind, amount, dueDate: dueDate || null })) }
    },
  }
  const unavailable = []
  const loaded = Object.fromEntries(await Promise.all(Object.entries(parts).map(async ([key, load]) => {
    try {
      return [key, await load()]
    } catch (error) {
      console.error(`[mcp] ${key} failed:`, error?.message || error)
      unavailable.push(key)
      return [key, null]
    }
  })))

  const { monthly, ...rest } = loaded
  const spending = new Map()
  for (const row of monthly?.spending || []) {
    const month = row.monthStart.slice(0, 7)
    const byCategory = spending.get(month) || {}
    byCategory[row.category] = (byCategory[row.category] || 0) + row.amount
    spending.set(month, byCategory)
  }
  return {
    ...rest,
    monthlySpending: monthly && [...spending].map(([month, byCategory]) => {
      // Staff meals are information only (296), already inside the bazaar spending.
      const { employee_meals: _meals, ...categories } = groupSalaryCategories(byCategory)
      return { month, categories }
    }),
    monthlyOrderIncome: monthly && monthly.income.map(row => ({
      month: row.monthStart.slice(0, 7), orderType: row.orderType, priceMode: row.priceMode, orders: row.orderCount, amount: row.amount,
    })),
    unavailable,
  }
}
