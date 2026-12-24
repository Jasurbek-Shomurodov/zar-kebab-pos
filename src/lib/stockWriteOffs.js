// Stock write-offs (migration 314): goods that are missing, spoiled or damaged.
//
// The money rule every page and Telegram report shares:
//   * Figures built on the cost of what was SOLD (Dashboard net profit,
//     Financial analysis gross profit, the daily Investor report) hold nothing
//     for goods that were never sold, so they subtract the write-off value:
//     profitAfterStockWriteOffs().
//   * Cash figures (Accounting "Left", Reports net income, Monthly estimate,
//     Owner profit) already hold the purchase as an expense, so a write-off is
//     shown there as information and never subtracted a second time.
// Pure: shared by the browser and the Telegram senders.

// Must match migration 314.
export const WRITE_OFF_KINDS = ['ingredient', 'product']
export const WRITE_OFF_REASONS = ['missing', 'spoiled', 'damaged', 'other']
export const MAX_WRITE_OFF_QUANTITY = 1000000
export const MAX_WRITE_OFF_NOTE_LENGTH = 500
export const WRITE_OFF_BACKDATE_DAYS = 3

const REASON_LABELS = {
  missing: { uz: 'Yo‘qolgan', ru: 'Недостача', en: 'Missing' },
  spoiled: { uz: 'Buzilgan', ru: 'Испорчено', en: 'Spoiled' },
  damaged: { uz: 'Shikastlangan', ru: 'Повреждено', en: 'Damaged' },
  other: { uz: 'Boshqa', ru: 'Другое', en: 'Other' },
}

export function writeOffReasonLabel(reason, lang = 'en') {
  const labels = REASON_LABELS[reason] || REASON_LABELS.other
  return labels[lang] || labels.en
}

function toAmount(value) {
  const number = Math.round(Number(value) || 0)
  return number > 0 ? number : 0
}

function names(value) {
  const source = value && typeof value === 'object' ? value : {}
  return { uz: String(source.uz || ''), ru: String(source.ru || ''), en: String(source.en || '') }
}

function pickName(value, lang) {
  return value[lang] || value.ru || value.en || value.uz || ''
}

export function normalizeStockWriteOff(row = {}) {
  return {
    id: String(row?.id || ''),
    date: String(row?.write_off_date || '').slice(0, 10),
    kind: row?.kind === 'product' ? 'product' : 'ingredient',
    productKey: String(row?.product_key || ''),
    menuItemId: String(row?.menu_item_id || ''),
    variantGroupId: String(row?.variant_group_id || ''),
    variantOptionId: String(row?.variant_option_id || ''),
    itemNames: names(row?.item_names),
    variantNames: names(row?.variant_names),
    quantity: Number(row?.quantity) || 0,
    unit: String(row?.unit || ''),
    unitCost: Number(row?.unit_cost) || 0,
    totalValue: toAmount(row?.total_value),
    costSource: String(row?.cost_source || ''),
    reason: WRITE_OFF_REASONS.includes(row?.reason) ? row.reason : 'other',
    note: String(row?.note || ''),
    stockDeducted: toAmount(row?.stock_deducted),
    parentStockDeducted: toAmount(row?.parent_stock_deducted),
    createdByName: String(row?.created_by_name || ''),
    createdAt: String(row?.created_at || ''),
    cancelled: Boolean(row?.cancelled_at),
    cancelledAt: String(row?.cancelled_at || ''),
    cancelledByName: String(row?.cancelled_by_name || ''),
    cancelNote: String(row?.cancel_note || ''),
  }
}

// "Fanta · 0.5 L" in the reader's language, from the names frozen on the row.
export function stockWriteOffName(writeOff, lang = 'en') {
  const item = pickName(writeOff?.itemNames || names(), lang)
  const variant = pickName(writeOff?.variantNames || names(), lang)
  return variant ? `${item} · ${variant}` : item
}

export function normalizeStockWriteOffs(data = {}) {
  const writeOffs = (Array.isArray(data?.write_offs) ? data.write_offs : [])
    .map(normalizeStockWriteOff)
    .filter(row => row.id)
  return {
    writeOffs,
    // Summed from the rows shown, so the list and its total can never disagree.
    total: writeOffs.reduce((sum, row) => sum + (row.cancelled ? 0 : row.totalValue), 0),
  }
}

// The answer of get_stock_write_off_totals: the range total and a per-day lookup.
export function normalizeStockWriteOffTotals(data = {}) {
  const byDate = {}
  for (const day of Array.isArray(data?.days) ? data.days : []) {
    const date = String(day?.date || '').slice(0, 10)
    if (date) byDate[date] = (byDate[date] || 0) + toAmount(day?.total)
  }
  return {
    total: Object.values(byDate).reduce((sum, amount) => sum + amount, 0),
    count: toAmount(data?.count),
    byDate,
  }
}

// Sold-cost profit minus the write-offs of the same period. An unknown profit
// stays unknown; an unknown write-off total (null) leaves the profit as it is.
export function profitAfterStockWriteOffs(profit, writeOffTotal) {
  if (profit == null || !Number.isFinite(Number(profit))) return null
  return Math.round(Number(profit)) - toAmount(writeOffTotal)
}

// A quantity typed with a comma or a dot. null = not a usable quantity.
export function parseWriteOffQuantity(value, { wholeOnly = false } = {}) {
  const text = String(value ?? '').replace(/\s/g, '').replace(',', '.')
  if (!/^\d{1,7}(\.\d{1,3})?$/.test(text)) return null
  const number = Number(text)
  if (!(number > 0) || number > MAX_WRITE_OFF_QUANTITY) return null
  if (wholeOnly && !Number.isInteger(number)) return null
  return number
}

function shiftIsoDate(date, days) {
  const [year, month, day] = date.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10)
}

export function earliestWriteOffDate(today) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(today || '')) ? shiftIsoDate(today, -WRITE_OFF_BACKDATE_DAYS) : ''
}

// A checked write-off form, or the code of the first thing wrong with it.
// `stock` is the count of the chosen product or variant (0 = not counted).
export function validateWriteOffDraft(draft = {}, { today = '', stock = 0, wholeOnly = false, needsVariant = false } = {}) {
  const kind = WRITE_OFF_KINDS.includes(draft.kind) ? draft.kind : ''
  const note = String(draft.note || '').trim()
  const date = String(draft.date || '').slice(0, 10)
  if (!kind) return { error: 'item' }
  if (kind === 'ingredient' ? !draft.productKey : !draft.menuItemId) return { error: 'item' }
  if (kind === 'product' && needsVariant && !draft.variantOptionId) return { error: 'variant' }
  const quantity = parseWriteOffQuantity(draft.quantity, { wholeOnly: kind === 'product' && wholeOnly })
  if (quantity == null) return { error: kind === 'product' && wholeOnly ? 'quantityWhole' : 'quantity' }
  if (kind === 'product' && stock > 0 && quantity > stock) return { error: 'exceedsStock', stock }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || (today && (date > today || date < earliestWriteOffDate(today)))) return { error: 'date' }
  if (!WRITE_OFF_REASONS.includes(draft.reason)) return { error: 'reason' }
  if (note.length > MAX_WRITE_OFF_NOTE_LENGTH) return { error: 'note' }
  return {
    value: {
      kind,
      date,
      quantity,
      reason: draft.reason,
      note,
      productKey: kind === 'ingredient' ? String(draft.productKey) : '',
      menuItemId: kind === 'product' ? String(draft.menuItemId) : '',
      variantGroupId: kind === 'product' && draft.variantOptionId ? String(draft.variantGroupId || '') : '',
      variantOptionId: kind === 'product' ? String(draft.variantOptionId || '') : '',
    },
  }
}

// The database's refusal as a code the page translates at render.
export function stockWriteOffErrorCode(error) {
  const hint = String(error?.hint || '')
  const text = `${error?.message || ''} ${error?.details || ''}`
  if (hint === 'WRITE_OFF_EXCEEDS_STOCK') return { error: 'exceedsStock', stock: Number(error?.details) || 0 }
  if (hint === 'WRITE_OFF_DATE_OUT_OF_RANGE') return { error: 'date' }
  if (hint === 'WRITE_OFF_MONTH_CLOSED' || /accounting_month_closed/.test(text)) return { error: 'monthClosed' }
  if (hint === 'WRITE_OFF_VARIANT_REQUIRED') return { error: 'variant' }
  if (hint === 'WRITE_OFF_ITEM_NOT_FOUND') return { error: 'itemGone' }
  if (hint === 'WRITE_OFF_QUANTITY_INVALID') return { error: 'quantity' }
  if (error?.code === '42501') return { error: 'forbidden' }
  // An earlier attempt with this id reached the database with other data.
  if (/write-off id was already used/i.test(text)) return { error: 'alreadySaved' }
  if (isMissingStockWriteOffRpc(error)) return { error: 'migrationMissing' }
  return { error: 'failed' }
}

export function isMissingStockWriteOffRpc(error) {
  const text = `${error?.message || ''} ${error?.details || ''} ${error?.hint || ''}`
  return error?.code === 'PGRST202' || error?.code === '42883'
    || /(write_off_stock|cancel_stock_write_off|get_stock_write_offs?|get_stock_write_off_totals)/.test(text)
}

// Did a save whose answer was lost reach the database? True only when the
// stored write-off is the one that was sent.
export function stockWriteOffMatchesSaved(saved, id, sent) {
  const stored = saved?.writeOffs?.find(row => row.id === id)
  if (!stored || !sent) return false
  return stored.kind === sent.kind && stored.date === sent.date && stored.quantity === sent.quantity
    && stored.reason === sent.reason && stored.productKey === sent.productKey && stored.menuItemId === sent.menuItemId
    && stored.variantOptionId === sent.variantOptionId
}

function optionLabel(option, lang) {
  return String(option?.[`label_${lang}`] || option?.label_ru || option?.label_en || option?.label_uz || option?.label || option?.name || '')
}

function optionGroupsOf(item) {
  let groups = item?.option_groups ?? item?.optionGroups ?? []
  if (typeof groups === 'string') {
    try { groups = JSON.parse(groups) } catch { groups = [] }
  }
  return Array.isArray(groups) ? groups : []
}

function count(value) {
  return Math.max(0, Math.round(Number(value) || 0))
}

// The variants of a menu product with their shelf counts, hidden ones included:
// stock is counted whether or not a variant is on sale.
export function menuItemStockVariants(item, lang = 'en') {
  return optionGroupsOf(item).flatMap(group => (Array.isArray(group?.options) ? group.options : []).map(option => ({
    groupId: String(group?.id || ''),
    optionId: String(option?.id || ''),
    label: optionLabel(option, lang),
    stock: count(option?.stock_count ?? option?.stockCount),
  }))).filter(variant => variant.optionId && variant.label)
}

// What the admin menu card shows: the product count and every counted variant.
// A count of zero means "not counted", so it is left out.
export function menuItemStockSummary(item, lang = 'en') {
  const product = count(item?.stock_count ?? item?.stockCount)
  const variants = menuItemStockVariants(item, lang).filter(variant => variant.stock > 0)
  return { product, variants, counted: product > 0 || variants.length > 0 }
}

// Written-off value per month ('YYYY-MM') from the per-day totals.
export function stockWriteOffsByMonth(byDate = {}) {
  const months = {}
  for (const [date, total] of Object.entries(byDate || {})) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue
    const value = Math.max(0, Math.round(Number(total) || 0))
    if (value > 0) months[date.slice(0, 7)] = (months[date.slice(0, 7)] || 0) + value
  }
  return months
}
