import { useEffect, useState } from 'react'
import { loadAccountingMonthlyCashflow } from './accountingSummary.js'
import { CARRY_START_MONTH } from './carryStart.js'
import { addLocalDateDays } from './expenses.js'
import { formatCurrency } from './formatCurrency.js'
import { isMissingPaymentFeesRpc, loadPaymentFees } from './paymentFees.js'
import { withReadTimeout } from './writeTimeout.js'

// What earlier months pass on to a period, counted from September 2026 (the
// owner's choice, 31 Dec 2026). It is shown beside a period's own result and
// never changes it. Months come from the shared cash-flow RPC (229/296).
// Financial analysis "Left" also subtracts estimated bank fees (278), so its
// carry loads them too (`withFees`); Reports has no fees in its result.

function monthsSince(startMonth, today) {
  const [startYear, startNumber] = startMonth.split('-').map(Number)
  const [year, number] = today.split('-').map(Number)
  return (year - startYear) * 12 + number - startNumber + 1
}

// A carry belongs to a period that opens with a month: null for any other
// period, for the start month itself and when a month is missing.
// `withInvestor` matches Financial analysis "Left" (all money in); without it,
// Reports "After all expenses".
export function periodTakesCarry(dateFrom, startMonth = CARRY_START_MONTH) {
  return /^\d{4}-\d{2}-01$/.test(String(dateFrom || '')) && dateFrom > startMonth
}

export function getCarriedLeft(months, dateFrom, { withInvestor = false, startMonth = CARRY_START_MONTH } = {}) {
  if (!months || !periodTakesCarry(dateFrom, startMonth)) return null
  const earlier = months.filter(row => row.monthStart >= startMonth && row.monthStart < dateFrom)
  if (earlier.length !== monthsSince(startMonth, dateFrom) - 1) return null
  return earlier.reduce((sum, row) => sum + row.cafeIncome + row.otherIncome + (withInvestor ? row.investorSupport : 0) - row.spent - (row.bankFees || 0), 0)
}

export function formatSignedCurrency(value) {
  return value ? `${value > 0 ? '+' : '−'}${formatCurrency(Math.abs(value))}` : formatCurrency(0)
}

export async function loadCarryMonths(today, { withFees = false, ...options } = {}) {
  const count = monthsSince(CARRY_START_MONTH, today)
  const { months } = await withReadTimeout(() => loadAccountingMonthlyCashflow(count, options), 'MONTH_CARRY')
  return withFees ? addBankFees(months, today, options) : months
}

// The fee RPC covers at most 400 days a call. Before migration 278 the page
// counts no fees, so neither does the carry.
async function addBankFees(months, today, options) {
  const ranges = []
  for (let from = CARRY_START_MONTH; from <= today; from = addLocalDateDays(from, 365)) {
    const to = addLocalDateDays(from, 364)
    ranges.push([from, to < today ? to : today])
  }
  let fees
  try {
    fees = await withReadTimeout(() => Promise.all(ranges.map(([from, to]) => loadPaymentFees(from, to, options))), 'MONTH_CARRY_FEES')
  } catch (error) {
    if (isMissingPaymentFeesRpc(error)) return months
    throw error
  }
  const byMonth = {}
  for (const day of fees.flatMap(part => part.days)) {
    const key = `${day.date.slice(0, 7)}-01`
    byMonth[key] = (byMonth[key] || 0) + day.cardFee + day.terminalFee
  }
  return months.map(row => ({ ...row, bankFees: byMonth[row.monthStart] || 0 }))
}

// { status: 'loading' | 'ready' | 'error' | 'off', months }. `reloadKey` is the
// page's own refresh, which also retries a failed load.
export function useCarryMonths(today, { enabled = true, withFees = false, reloadKey = 0 } = {}) {
  const [state, setState] = useState({ status: 'loading', months: null })
  useEffect(() => {
    if (!enabled) {
      setState({ status: 'off', months: null })
      return undefined
    }
    let active = true
    setState(current => ({ ...current, status: 'loading' }))
    loadCarryMonths(today, { withFees })
      .then(months => { if (active) setState({ status: 'ready', months }) })
      .catch(() => { if (active) setState({ status: 'error', months: null }) })
    return () => { active = false }
  }, [today, enabled, withFees, reloadKey])
  return state
}

export const CARRY_LABELS = {
  uz: { from: 'Oldingi oylardan (2026-yil sentabrdan)', total: 'Oldingi oylar bilan', noInvestor: 'Investor yordamisiz.', own: 'Shu davr', earlier: 'oldingi oylar', failed: 'Oldingi oylar qoldig‘ini yuklab bo‘lmadi. Sahifani yangilang.' },
  ru: { from: 'С прошлых месяцев (с сентября 2026)', total: 'Вместе с прошлыми месяцами', noInvestor: 'Без поддержки инвестора.', own: 'Этот период', earlier: 'прошлые месяцы', failed: 'Не удалось загрузить остаток прошлых месяцев. Обновите страницу.' },
  en: { from: 'From earlier months (since September 2026)', total: 'Together with earlier months', noInvestor: 'Without investor support.', own: 'This period', earlier: 'earlier months', failed: 'Could not load what earlier months carried over. Refresh the page.' },
}
