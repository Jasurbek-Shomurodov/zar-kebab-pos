import {
  getEstimatedMonthlyExpenseSummary,
  getSalaryBalance,
  getSalaryDue,
  getTotalSalaryDue,
  withoutDeletedEmployees,
} from './expenses.js'
import { spendingGroupOfCategory } from './accountingAnalysis.js'

// Where the cafe stands today (Financial analysis › Overall). Nothing new is measured
// here: it lines up figures the app already has so the gaps are visible.
//   money on hand            the all-time cash remainder (migration 177)
//   − salary owed            earned up to today and not paid yet (payroll helpers),
//                            deleted employee records left out like on Salaries
//   − rent, utilities due    this month's Settings plan minus what is recorded
//   − other debts            suppliers, loans and the rest (businessDebts.js, migration 301)
//   = left after debts
//   − investor money         support not yet earned back (buildPaybackSummary)
//   = position with investment
// A figure that could not be loaded stays null and every sum that needs it is
// null too: a failed read is never shown as zero.

function whole(value) {
  return Math.round(Number(value) || 0)
}

function planRemaining(plan, key) {
  return plan?.rows?.find(row => row.key === key)?.remaining || 0
}

// Who is owed salary today, largest first: per employee, how much comes from
// earlier months and how much was earned this month. The rows add up to the
// payroll total (`getTotalSalaryDue`), because both use `getSalaryDue`.
export function buildSalaryOwedPeople(salaryProfiles = [], today) {
  return withoutDeletedEmployees(salaryProfiles)
    .map(profile => {
      const owed = getSalaryDue(profile, today)
      const arrears = Math.min(owed, getEstimatedMonthlyExpenseSummary([profile], today).employeeArrearsRemaining)
      return {
        id: String(profile?.id || ''),
        name: profile?.employee_name || profile?.profile?.full_name || profile?.profile?.email || '',
        owed,
        arrears,
        thisMonth: owed - arrears,
      }
    })
    .filter(row => row.owed > 0)
    .sort((a, b) => b.owed - a.owed || a.name.localeCompare(b.name))
}

export function buildFinancialPosition({
  today,
  salaryProfiles: allSalaryProfiles = null,
  currentPlan = null,
  allTimeBalance = null,
  payback = undefined,
  // Normalized debts (businessDebts.js). null = could not be read; pass an
  // empty list where the debts list does not exist yet (before migration 301).
  otherDebts = null,
}) {
  const salaryKnown = Array.isArray(allSalaryProfiles)
  const salaryProfiles = salaryKnown ? withoutDeletedEmployees(allSalaryProfiles) : null
  const salaryOwed = salaryKnown ? getTotalSalaryDue(salaryProfiles, today) : null
  const salaryArrears = salaryKnown
    ? Math.min(salaryOwed, getEstimatedMonthlyExpenseSummary(salaryProfiles, today).employeeArrearsRemaining)
    : null
  const salaryPeople = salaryKnown ? buildSalaryOwedPeople(salaryProfiles, today) : null
  // Paid ahead of what is earned: money staff owe back in work, per employee.
  const salaryAdvances = salaryKnown
    ? salaryProfiles.reduce((sum, profile) => sum + Math.max(0, -getSalaryBalance(profile, today)), 0)
    : null
  const rentDue = currentPlan ? planRemaining(currentPlan, 'rent') : null
  const utilitiesDue = currentPlan ? planRemaining(currentPlan, 'utilities') : null
  const otherDebtsTotal = otherDebts ? whole(otherDebts.total) : null
  const debtsKnown = salaryOwed != null && rentDue != null && otherDebtsTotal != null
  const debts = debtsKnown ? salaryOwed + rentDue + utilitiesDue + otherDebtsTotal : null

  const cash = allTimeBalance == null ? null : whole(allTimeBalance)
  const afterDebts = cash != null && debts != null ? cash - debts : null
  // `payback` is undefined while unknown, null when the investor never put money in.
  const investorKnown = payback !== undefined
  const investorRemaining = investorKnown ? whole(payback?.remaining) : null
  const position = afterDebts != null && investorRemaining != null ? afterDebts - investorRemaining : null

  return {
    today,
    cash,
    salaryOwed,
    salaryArrears,
    salaryThisMonthOwed: salaryKnown ? salaryOwed - salaryArrears : null,
    salaryAdvances,
    salaryPeople,
    supplierDebts: otherDebts ? whole(otherDebts.byKind?.supplier) : null,
    loanDebts: otherDebts ? whole(otherDebts.byKind?.loan) : null,
    miscDebts: otherDebts ? whole(otherDebts.byKind?.other) : null,
    otherDebtsTotal,
    rentDue,
    utilitiesDue,
    debts,
    afterDebts,
    investor: investorKnown ? {
      invested: whole(payback?.invested),
      earnedBack: Math.max(0, Math.min(whole(payback?.invested), whole(payback?.generated))),
      remaining: investorRemaining,
      paidBackPct: payback?.paidBackPct ?? null,
    } : null,
    position,
  }
}

// The ladder from money on hand down to the position, for the table and bars.
export function buildPositionSteps(position) {
  if (!position) return []
  const minus = value => (value == null ? null : value ? -value : 0)
  return [
    { key: 'cash', kind: 'start', amount: position.cash },
    { key: 'salaryOwed', kind: 'debt', amount: minus(position.salaryOwed) },
    { key: 'rentDue', kind: 'debt', amount: minus(position.rentDue) },
    { key: 'utilitiesDue', kind: 'debt', amount: minus(position.utilitiesDue) },
    // Unreadable debts show as one unknown line, not three.
    ...(position.otherDebtsTotal == null ? [{ key: 'otherDebts', kind: 'debt', amount: null }] : [
      { key: 'supplierDebts', kind: 'debt', amount: minus(position.supplierDebts) },
      { key: 'loanDebts', kind: 'debt', amount: minus(position.loanDebts) },
      { key: 'miscDebts', kind: 'debt', amount: minus(position.miscDebts) },
    ]),
    { key: 'afterDebts', kind: 'total', amount: position.afterDebts },
    { key: 'investor', kind: 'debt', amount: minus(position.investor?.remaining ?? null) },
    { key: 'position', kind: 'total', amount: position.position },
  ].filter(step => step.kind !== 'debt' || step.amount == null || step.amount !== 0 || step.key === 'salaryOwed')
}

// Month by month (Financial analysis › Overall): the same story as the ladder
// above, one column per month since the cafe opened.
//   income      cafe income + other income of the month
//   investor    investor support recorded in the month
//   spent       everything paid in the month; salaries, rent and utilities
//               are shown apart when the per-category read is available
//   net         income + investor − spent: what the month added to the cash
//   ownerSettled what a closed month settled with the owner (migration 257):
//               a profit taken out is minus, a covered loss is plus. It is
//               part of the all-time remainder, so the months add up to it
//   cashEnd     money on hand at the month's end, walked back from today's
//               all-time remainder through each month's net and settlement
//   salaryOwed  salary earned and not yet paid at the month's end (today for
//               the running month), from the payroll ledger
// `profitRows` come from buildMonthlyProfitRows, `spendingRows` from the
// monthly breakdown (migration 261). Unknown figures stay null, never zero.
export function buildPositionMonths({
  profitRows = [],
  spendingRows = null,
  salaryProfiles = null,
  // Closed months (ownerProfit.js closes). null = could not be read.
  closes = null,
  allTimeBalance = null,
  today = null,
} = {}) {
  const rows = profitRows || []
  if (!rows.length) return null
  const paidByMonth = new Map()
  for (const row of spendingRows || []) {
    const group = spendingGroupOfCategory(row?.category) === 'salaries' ? 'salaries' : String(row?.category || '')
    if (group !== 'salaries' && group !== 'rent' && group !== 'utilities') continue
    const month = paidByMonth.get(row.monthStart) || { salaries: 0, rent: 0, utilities: 0 }
    month[group] += whole(row.amount)
    paidByMonth.set(row.monthStart, month)
  }
  const categoriesKnown = Array.isArray(spendingRows)
  const closesKnown = Array.isArray(closes)
  const settledByMonth = new Map((closes || []).map(close => [close.monthStart, whole(close.settledAmount)]))
  const salaryKnown = Array.isArray(salaryProfiles)
  const months = rows.map(row => {
    const income = whole(row.income)
    const investor = whole(row.investorSupport)
    const spent = whole(row.spent)
    const paid = categoriesKnown ? paidByMonth.get(row.dateFrom) || { salaries: 0, rent: 0, utilities: 0 } : null
    return {
      key: row.key,
      monthStart: row.dateFrom,
      dateTo: row.dateTo,
      current: Boolean(today && today >= row.dateFrom && today <= row.dateTo && row.dateTo === today),
      income,
      investor,
      spent,
      salaries: paid ? paid.salaries : null,
      rent: paid ? paid.rent : null,
      utilities: paid ? paid.utilities : null,
      otherSpent: paid ? spent - paid.salaries - paid.rent - paid.utilities : null,
      net: income + investor - spent,
      // Shown as the effect on the cash: the owner taking profit lowers it.
      ownerSettled: closesKnown ? -(settledByMonth.get(row.dateFrom) || 0) || 0 : null,
      cashEnd: null,
      salaryOwed: salaryKnown ? getTotalSalaryDue(withoutDeletedEmployees(salaryProfiles), row.dateTo) : null,
    }
  })
  // Walk the cash back from today: each month's end is the next month's end minus that month's net.
  let cash = allTimeBalance == null || !closesKnown ? null : whole(allTimeBalance)
  for (let index = months.length - 1; index >= 0; index -= 1) {
    months[index].cashEnd = cash
    if (cash != null) cash -= months[index].net + months[index].ownerSettled
  }
  const sum = key => months.reduce((total, month) => (total == null || month[key] == null ? null : total + month[key]), 0)
  return {
    months,
    // Money on hand before the first shown month: zero when the list starts at the opening.
    cashBefore: cash,
    totals: {
      income: sum('income'),
      investor: sum('investor'),
      spent: sum('spent'),
      salaries: sum('salaries'),
      rent: sum('rent'),
      utilities: sum('utilities'),
      otherSpent: sum('otherSpent'),
      net: sum('net'),
      ownerSettled: sum('ownerSettled'),
      cashEnd: allTimeBalance == null ? null : whole(allTimeBalance),
      salaryOwed: months.at(-1).salaryOwed,
    },
  }
}
