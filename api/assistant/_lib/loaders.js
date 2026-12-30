import {
  loadAccountingDailyIncome,
  loadAccountingMonthlyCashflow,
  loadAccountingPaidOrderSummary,
  loadReportsAccountingBundle,
} from '../../../src/lib/accountingSummary.js'
import {
  getAccountingPageSummaryFromOrderSummary,
  normalizeAccountingPaidOrderSummary,
} from '../../../src/lib/accounting.js'
import {
  buildAccountingPeriodEntries,
  buildDailySpending,
  composeSalaryProfiles,
} from '../../../src/lib/accountingAnalysis.js'
import { summarizeEarnedIncome } from '../../../src/lib/expenses.js'
import { loadStockWriteOffTotals } from '../../../src/lib/stockWriteOffsData.js'
import {
  categoriesTable,
  dailyTable,
  dishSalesTable,
  expensesTable,
  monthlyTable,
  ORDER_DATASETS,
  RANGED_DATASETS,
  summaryTable,
} from '../../../src/lib/assistant/datasets.js'
import { clampMonths, MAX_ORDER_RANGE_DAYS, MAX_RANGE_DAYS, resolveRange } from '../../../src/lib/assistant/ranges.js'

/** A problem with the request the model can fix (bad dates, no access). */
export class DatasetQueryError extends Error {}

/** For outside agents: saved staff names fall back to the account's email when it has no name. */
export const person = name => (name && !String(name).includes('@') ? name : null)

export function isAccessError(error) {
  return error?.code === '42501' || /permission denied|access is required|not allowed/i.test(String(error?.message || ''))
}

/** Accounting's expense rows for a period, salary payments included, with the employees they belong to. */
export async function loadAccountingEntries(dbClient, from, to) {
  const bundle = await loadReportsAccountingBundle({ dateFrom: from, dateTo: to }, { dbClient })
  if (!bundle) throw new DatasetQueryError('Accounting data is not available yet (migration 235 is missing).')
  const salaryProfiles = composeSalaryProfiles(
    bundle.salary.profiles,
    [],
    bundle.salary.payments,
    bundle.salary.bonuses,
    [],
    [],
    bundle.salary.team,
  )
  const entries = buildAccountingPeriodEntries({
    expenses: bundle.expenses,
    salaryProfiles,
    employeeMealSnapshots: bundle.employeeMealSnapshots,
  }, from, to)
  return { entries, salaryProfiles }
}

/**
 * Loads assistant datasets with the caller's own Supabase client, so the same
 * RLS and RPC access checks as the Accounting and Reports pages apply.
 * Period loads are memoized for one answer: summary, categories and expenses
 * share the same entries.
 */
export function createDatasetLoader({ dbClient, today }) {
  const cache = new Map()
  const once = (key, load) => {
    if (!cache.has(key)) cache.set(key, load())
    return cache.get(key)
  }

  const accountingEntries = (from, to) => once(`entries:${from}:${to}`, async () => (
    (await loadAccountingEntries(dbClient, from, to)).entries
  ))

  const paidOrderSummary = (from, to) => once(`orders-summary:${from}:${to}`, async () => (
    normalizeAccountingPaidOrderSummary(
      await loadAccountingPaidOrderSummary(from, to, { dbClient, allowLegacyFallback: false }),
      from,
      to,
    )
  ))

  async function buildTable(query, period) {
    switch (query.dataset) {
      case 'summary': {
        // Write-offs (314) are null when not set up or not readable: gross profit then stays as sold.
        const [orderSummary, entries, writeOffs] = await Promise.all([
          paidOrderSummary(period.from, period.to),
          accountingEntries(period.from, period.to),
          loadStockWriteOffTotals(period.from, period.to, { dbClient }),
        ])
        const summary = getAccountingPageSummaryFromOrderSummary(orderSummary, entries, period.from, period.to)
        return summaryTable(summary, orderSummary, writeOffs ? writeOffs.total : null)
      }
      case 'daily': {
        const [incomeDays, entries] = await Promise.all([
          loadAccountingDailyIncome(period.from, period.to, { dbClient }),
          accountingEntries(period.from, period.to),
        ])
        if (incomeDays.some(day => day.order_count === null || day.cost_total === null)) {
          throw new DatasetQueryError('Daily orders and costs are not available yet (migration 321 is missing).')
        }
        const incomeByDate = new Map(incomeDays.map(day => [
          day.date,
          { cafeIncome: day.cafe_income, orderCount: day.order_count, costTotal: day.cost_total },
        ]))
        const spendingDays = buildDailySpending(entries, period.from, period.to)
        const earnedByDate = new Map(spendingDays.map(({ date }) => [
          date,
          summarizeEarnedIncome(entries.filter(entry => entry?.expense_date === date)).total,
        ]))
        return dailyTable(spendingDays, incomeByDate, earnedByDate)
      }
      case 'monthly': {
        const { months } = await loadAccountingMonthlyCashflow(clampMonths(query.months), { dbClient })
        return monthlyTable(months)
      }
      case 'categories': {
        const entries = await accountingEntries(period.from, period.to)
        const summary = getAccountingPageSummaryFromOrderSummary({}, entries, period.from, period.to)
        return categoriesTable(entries, summary.expenseSummary)
      }
      case 'expenses':
        return expensesTable(await accountingEntries(period.from, period.to), query.category)
      case 'dish_sales': {
        // A key no dish has: only the dish totals are needed, not the sale log.
        const { data, error } = await dbClient.rpc('get_reports_dish_sales', {
          p_from: period.from, p_to: period.to, p_table_id: null, p_waiter_name: null, p_dish_key: '__none__',
        })
        if (error) throw error
        return dishSalesTable(data?.dishes)
      }
      default:
        throw new DatasetQueryError(`Unknown dataset ${query.dataset}`)
    }
  }

  /** Returns { table, period } where period is null for undated datasets. */
  async function load(query) {
    let period = null
    if (RANGED_DATASETS.has(query.dataset)) {
      const maxDays = ORDER_DATASETS.has(query.dataset) ? MAX_ORDER_RANGE_DAYS : MAX_RANGE_DAYS
      const range = resolveRange(query.from, query.to, today, maxDays)
      if (range.error) throw new DatasetQueryError(range.error)
      period = range
    }
    try {
      return { table: await buildTable(query, period), period }
    } catch (error) {
      if (error instanceof DatasetQueryError) throw error
      if (isAccessError(error)) throw new DatasetQueryError('This account has no access to that data.')
      throw error
    }
  }

  return { load }
}
