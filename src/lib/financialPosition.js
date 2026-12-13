import { SALARY_GROUP_CATEGORY } from './accountingAnalysis.js'
import {
  getEstimatedMonthlyExpenseSummary,
  getSalaryBalance,
  getTotalSalaryDue,
} from './expenses.js'

// Where the cafe stands today (Financial analysis). Nothing new is measured
// here: it lines up figures the app already has so the gaps are visible.
//   money on hand            the all-time cash remainder (migration 177)
//   − salary owed            earned up to today and not paid yet (payroll helpers)
//   − rent, utilities due    this month's Settings plan minus what is recorded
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

export function buildFinancialPosition({
  today,
  salaryProfiles = null,
  currentPlan = null,
  allTimeBalance = null,
  payback = undefined,
  monthRow = null,
}) {
  const salaryKnown = Array.isArray(salaryProfiles)
  const salaryOwed = salaryKnown ? getTotalSalaryDue(salaryProfiles, today) : null
  const salaryArrears = salaryKnown
    ? Math.min(salaryOwed, getEstimatedMonthlyExpenseSummary(salaryProfiles, today).employeeArrearsRemaining)
    : null
  // Paid ahead of what is earned: money staff owe back in work, per employee.
  const salaryAdvances = salaryKnown
    ? salaryProfiles.reduce((sum, profile) => sum + Math.max(0, -getSalaryBalance(profile, today)), 0)
    : null
  const rentDue = currentPlan ? planRemaining(currentPlan, 'rent') : null
  const utilitiesDue = currentPlan ? planRemaining(currentPlan, 'utilities') : null
  const debtsKnown = salaryOwed != null && rentDue != null
  const debts = debtsKnown ? salaryOwed + rentDue + utilitiesDue : null

  const cash = allTimeBalance == null ? null : whole(allTimeBalance)
  const afterDebts = cash != null && debts != null ? cash - debts : null
  // `payback` is undefined while unknown, null when the investor never put money in.
  const investorKnown = payback !== undefined
  const investorRemaining = investorKnown ? whole(payback?.remaining) : null
  const position = afterDebts != null && investorRemaining != null ? afterDebts - investorRemaining : null

  const salaryRow = currentPlan?.rows?.find(row => row.key === SALARY_GROUP_CATEGORY)
  return {
    today,
    cash,
    salaryOwed,
    salaryArrears,
    salaryThisMonthOwed: salaryKnown ? salaryOwed - salaryArrears : null,
    salaryAdvances,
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
    // What the month's plan still expects to be paid by its last day.
    monthStillToPay: currentPlan ? currentPlan.totals.remaining : null,
    monthSalaryStillToPay: salaryRow ? salaryRow.remaining || 0 : null,
    month: monthRow ? {
      earned: whole(monthRow.income),
      spent: whole(monthRow.spent),
      result: whole(monthRow.income) - whole(monthRow.spent),
      investorSupport: whole(monthRow.investorSupport),
    } : null,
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
    { key: 'afterDebts', kind: 'total', amount: position.afterDebts },
    { key: 'investor', kind: 'debt', amount: minus(position.investor?.remaining ?? null) },
    { key: 'position', kind: 'total', amount: position.position },
  ].filter(step => step.kind !== 'debt' || step.amount == null || step.amount !== 0 || step.key === 'salaryOwed')
}
