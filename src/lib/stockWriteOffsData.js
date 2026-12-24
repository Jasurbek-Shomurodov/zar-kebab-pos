import { supabase } from './supabase.js'
import {
  isMissingStockWriteOffRpc,
  normalizeStockWriteOff,
  normalizeStockWriteOffs,
  normalizeStockWriteOffTotals,
} from './stockWriteOffs.js'

// Supabase calls for stock write-offs (migration 314). The math and the rules
// live in stockWriteOffs.js.

export function newStockWriteOffId() {
  return globalThis.crypto.randomUUID()
}

export async function loadStockWriteOffs(dateFrom, dateTo, options = {}) {
  const dbClient = options.dbClient || supabase
  let request = dbClient.rpc('get_stock_write_offs', { p_date_from: dateFrom, p_date_to: dateTo })
  if (options.signal) request = request.abortSignal(options.signal)
  const { data, error } = await request
  if (error) throw error
  return normalizeStockWriteOffs(data || {})
}

// The caller makes the id, so sending the same write-off again changes nothing.
export async function saveStockWriteOff(id, writeOff, options = {}) {
  const dbClient = options.dbClient || supabase
  let request = dbClient.rpc('write_off_stock', {
    p_id: id,
    p_kind: writeOff.kind,
    p_write_off_date: writeOff.date,
    p_quantity: writeOff.quantity,
    p_reason: writeOff.reason,
    p_note: writeOff.note || '',
    p_product_key: writeOff.kind === 'ingredient' ? writeOff.productKey : null,
    p_menu_item_id: writeOff.kind === 'product' ? writeOff.menuItemId : null,
    p_variant_group_id: writeOff.variantGroupId || '',
    p_variant_option_id: writeOff.variantOptionId || '',
  })
  if (options.signal) request = request.abortSignal(options.signal)
  const { data, error } = await request
  if (error) throw error
  return normalizeStockWriteOff(data || {})
}

export async function cancelStockWriteOff(id, note = '', options = {}) {
  const dbClient = options.dbClient || supabase
  let request = dbClient.rpc('cancel_stock_write_off', { p_id: id, p_note: note })
  if (options.signal) request = request.abortSignal(options.signal)
  const { data, error } = await request
  if (error) throw error
  return normalizeStockWriteOff(data || {})
}

// Write-off value for a money page. null = not known (the migration is not
// applied yet, or the read failed): the page then shows its figure without
// write-offs and does not print a zero.
export async function loadStockWriteOffTotals(dateFrom, dateTo, options = {}) {
  const dbClient = options.dbClient || supabase
  try {
    let request = dbClient.rpc('get_stock_write_off_totals', { p_date_from: dateFrom, p_date_to: dateTo })
    if (options.signal) request = request.abortSignal(options.signal)
    const { data, error } = await request
    if (error) throw error
    return normalizeStockWriteOffTotals(data || {})
  } catch (error) {
    if (!isMissingStockWriteOffRpc(error) && error?.code !== '42501' && error?.name !== 'AbortError') {
      console.error('Stock write-off totals failed to load', error)
    }
    return null
  }
}
