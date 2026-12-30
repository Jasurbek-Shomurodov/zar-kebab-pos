// The one thing an outside agent can write: a new Daily Bazaar purchase.
// Migration 325 lets an agent token call agent_save_bazaar_purchase only, which can
// add but never edit. A purchase is shown first and saved on a second, confirmed
// call; the same details always carry the same request key, so a repeat never saves
// twice. The image then goes to the Investor group, as for an entry made in the POS.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import {
  BAZAAR_ENTRY_PAYMENT_METHODS, BAZAAR_UNITS, calculateBazaarNormalTotal, isBazaarLinePriceFarFromEstimate, normalizeBazaarProductKey,
  normalizeBazaarText, validateBazaarPurchase,
} from '../../../src/lib/bazaar.js'
import { collectPagedRows } from '../../../src/lib/orderHistory.js'
import { DatasetQueryError, isAccessError, person } from './loaders.js'

export const PAYMENT_KEYS = BAZAAR_ENTRY_PAYMENT_METHODS.map(method => method.key)
export const UNIT_KEYS = BAZAAR_UNITS.map(unit => unit.key)
export const MAX_ENTRY_LINES = 100

const CONVERSIONS = { 'g>kg': 1 / 1000, 'kg>g': 1000, 'ml>l': 1 / 1000, 'l>ml': 1000 }

/** The purchase in the ingredient's own unit, or null when the units cannot be compared. */
function inUnit(quantity, from, to) {
  if (from === to) return quantity
  const factor = CONVERSIONS[`${from}>${to}`]
  return factor ? Math.round(quantity * factor * 1e6) / 1e6 : null
}

async function loadCatalog(dbClient) {
  const products = await collectPagedRows((from, to) => dbClient.from('bazaar_product_catalog')
    .select('product_key,product_name,category,unit,normal_unit_price')
    .eq('is_catalog_managed', true).eq('is_active', true)
    .order('product_name').order('product_key').range(from, to))
  const byName = new Map()
  // Names win over keys: a renamed ingredient keeps its old name as its key.
  for (const product of products) byName.set(product.product_key, product)
  for (const product of products) byName.set(normalizeBazaarProductKey(product.product_name), product)
  return { products, find: name => byName.get(normalizeBazaarProductKey(name)) }
}

async function findBuyer(dbClient, profile, name) {
  if (!name) {
    const { data, error } = await dbClient.from('profiles').select('full_name').eq('id', profile.id).maybeSingle()
    if (error) throw error
    return { id: profile.id, name: person(data?.full_name) }
  }
  const { data, error } = await dbClient.from('profiles')
    .select('id,full_name,role,status').eq('status', 'active').neq('role', 'guest').order('full_name')
  if (error) throw error
  const staff = (data || []).filter(row => person(row.full_name))
  const wanted = normalizeBazaarText(name).toLocaleLowerCase()
  const exact = staff.filter(row => normalizeBazaarText(row.full_name).toLocaleLowerCase() === wanted)
  const found = exact.length ? exact : staff.filter(row => row.full_name.toLocaleLowerCase().includes(wanted))
  if (found.length === 1) return { id: found[0].id, name: found[0].full_name }
  throw new DatasetQueryError(`${found.length ? 'More than one' : 'No'} active staff account matches the buyer "${name}". Ask the person. Accounts: ${staff.map(row => row.full_name).join(', ')}.`)
}

function resolveLines(items, catalog) {
  const problems = []
  let unknown = false
  const lines = items.map((item, index) => {
    const product = catalog.find(item.ingredient)
    if (!product) {
      unknown = true
      problems.push(`Line ${index + 1}: "${item.ingredient}" is not in the ingredient list.`)
      return null
    }
    const quantity = inUnit(item.quantity, item.unit, product.unit)
    if (quantity === null) {
      problems.push(`Line ${index + 1}: ${product.product_name} is bought in ${product.unit}, not ${item.unit}. Ask how many ${product.unit} it was.`)
      return null
    }
    return {
      product_key: product.product_key,
      product_name: product.product_name,
      category: product.category,
      unit: product.unit,
      quantity,
      line_total: item.totalPaid,
      notes: normalizeBazaarText(item.note),
      normal_unit_price: Number(product.normal_unit_price) || 0,
    }
  })
  if (problems.length) {
    const list = catalog.products.map(product => `${product.product_name} (${product.unit})`).join('; ')
    throw new DatasetQueryError([
      'Nothing was saved.', ...problems,
      ...(unknown ? [`Use a name from this list only if it is clearly the same thing, otherwise ask the person. Only an owner can add a new ingredient, on the Ingredients page. Ingredients: ${list}`] : []),
    ].join('\n'))
  }
  return lines
}

const VALIDATION = {
  quantity_required: 'the quantity must be above zero',
  quantity_must_be_whole: 'the quantity must be a whole number for this unit',
  quantity_precision: 'the quantity can have at most three decimals',
  line_total_required: 'the amount paid is missing',
}

const signature = items => items.map(item => `${item.product_key}|${Number(item.quantity)}|${Number(item.line_total)}`).sort().join('\n')

/** The same details give the same key, so a repeated call finds the saved purchase instead of adding another. */
function requestKey(...parts) {
  const hex = createHash('sha256').update(JSON.stringify(parts)).digest('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}

/** Proves that exactly this purchase was shown first: only the preview gives it out. */
const previewCode = (secret, key) => createHmac('sha256', secret).update(`bazaar-preview:${key}`).digest('hex').slice(0, 24)

function isPreviewCode(value, expected) {
  const given = Buffer.from(String(value || ''))
  return given.length === expected.length && timingSafeEqual(given, Buffer.from(expected))
}

async function samePurchases(dbClient, payload) {
  const { data, error } = await dbClient.from('bazaar_purchases')
    .select('request_key,purchase_date,bazaar_purchase_items(product_key,quantity,line_total)')
    .eq('purchase_date', payload.purchase_date)
  if (error) throw error
  const wanted = signature(payload.items)
  return (data || []).filter(row => signature(row.bazaar_purchase_items || []) === wanted)
}

/** What the database says when it refuses a purchase is written for people; anything else stays in the log. */
function saveError(error) {
  if (isAccessError(error)) return error
  if (['P0001', '22007'].includes(error?.code)) return new DatasetQueryError(`Not saved: ${error.message}`)
  if (error?.code) return error
  console.error('[mcp] bazaar save outcome unknown:', error?.message || error)
  return new DatasetQueryError('It is not known whether the purchase was saved. Call again with exactly the same details: it will not be saved twice.')
}

export async function addBazaarPurchase({ dbClient, profile }, input, { today, notify, secret }) {
  // The date is part of the request key: a repeat after midnight must not become another purchase.
  if (input.confirmed && !input.date) {
    throw new DatasetQueryError('Nothing was saved. Give `date` as well: the purchase date the person saw in the preview.')
  }
  const date = input.date || today
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || new Date(`${date}T00:00:00Z`).toJSON()?.slice(0, 10) !== date) {
    throw new DatasetQueryError('Nothing was saved. The date must be a real YYYY-MM-DD date.')
  }
  if (date > today) throw new DatasetQueryError(`Nothing was saved. The date is in the future; today is ${today}.`)

  const [catalog, buyer] = await Promise.all([loadCatalog(dbClient), findBuyer(dbClient, profile, input.buyer)])
  const lines = resolveLines(input.items, catalog)
  const { errors, total } = validateBazaarPurchase({ purchase_date: date, payment_method: input.payment, buyer_profile_id: buyer.id, items: lines })
  if (errors.length) {
    throw new DatasetQueryError(['Nothing was saved.', ...errors.map(error => (
      `${error.index === undefined ? '' : `Line ${error.index + 1}: `}${VALIDATION[error.code] || error.code}.`
    ))].join('\n'))
  }

  const payload = {
    purchase_date: date,
    payment_method: input.payment,
    buyer_profile_id: buyer.id,
    notes: String(input.note || '').trim(),
    items: lines.map(({ normal_unit_price: _price, ...line }) => line),
  }
  const purchase = {
    date,
    payment: input.payment,
    buyer: buyer.name,
    note: payload.notes || null,
    items: lines.map(line => {
      const usualTotal = calculateBazaarNormalTotal(line.quantity, line.normal_unit_price)
      return {
        ingredient: line.product_name,
        quantity: line.quantity,
        unit: line.unit,
        totalPaid: line.line_total,
        usualTotal,
        ...(isBazaarLinePriceFarFromEstimate(line) ? { warning: 'The price is far from usual. Check the quantity and the amount.' } : {}),
      }
    }),
    total,
  }

  const firstKey = requestKey(profile.id, payload)
  const key = input.secondIdenticalPurchase ? requestKey(profile.id, payload, 'second') : firstKey
  const same = await samePurchases(dbClient, payload)
  const saved = same.some(row => row.request_key === firstKey)
  // Someone already entered exactly this: in the POS, or with another agent or note.
  const others = same.some(row => row.request_key !== firstKey)
  const duplicate = saved || others

  if (!input.confirmed) {
    return {
      saved: false,
      purchase,
      previewCode: previewCode(secret, key),
      ...(duplicate ? { possibleDuplicate: 'A purchase with exactly these lines is already saved for this date. Ask whether this is a second one; if so, preview it again with secondIdenticalPurchase: true.' } : {}),
      next: 'Show the person every line, the total, the date, the payment method and the buyer. Only after a clear yes, call again with the same details, this `date` and `previewCode` included, and confirmed: true.',
    }
  }
  if (!isPreviewCode(input.previewCode, previewCode(secret, key))) {
    throw new DatasetQueryError('Nothing was saved. These are not the details the person saw. Call again without `confirmed`, show the new preview, and use its `previewCode` after a yes.')
  }
  if (others && !saved && !input.secondIdenticalPurchase) {
    throw new DatasetQueryError('Nothing was saved. A purchase with exactly these lines is already saved for this date. If the person says this is a second one, preview it again with secondIdenticalPurchase: true.')
  }

  const { data, error } = await dbClient.rpc('agent_save_bazaar_purchase', {
    payload: { ...payload, request_key: key },
  })
  if (error) throw saveError(error)

  let sent = null
  try {
    sent = await notify(profile.id, data.expense_id)
  } catch (caught) {
    console.error('[mcp] bazaar image not sent:', caught?.message || caught)
  }
  return {
    saved: true,
    ...(data.idempotent_replay ? { alreadySaved: 'This purchase was saved before; it was not added again.' } : {}),
    purchase,
    telegramImage: sent?.ok ? 'sent' : sent?.status === 'pending' ? 'being sent' : 'not sent',
    ...(sent?.ok || sent?.status === 'pending' ? {} : { next: 'The purchase is saved, but its image did not reach the Telegram group. Tell the person. Calling again with exactly the same details sends the image without saving twice.' }),
  }
}

/** Sends the image the POS sends for a new purchase. Loaded on demand: it brings the image renderer. */
export async function sendBazaarImage(userId, expenseId) {
  const [{ notifyInvestorExpense }, { getSupabaseAdmin }] = await Promise.all([
    import('../../telegram/employee-notification.js'),
    import('../../telegram/_lib/supabaseAdmin.js'),
  ])
  return notifyInvestorExpense(getSupabaseAdmin(), { id: userId }, expenseId)
}
