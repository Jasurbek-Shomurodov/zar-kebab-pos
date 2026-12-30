// Team pages for outside agents: each reader gives what the page of the same
// Team permission shows, read with the caller's own session (RLS checks again).
// Columns are named. Phone numbers, emails, card tokens and Telegram ids stay out.
import { getBazaarPurchaseTotal, normalizeBazaarPurchase } from '../../../src/lib/bazaar.js'
import { MAX_ORDER_RANGE_DAYS, MAX_RANGE_DAYS, resolveRange } from '../../../src/lib/assistant/ranges.js'
import { MODEL_ROW_LIMIT } from '../../../src/lib/assistant/datasets.js'
import { collectPagedRows, getOrderHistoryRangeBounds } from '../../../src/lib/orderHistory.js'
import { FEATURE_DEFINITIONS, featureAccessForProfile, isPublicOnlyRole, normalizeRole } from '../../../src/lib/permissions.js'
import { loadSalaryRows } from '../../../src/lib/salaryData.js'
import { stockWriteOffName } from '../../../src/lib/stockWriteOffs.js'
import { loadStockWriteOffs } from '../../../src/lib/stockWriteOffsData.js'
import { calculateTechCardSummary, normalizeTechCard, techCardStorageKey } from '../../../src/lib/techCards.js'
import { localizedText } from '../../_lib/posMenu.js'
import { DatasetQueryError, person } from './loaders.js'

const MAX_ORDER_DAYS = 7
const MAX_PURCHASE_DETAIL_DAYS = 14

const number = value => Number(value) || 0
const day = value => (value ? String(value).slice(0, 10) : null)
const round = value => (value == null ? null : Math.round(value))

function periodOf({ from, to, today }, maxDays) {
  const period = resolveRange(from, to, today, maxDays)
  if (period.error) throw new DatasetQueryError(period.error)
  return period
}

/** For lists that cover a few days: today unless asked. */
const shortPeriod = (input, maxDays) => periodOf({ ...input, from: input.from ?? input.to ?? input.today }, maxDays)

async function rows(createQuery) {
  const { data, error } = await loadSalaryRows(createQuery)
  if (error) throw error
  return data
}

const limited = list => ({ rowCount: list.length, truncated: list.length > MODEL_ROW_LIMIT, rows: list.slice(0, MODEL_ROW_LIMIT) })

const ORDER_COLUMNS = 'id,order_number,table_id,table_name,order_type,status,payment_status,waiter_name,opened_by_name,price_mode,subtotal,service_fee,total,payment_method,created_at,paid_at,items:order_items(name,quantity,price,status)'

function orderRow(order) {
  return {
    number: order.order_number || order.id,
    table: order.table_name || null,
    type: order.order_type,
    waiter: person(order.waiter_name) || person(order.opened_by_name),
    opened: order.created_at,
    ...(order.paid_at ? { paid: order.paid_at } : {}),
    subtotal: number(order.subtotal),
    serviceFee: number(order.service_fee),
    total: number(order.total),
    ...(order.payment_method ? { payment: order.payment_method } : {}),
    ...(order.payments?.length > 1 ? { splitPayments: order.payments.map(row => ({ method: row.method, amount: number(row.amount) })) } : {}),
    items: (order.items || []).filter(item => item.status !== 'cancelled')
      .map(item => ({ name: item.name, quantity: number(item.quantity), price: number(item.price) })),
  }
}

// Order notes stay out: online orders keep the guest's phone number and address there.
/** Waiter and cashier tables: what is open right now. */
export async function loadOpenTables(dbClient) {
  const [tables, orders] = await Promise.all([
    rows(() => dbClient.from('restaurant_tables').select('id,name,zone_name,capacity,reserved_for_name,reserved_at,reserved_until,is_active')),
    rows(() => dbClient.from('orders').select(ORDER_COLUMNS)
      .is('paid_at', null)
      .or('payment_status.neq.paid,payment_status.is.null')
      .or('status.not.in.(paid,completed,cancelled),status.is.null')),
  ])
  const busy = new Set(orders.map(order => order.table_id).filter(Boolean))
  return {
    tables: tables.filter(table => table.is_active !== false).map(table => ({
      table: table.name,
      zone: table.zone_name || null,
      seats: table.capacity,
      hasOpenOrder: busy.has(table.id),
      ...(table.reserved_at ? { reserved: { for: table.reserved_for_name || null, from: table.reserved_at, until: table.reserved_until } } : {}),
    })),
    openOrders: orders.map(orderRow),
  }
}

/** Paid orders with their dishes, newest first. */
export async function loadPaidOrders(dbClient, input) {
  const period = shortPeriod(input, MAX_ORDER_DAYS)
  const bounds = getOrderHistoryRangeBounds(period.from, period.to)
  const orders = await collectPagedRows((from, to) => dbClient.from('orders')
    .select(`${ORDER_COLUMNS},payments:order_payments(method,amount)`)
    .gte('paid_at', bounds.instantFrom)
    .lt('paid_at', bounds.instantToExclusive)
    .order('paid_at', { ascending: false })
    .order('id')
    .range(from, to))
  return { period, ...limited(orders.filter(order => order.status !== 'cancelled').map(orderRow)) }
}

export async function loadLoyalty(dbClient, input) {
  const period = periodOf(input, MAX_RANGE_DAYS)
  const bounds = getOrderHistoryRangeBounds(period.from, period.to)
  const [cards, transactions] = await Promise.all([
    rows(() => dbClient.from('loyalty_cards').select('id,card_number,customer_name,balance,total_earned,total_redeemed,is_active,cashback_type,created_at')),
    rows(() => dbClient.from('loyalty_transactions').select('id,loyalty_card_id,type,amount,balance_after,reason,created_at')
      .gte('created_at', bounds.instantFrom).lt('created_at', bounds.instantToExclusive)),
  ])
  const byId = new Map(cards.map(card => [card.id, card]))
  return {
    period,
    cards: cards.map(card => ({
      card: card.card_number,
      customer: card.customer_name || null,
      type: card.cashback_type,
      balance: number(card.balance),
      earned: number(card.total_earned),
      used: number(card.total_redeemed),
      active: card.is_active !== false,
    })).sort((a, b) => b.balance - a.balance),
    transactions: limited(transactions
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
      .map(row => ({
        time: row.created_at,
        card: byId.get(row.loyalty_card_id)?.card_number || null,
        type: row.type,
        amount: number(row.amount),
        balanceAfter: number(row.balance_after),
        reason: row.reason || null,
      }))),
  }
}

export async function loadBazaar(dbClient, input) {
  const period = periodOf(input, MAX_ORDER_RANGE_DAYS)
  const purchases = (await rows(() => dbClient.from('bazaar_purchases')
    .select('id,purchase_date,payment_method,buyer_name,notes,total_amount,added_via,bazaar_purchase_items(id,product_key,product_name,category,quantity,unit,line_total,sort_order,notes)')
    .gte('purchase_date', period.from).lte('purchase_date', period.to))).map(normalizeBazaarPurchase)
  const products = new Map()
  for (const item of purchases.flatMap(purchase => purchase.items)) {
    const key = `${item.product_key}:${item.unit}`
    const product = products.get(key) || { product: item.product_name, category: item.category, unit: item.unit, quantity: 0, spent: 0 }
    product.quantity = Math.round((product.quantity + number(item.quantity)) * 1000) / 1000
    product.spent += number(item.line_total)
    products.set(key, product)
  }
  const days = (Date.parse(period.to) - Date.parse(period.from)) / 86_400_000 + 1
  return {
    period,
    total: purchases.reduce((sum, purchase) => sum + getBazaarPurchaseTotal(purchase), 0),
    purchaseCount: purchases.length,
    products: limited([...products.values()].sort((a, b) => b.spent - a.spent)),
    purchases: days > MAX_PURCHASE_DETAIL_DAYS ? null : purchases
      .sort((a, b) => b.purchase_date.localeCompare(a.purchase_date))
      .map(purchase => ({
        date: purchase.purchase_date,
        buyer: person(purchase.buyer_name),
        payment: purchase.payment_method,
        total: getBazaarPurchaseTotal(purchase),
        note: purchase.notes || null,
        addedByAgent: purchase.added_via || null,
        items: purchase.items.map(item => ({ product: item.product_name, quantity: number(item.quantity), unit: item.unit, total: number(item.line_total) })),
      })),
  }
}

/** `view`: prices (the catalog), movement (bought against used by recipes) or write_offs. */
export async function loadIngredients(dbClient, { view, lang, ...input }) {
  if (view === 'prices') {
    const products = await collectPagedRows((from, to) => dbClient.from('bazaar_product_catalog')
      .select('product_key,product_name,category,unit,normal_unit_price,cost_unit_price,cost_price_date,last_purchase_date')
      .eq('is_catalog_managed', true).eq('is_active', true)
      .order('product_name').order('product_key').range(from, to))
    return {
      ingredients: products.map(row => ({
        ingredient: row.product_name,
        category: row.category,
        unit: row.unit,
        usualPrice: row.normal_unit_price,
        costPrice: row.cost_unit_price == null ? null : Number(row.cost_unit_price),
        costPriceDate: day(row.cost_price_date),
        lastBought: day(row.last_purchase_date),
      })),
    }
  }
  const period = periodOf(input, MAX_RANGE_DAYS)
  if (view === 'write_offs') {
    const { writeOffs, total } = await loadStockWriteOffs(period.from, period.to, { dbClient })
    return {
      period,
      total,
      writeOffs: limited(writeOffs.map(row => ({
        date: row.date, kind: row.kind, item: stockWriteOffName(row, lang), quantity: row.quantity, unit: row.unit,
        value: row.totalValue, reason: row.reason, note: row.note || null, by: person(row.createdByName), cancelled: row.cancelled,
      }))),
    }
  }
  const { data, error } = await dbClient.rpc('get_ingredient_movement', { p_date_from: period.from, p_date_to: period.to })
  if (error) throw error
  return {
    period,
    soldItemsWithoutRecipe: number(data?.uncovered_items),
    ingredients: (data?.rows || []).map(row => ({
      ingredient: row.name, category: row.category, unit: row.unit,
      bought: number(row.bought), used: number(row.used), difference: number(row.movement), paid: number(row.paid),
    })),
  }
}

export async function loadInventory(dbClient) {
  const items = await rows(() => dbClient.from('inventory_items').select('id,name,quantity,note,is_active,counted_at,counted_by_name'))
  return {
    items: items.map(item => ({
      item: item.name, quantity: number(item.quantity), note: item.note || null, archived: item.is_active === false,
      counted: day(item.counted_at), countedBy: person(item.counted_by_name),
    })).sort((a, b) => a.item.localeCompare(b.item, 'ru')),
  }
}

/** Portion costs of every dish with a tech card, or the full recipe of the dishes matching `dish`. */
export async function loadTechCardsForAgents(dbClient, { dish, lang }) {
  const [cards, ingredients, components, items, costs] = await Promise.all([
    collectPagedRows((from, to) => dbClient.from('menu_item_tech_cards').select('*').order('menu_item_id').order('variant_option_id').range(from, to)),
    rows(() => dbClient.from('menu_item_tech_card_ingredients').select('*').order('sort_order')),
    rows(() => dbClient.from('menu_item_tech_card_components').select('*').order('sort_order')),
    rows(() => dbClient.from('menu_items').select('id,name_uz,name_ru,name_en,price,option_groups,deleted_at')),
    collectPagedRows((from, to) => dbClient.from('menu_item_costs').select('menu_item_id,cost_price,variant_costs').order('menu_item_id').range(from, to)),
  ])
  const costById = new Map(costs.map(row => [row.menu_item_id, row]))
  const menuItems = items.map(item => ({ ...item, ...costById.get(item.id), id: item.id }))
  const itemById = new Map(menuItems.map(item => [item.id, item]))
  const group = list => {
    const byCard = new Map()
    for (const row of list) {
      const key = techCardStorageKey(row.menu_item_id, row.variant_option_id)
      byCard.set(key, [...(byCard.get(key) || []), row])
    }
    return byCard
  }
  const ingredientsByCard = group(ingredients)
  const componentsByCard = group(components)
  const variantOf = (item, optionId) => (Array.isArray(item.option_groups) ? item.option_groups : [])
    .flatMap(options => options?.options || []).find(option => option.id === optionId)
  const search = String(dish || '').trim().toLowerCase()

  const dishes = cards.flatMap(card => {
    const item = itemById.get(card.menu_item_id)
    if (!item || item.deleted_at) return []
    const names = [item.name_uz, item.name_ru, item.name_en]
    if (search && !names.some(name => String(name || '').toLowerCase().includes(search))) return []
    const variant = card.variant_option_id ? variantOf(item, card.variant_option_id) : null
    const key = techCardStorageKey(card.menu_item_id, card.variant_option_id)
    const recipe = normalizeTechCard({ ...card, ingredients: ingredientsByCard.get(key) || [], components: componentsByCard.get(key) || [] })
    const summary = calculateTechCardSummary(recipe, menuItems)
    const price = number(variant?.price) || number(item.price) + number(variant?.price_delta)
    return [{
      dish: localizedText(item, 'name', lang),
      ...(card.variant_option_id ? { variant: variant ? localizedText(variant, 'label', lang) || String(variant.label || '') : 'removed variant' } : {}),
      price,
      // null: a part of the dish has no cost yet.
      portionCost: round(summary.portionCost),
      ...(search ? {
        portions: summary.portionCount,
        ingredients: summary.ingredients.map(row => ({ name: row.name, quantity: row.quantity, unit: row.unit, unitPrice: row.unitPrice, cost: round(row.lineCost) })),
        parts: summary.components.map(row => ({ dish: row.menuItem ? localizedText(row.menuItem, 'name', lang) : null, quantity: row.quantity, cost: round(row.lineCost) })),
        preparation: recipe.preparation_steps || null,
        notes: recipe.notes || null,
      } : {}),
    }]
  })
  if (search && !dishes.length) throw new DatasetQueryError('No tech card matches that dish. Call get_tech_cards without `dish` to see the names.')
  return { dishes: dishes.sort((a, b) => a.dish.localeCompare(b.dish, 'ru')) }
}

export async function loadTeam(dbClient, lang) {
  const profiles = await rows(() => dbClient.from('profiles').select('id,full_name,email,role,status,feature_access,created_at'))
  const label = key => FEATURE_DEFINITIONS.find(feature => feature.key === key)?.labels[lang] || key
  return {
    members: profiles.filter(profile => !isPublicOnlyRole(profile.role)).map(profile => ({
      name: person(profile.full_name),
      role: normalizeRole(profile.role),
      status: profile.status,
      access: featureAccessForProfile(profile).map(label),
      added: day(profile.created_at),
    })),
  }
}

const AUDIT_FIELDS = ['payment_status', 'status', 'total', 'subtotal', 'service_fee', 'service_rate_pct', 'discount_pct', 'discount_amount', 'payment_method']

/** Changes to orders and payments, newest first. */
export async function loadAudit(dbClient, input) {
  const period = shortPeriod(input, 31)
  const bounds = getOrderHistoryRangeBounds(period.from, period.to)
  const { data, error } = await dbClient.from('order_payment_audit')
    .select(['id', 'order_id', 'actor_id', 'action', 'changed_at', ...AUDIT_FIELDS.flatMap(field => [`old_${field}`, `new_${field}`])].join(','))
    .gte('changed_at', bounds.instantFrom).lt('changed_at', bounds.instantToExclusive)
    .order('changed_at', { ascending: false }).order('id', { ascending: false })
    .limit(MODEL_ROW_LIMIT + 1)
  if (error) throw error
  const changes = data.slice(0, MODEL_ROW_LIMIT)
  const ids = key => [...new Set(changes.map(row => row[key]).filter(Boolean))]
  const [orders, people] = await Promise.all([
    dbClient.from('orders').select('id,order_number,table_name').in('id', ids('order_id')),
    dbClient.from('profiles').select('id,full_name').in('id', ids('actor_id')),
  ])
  if (orders.error || people.error) throw orders.error || people.error
  const orderById = new Map(orders.data.map(row => [row.id, row]))
  const personById = new Map(people.data.map(row => [row.id, row.full_name]))
  return {
    period,
    truncated: data.length > MODEL_ROW_LIMIT,
    changes: changes.map(row => ({
      time: row.changed_at,
      order: orderById.get(row.order_id)?.order_number || row.order_id,
      table: orderById.get(row.order_id)?.table_name || null,
      by: person(personById.get(row.actor_id)),
      action: row.action,
      changed: Object.fromEntries(AUDIT_FIELDS
        .filter(field => row[`old_${field}`] !== row[`new_${field}`])
        .map(field => [field, { from: row[`old_${field}`], to: row[`new_${field}`] }])),
    })),
  }
}

export async function loadSettings(dbClient) {
  const { data, error } = await dbClient.from('business_settings')
    .select('restaurant_name,service_rate_pct,tourist_service_rate_pct,cashback_percent,monthly_rent_uzs,monthly_utilities_uzs,average_daily_employee_meal_uzs,tourist_menu_enabled,public_tourist_prices,past_month_expense_entry,auto_print,auto_print_kitchen_check,receipt_footer')
    .eq('id', 'default').maybeSingle()
  if (error) throw error
  if (!data) throw new DatasetQueryError('The settings could not be read with this account.')
  return data
}
