import { supabase } from './supabase.js'
import { loadSalaryRows } from './salaryData.js'
import { summarizeEarnedIncome } from './expenses.js'

/**
 * Earned income recorded in Accounting (Uzum, Yandex, catering) between two
 * Tashkent dates: { total, byCategory, byMethod, byDate }. Only the few income
 * rows are read; RLS returns them to people with Accounting access. Throws on
 * failure, so the page decides how to show that.
 */
export async function loadEarnedIncome(dateFrom, dateTo, { dbClient = supabase } = {}) {
  const { data, error } = await loadSalaryRows(() => dbClient
    .from('expenses')
    .select('id, entry_type, expense_date, category, payment_method, amount')
    .eq('entry_type', 'income')
    .gte('expense_date', dateFrom)
    .lte('expense_date', dateTo))
  if (error) throw error
  const rows = data || []
  const dates = [...new Set(rows.map(row => row.expense_date))]
  return {
    ...summarizeEarnedIncome(rows),
    byDate: Object.fromEntries(dates.map(date => [date, summarizeEarnedIncome(rows.filter(row => row.expense_date === date)).total])),
  }
}
