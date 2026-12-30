// The Reports and Financial analysis figures for outside agents, from the same
// readers and helpers as those pages. Read only; salaries only as one total.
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
import { buildOwnerProfitMonths, loadOwnerProfitData } from '../../../src/lib/ownerProfit.js'
import { DatasetQueryError, person } from './loaders.js'
import { loadPayrollProfiles } from './payrollData.js'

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
    byWaiter: (overview.waiters || []).map(row => ({ waiter: person(row.name) || 'Unknown', ...sales(row), items: number(row.items) })),
    byMenuCategory: (items.by_category || []).map(row => ({
      category: names.get(row.category_id) || 'Uncategorized', itemRevenue: number(row.revenue), quantity: number(row.qty),
    })),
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
    ownerProfit: async () => {
      const [data, salaryProfiles] = await Promise.all([loadOwnerProfitData(options), loadPayrollProfiles(dbClient)])
      return buildOwnerProfitMonths({ ...data, salaryProfiles }).map(row => ({
        month: row.monthStart.slice(0, 7), status: row.status, income: row.income, costs: row.costs, mealCorrection: row.mealCorrection || 0,
        salaryEarned: row.salaryEarned, investorSupport: row.investorSupport, ownerProfit: row.ownerProfit, marginPct: row.marginPct,
        carriedFromLastMonth: row.carriedIn, carriedToNextMonth: row.carriedOut,
      }))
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
