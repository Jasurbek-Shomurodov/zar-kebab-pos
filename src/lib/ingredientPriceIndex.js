// "Are ingredient prices going up or down?" as one line: what the usual basket
// of ingredients costs at each day's Daily Bazaar prices, 100 = the first day.
//
// One constant basket: the quantities bought over the whole period, at each
// day's latest prices. So buying more changes nothing, kg and pieces never mix,
// and prices that go up and come back leave the line where it was. An
// ingredient first bought later is held at its first price until then, so it
// joins without a jump. (Comparing only the ingredients of the day and chaining
// the days would drift whenever one joins between a rise and its fall.)
//
// Input: get_ingredient_price_history (316), already in each ingredient's own
// unit and with the known bad lines corrected (313/315).

// Before this day most spending was entered under old names that are no longer
// on the page, so an earlier start would compare a handful of products.
export const PRICE_INDEX_START = '2026-09-01'
// Household supplies and running costs, not ingredients. XARAJAT ("expense")
// is the owner's own category for them.
export const PRICE_INDEX_EXCLUDED_CATEGORIES = new Set(['packaging', 'cleaning', 'charcoal', 'custom:XARAJAT'])

// A price this many times off its neighbours is a typing mistake; the newest
// price waits for a second purchase to confirm it.
const TYPO_RATIO = 2
// This many times off the ingredient's usual price is never real (grams typed as kg).
const IMPOSSIBLE_RATIO = 10
// A lasting jump this big is a change of package or quality (a 5 l can, then
// one litre), not of price: the ingredient goes on from its new level.
const PACKAGE_CHANGE_RATIO = 2.5
const NEIGHBOURS = 3
// Not bought for this long (melons in winter): it keeps its last price and goes
// on from there when it is bought again, whatever it costs by then.
const LONG_GAP_DAYS = 60
// The graph never shows more than a year; 316 sends 60 days more to start from.
const MAX_DAYS = 365
const DAY_MS = 86_400_000

const dayNumber = date => Math.round(Date.parse(`${date}T00:00:00Z`) / DAY_MS)
const dayKey = day => new Date(day * DAY_MS).toISOString().slice(0, 10)
const within = (a, b, ratio) => a / b < ratio && b / a < ratio

function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = sorted.length >> 1
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

/** Drops prices that agree with neither the purchases before nor those after them. */
export function dropMistypedPrices(points) {
  if (points.length < 2) return points
  const usual = median(points.map(point => point.price))
  const possible = points.filter(point => within(point.price, usual, IMPOSSIBLE_RATIO))
  return possible.filter((point, index) => {
    const sides = [possible.slice(Math.max(0, index - NEIGHBOURS), index), possible.slice(index + 1, index + 1 + NEIGHBOURS)].filter(side => side.length)
    return !sides.length || sides.some(side => side.filter(other => within(point.price, other.price, TYPO_RATIO)).length * 2 >= side.length)
  })
}

/** One price per purchase day, with lasting package changes and long gaps levelled out. */
function dailyPrices(points) {
  const days = new Map()
  for (const { day, price, paid } of dropMistypedPrices(points)) {
    const entry = days.get(day) || { day, paid: 0, quantity: 0 }
    entry.paid += paid
    entry.quantity += paid / price
    days.set(day, entry)
  }
  let level = 1
  let previous = null
  return [...days.values()].map(({ day, paid, quantity }) => {
    const price = paid / quantity
    if (previous && (day - previous.day > LONG_GAP_DAYS || !within(price, previous.price, PACKAGE_CHANGE_RATIO))) level *= previous.price / price
    previous = { day, price }
    return { day, paid, price: price * level }
  })
}

/**
 * ingredients: [{ key, name, category, prices: [[date, unit price, paid], ...] }]
 * in purchase order. Returns [{ date, value, moves }] for every day from
 * PRICE_INDEX_START (a year at most) to `today`; `moves` are that day's price changes with the
 * index points each one caused.
 */
export function buildIngredientPriceIndex(ingredients, today) {
  const end = dayNumber(today)
  const start = Math.max(dayNumber(PRICE_INDEX_START), end - MAX_DAYS)
  const basket = (ingredients || [])
    .filter(ingredient => !PRICE_INDEX_EXCLUDED_CATEGORIES.has(ingredient.category))
    .map(ingredient => {
      const prices = dailyPrices(ingredient.prices
        .map(([date, price, paid]) => ({ day: dayNumber(date), price: Number(price), paid: Number(paid) }))
        .filter(point => point.price > 0 && point.paid > 0 && point.day <= end))
      return {
        key: ingredient.key,
        name: ingredient.name,
        prices,
        // Only purchases inside the shown period say what the usual basket is.
        quantity: prices.reduce((sum, point) => sum + (point.day >= start ? point.paid / point.price : 0), 0),
        next: 0,
        price: prices[0]?.price,
      }
    })
    .filter(ingredient => ingredient.quantity > 0)

  // The line starts on the first day with a price and ends today.
  const first = Math.max(start, Math.min(...basket.map(ingredient => ingredient.prices[0].day)))
  const series = []
  let startCost = null
  for (let day = first; basket.length && day <= end; day += 1) {
    const changed = []
    for (const ingredient of basket) {
      const from = ingredient.price
      while (ingredient.prices[ingredient.next]?.day <= day) {
        ingredient.price = ingredient.prices[ingredient.next].price
        ingredient.next += 1
      }
      if (ingredient.price !== from) changed.push({ ingredient, from, to: ingredient.price })
    }
    const cost = basket.reduce((sum, ingredient) => sum + ingredient.quantity * ingredient.price, 0)
    const isFirst = startCost == null
    if (isFirst) startCost = cost
    series.push({
      date: dayKey(day),
      value: 100 * (cost / startCost),
      moves: isFirst ? [] : changed.map(({ ingredient, from, to }) => ({
        key: ingredient.key, name: ingredient.name, from, to, points: 100 * ingredient.quantity * (to - from) / startCost,
      })),
    })
  }
  return series
}

/**
 * The last `days` days of the series (all of it without `days`), as % change
 * since its first day, with the ingredients that moved it most. Their effects
 * and those of all others add up to `change`.
 */
export function ingredientPriceTrend(series, { days = null, top = 3 } = {}) {
  const shown = days ? series.slice(-(days + 1)) : series
  if (shown.length < 2) return null
  const base = shown[0].value
  const effects = new Map()
  for (const { moves } of shown.slice(1)) {
    for (const move of moves) {
      const entry = effects.get(move.key) || { key: move.key, name: move.name, from: move.from, effect: 0 }
      entry.to = move.to
      entry.effect += move.points / base
      effects.set(move.key, entry)
    }
  }
  const movers = [...effects.values()]
    .map(({ key, name, from, to, effect }) => ({ key, name, effect, priceChange: to / from - 1 }))
    .sort((a, b) => b.effect - a.effect)
  // Below a tenth of a percent it would print as zero.
  const visible = movers.filter(mover => Math.abs(mover.effect) >= 0.0005)
  return {
    from: shown[0].date,
    to: shown.at(-1).date,
    change: shown.at(-1).value / base - 1,
    points: shown.map(point => ({ date: point.date, change: point.value / base - 1 })),
    up: visible.filter(mover => mover.effect > 0).slice(0, top),
    down: visible.filter(mover => mover.effect < 0).reverse().slice(0, top),
  }
}

/**
 * The change over the same period without its strongest ingredient, when that
 * one alone turns the direction around: one product must not pass for a trend
 * of all prices. Null when the direction holds.
 */
export function ingredientPriceTrendWithoutTopMover(ingredients, today, trend, { days = null } = {}) {
  const [strongest] = [trend?.up[0], trend?.down[0]].filter(Boolean).sort((a, b) => Math.abs(b.effect) - Math.abs(a.effect))
  if (!strongest || Math.sign(strongest.effect) !== Math.sign(trend.change)) return null
  const rest = ingredientPriceTrend(buildIngredientPriceIndex(ingredients.filter(item => item.key !== strongest.key), today), { days })
  if (!rest || Math.abs(rest.change) < 0.005 || Math.sign(rest.change) === Math.sign(trend.change)) return null
  return { name: strongest.name, change: rest.change }
}
