// The Salaries page and employee history for outside agents, from the same
// ledgers and helpers as those pages. Accounting access only (RLS checks again).
import { composeSalaryProfiles, spendingGroupOfCategory } from '../../../src/lib/accountingAnalysis.js'
import { MAX_RANGE_DAYS, resolveRange } from '../../../src/lib/assistant/ranges.js'
import {
  getCurrentSalaryRate,
  getSalaryBalance,
  normalizeExpenseAmount,
  normalizeExpenseEntryType,
  normalizeSalaryRateUnit,
} from '../../../src/lib/expenses.js'
import { getMonthSalaryEarned } from '../../../src/lib/ownerProfit.js'
import { getSalaryLedgerLoadError, loadSalaryRows } from '../../../src/lib/salaryData.js'
import { buildSalaryHistoryEntries } from '../../../src/lib/salaryHistory.js'
import { DatasetQueryError, loadAccountingEntries } from './loaders.js'

const day = value => (value ? String(value).slice(0, 10) : null)
const nameOf = profile => profile.employee_name || profile.profile?.full_name || ''

/** Every worker's complete ledger, former ones too. A part that cannot be read is an error, never a wrong balance. */
export async function loadPayrollProfiles(dbClient) {
  const read = (table, columns = '*') => loadSalaryRows(() => dbClient.from(table).select(columns))
  const [team, profiles, rates, payments, bonuses, fines, absences] = await Promise.all([
    read('profiles', 'id,full_name,role,status'),
    read('employee_salary_profiles'),
    read('employee_salary_rates'),
    read('employee_salary_payments'),
    read('employee_salary_bonuses'),
    read('employee_salary_fines'),
    read('employee_salary_absences'),
  ])
  const error = getSalaryLedgerLoadError([team, profiles, rates, payments, bonuses, absences], fines) || fines.error
  if (error) throw error
  return composeSalaryProfiles(profiles.data, rates.data, payments.data, bonuses.data, fines.data, absences.data, team.data)
}

const rateRow = rate => ({
  amount: normalizeExpenseAmount(rate.amount ?? rate.daily_amount),
  per: normalizeSalaryRateUnit(rate.rate_unit) === 'monthly' ? 'month' : 'day',
  since: day(rate.effective_from),
})

function rateOf(profile, today) {
  const rate = getCurrentSalaryRate(profile, today)
  return rate && rateRow(rate)
}

/** Salary cash in the period per worker, the same rows as Accounting's salary expenses. */
function paidByWorker(entries, profiles) {
  const advances = new Set(profiles.flatMap(profile => profile.payments)
    .filter(payment => payment.payment_kind === 'advance').map(payment => payment.id))
  const paid = new Map()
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
    const sums = paid.get(row.salary_profile_id) || { paid: 0, advances: 0, ordersFromSalary: 0, payments: 0 }
    sums.paid += amount
    sums.payments += 1
    if (row.is_salary_payment && advances.has(row.source_id)) sums.advances += amount
    if (row.payment_method === 'salary') sums.ordersFromSalary += amount
    paid.set(row.salary_profile_id, sums)
  }
  return { paid, oneTimePayments, total }
}

export async function loadSalaries(dbClient, { from, to, worker, today }) {
  const period = resolveRange(from, to, today, MAX_RANGE_DAYS)
  if (period.error) throw new DatasetQueryError(period.error)
  const [{ entries }, profiles] = await Promise.all([
    loadAccountingEntries(dbClient, period.from, period.to),
    loadPayrollProfiles(dbClient),
  ])
  const { paid, oneTimePayments, total } = paidByWorker(entries, profiles)
  const earned = new Map(getMonthSalaryEarned(profiles, period.from, period.to).breakdown.map(row => [row.salary_profile_id, row]))
  const inPeriod = date => day(date) >= period.from && day(date) <= period.to
  const describe = profile => {
    const month = earned.get(profile.id)
    return {
      worker: nameOf(profile),
      job: profile.job_function || null,
      // Deleted on the Salaries page: only the history remains.
      status: profile.deleted_at ? 'deleted' : profile.is_active === false ? 'inactive' : 'active',
      ...(paid.get(profile.id) || { paid: 0, advances: 0, ordersFromSalary: 0, payments: 0 }),
      basePay: month?.base || 0,
      bonuses: month?.bonuses || 0,
      fines: month?.fines || 0,
      absentDays: profile.absences.filter(absence => inPeriod(absence.absence_date)).length,
      rateToday: rateOf(profile, today),
      // The page shows no balance for a deleted worker.
      balanceToday: profile.deleted_at ? null : getSalaryBalance(profile, today),
    }
  }

  const search = String(worker || '').trim().toLowerCase()
  if (search) {
    const found = profiles.filter(profile => nameOf(profile).toLowerCase().includes(search))
    if (!found.length) throw new DatasetQueryError('No worker has that name. Call get_salaries without `worker` to see the names.')
    return {
      period,
      workers: found.map(profile => ({
        ...describe(profile),
        joined: day(profile.joined_at),
        left: day(profile.ended_at),
        rates: profile.rates.map(rateRow).sort((a, b) => b.since.localeCompare(a.since)),
        history: buildSalaryHistoryEntries(profile).filter(entry => inPeriod(entry.date)).map(entry => ({
          date: entry.date,
          type: entry.paymentKind === 'advance' ? 'advance' : entry.automaticKpi ? 'kpi_bonus' : entry.entryType,
          amount: entry.amount,
          note: entry.detail || null,
          ...(entry.paymentMethod ? { method: entry.paymentMethod } : {}),
        })),
      })),
    }
  }

  const workers = profiles
    .filter(profile => !profile.deleted_at || paid.has(profile.id) || earned.has(profile.id))
    .map(describe)
    .sort((a, b) => b.paid - a.paid || a.worker.localeCompare(b.worker))
  return { period, totalPaid: total, workers, oneTimePayments }
}
