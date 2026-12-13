// Names of the employees whose salary paid a bill (orders settled from salary, 210).
// Only names travel: get_order_salary_payers (298) returns no amounts or balances.
import { useEffect, useState } from 'react'
import { supabase } from './supabase.js'
import { getOrderPaymentBreakdown } from './analytics.js'

const MISSING_RPC_CODES = ['PGRST202', '42883']

export function orderHasSalaryTender(order) {
  return getOrderPaymentBreakdown(order).some(row => row.method === 'salary' && row.amount > 0)
}

// Every order id an order row stands for (Reports merges a table's orders into one row).
export function orderRowIds(order) {
  if (!order) return []
  const ids = order._mergedIds?.length ? order._mergedIds : [order.id]
  return ids.filter(Boolean).map(String)
}

// Joins the names for one order row, in a stable order, without repeats.
export function salaryPayerName(payers, order) {
  if (!payers || !order) return ''
  const names = new Set()
  for (const id of orderRowIds(order)) {
    for (const name of payers.get(id) || []) names.add(name)
  }
  return [...names].sort((a, b) => a.localeCompare(b)).join(', ')
}

export async function loadOrderSalaryPayers(orderIds) {
  const ids = [...new Set((orderIds || []).filter(Boolean).map(String))]
  const payers = new Map()
  if (ids.length === 0) return payers
  for (let start = 0; start < ids.length; start += 500) {
    const { data, error } = await supabase.rpc('get_order_salary_payers', { requested_order_ids: ids.slice(start, start + 500) })
    if (error) {
      // Before migration 298 is applied the tender still shows, only without a name.
      if (MISSING_RPC_CODES.includes(error.code)) return payers
      throw error
    }
    for (const row of data || []) {
      const list = payers.get(row.order_id) || []
      if (!list.includes(row.employee_name)) list.push(row.employee_name)
      payers.set(row.order_id, list)
    }
  }
  return payers
}

// Loads names for the given order ids. A failed read leaves the plain
// "From salary" label; the name is extra detail, never a figure.
export function useSalaryPayersForOrderIds(orderIds) {
  const key = [...new Set((orderIds || []).filter(Boolean).map(String))].sort().join('|')
  const [payers, setPayers] = useState(() => new Map())

  useEffect(() => {
    if (!key) return undefined
    let cancelled = false
    loadOrderSalaryPayers(key.split('|'))
      .then(result => { if (!cancelled) setPayers(result) })
      .catch(error => { if (!cancelled) console.error('[orders] salary payer names load failed:', error) })
    return () => { cancelled = true }
  }, [key])

  return payers
}

// Same, for order rows: only the rows paid from salary are looked up.
export function useOrderSalaryPayers(orders) {
  return useSalaryPayersForOrderIds((orders || []).filter(orderHasSalaryTender).flatMap(orderRowIds))
}
