import test from 'node:test'
import assert from 'node:assert/strict'
import {
  TRIPADVISOR_MENU_NAME, buildTripAdvisorMenu, buildTripAdvisorMenuPdf, formatUzs, tripAdvisorMenuJson, tripAdvisorOfferCount,
  tripAdvisorOffers,
} from '../api/_lib/tripAdvisorMenu.js'
import { calculateUnitPrice, PRICE_MODE_TOURIST } from '../src/lib/priceModes.js'

const categories = [
  { id: 'c2', name_en: 'Drinks', name_ru: 'Напитки', sort_order: 2 },
  { id: 'c1', name_en: 'Kebab', name_ru: 'Шашлык', sort_order: 1 },
  { id: 'c3', name_en: 'Utensils', name_ru: 'Посуда', sort_order: 3 },
  { id: 'c4', name_en: 'Old menu', name_ru: 'Старое', sort_order: 4, deleted_at: '2026-01-01' },
  { id: 'c5', name_en: 'Alcohol', name_ru: 'Алкоголь', sort_order: 5 },
]
const items = [
  { id: 'i1', category_id: 'c1', name_en: 'Beef kebab', name_ru: 'Шашлык из говядины', description_en: 'Grilled on charcoal', grams: 150, price: 35000, sort_order: 1, cost: 9000 },
  { id: 'i2', category_id: 'c1', name_en: 'Archived kebab', price: 30000, sort_order: 2, deleted_at: '2026-12-01' },
  { id: 'i3', category_id: 'c1', name_ru: 'Только русский', description_ru: 'Русское описание', price: 20000, sort_order: 3 },
  {
    id: 'i4', category_id: 'c2', name_en: 'Coca-Cola', price: 10000, sort_order: 1,
    option_groups: [{ id: 'variants', options: [
      { id: 'v1', label_en: 'Coca-Cola 0.5L', price: 10000 },
      { id: 'v2', label_en: '1L', price_delta: 5000 },
      { id: 'v3', label_en: 'Hidden', price: 1, public_hidden: true },
    ] }],
  },
  { id: 'i5', category_id: 'c2', name_en: 'Free water', price: 0 },
  { id: 'i6', category_id: 'c3', name_en: 'Fork', price: 1000 },
  { id: 'i7', category_id: 'c4', name_en: 'From archived category', price: 5000 },
  { id: 'i8', category_id: 'c5', name_en: 'Beer', price: 25000 },
]

test('TripAdvisor menu: English names, tourist prices, only archived dishes leave', () => {
  const menu = buildTripAdvisorMenu(categories, items, { excludedCategories: new Set(['utensils', 'corporate set']) })
  assert.equal(menu.name, TRIPADVISOR_MENU_NAME)
  assert.equal(menu.priceMode, PRICE_MODE_TOURIST)
  assert.deepEqual(menu.sections.map(section => section.name), ['Kebab', 'Drinks', 'Alcohol'], 'sorted, Utensils and archived categories left out, alcohol kept')
  const [kebab, drinks] = menu.sections
  assert.deepEqual(kebab.items.map(item => item.name), ['Beef kebab', 'Только русский'], 'archived dish left out; a dish without English keeps its name')
  assert.equal(kebab.items[0].price, calculateUnitPrice(35000, PRICE_MODE_TOURIST))
  assert.equal(kebab.items[0].price, 42000)
  assert.match(kebab.items[0].description, /^150 g — Grilled on charcoal$/)
  assert.equal(kebab.items[1].description, undefined, 'no Russian description on the English menu')
  assert.deepEqual(drinks.items.map(item => [item.id, item.name, item.price]), [
    ['i4-v1', 'Coca-Cola 0.5L', 12000],
    ['i4-v2', 'Coca-Cola (1L)', 18000],
  ], 'public variants only, priced by the shared helper; zero prices dropped')
  assert.equal(tripAdvisorOfferCount(menu), 5)
  const json = tripAdvisorMenuJson(menu)
  assert.doesNotMatch(json, /cost|9000|recipe/i, 'public data only')
  assert.equal(tripAdvisorOffers(json).length, 5)
})

test('TripAdvisor PDF is a real PDF, and an empty menu is refused', async () => {
  const menu = buildTripAdvisorMenu(categories, items, { excludedCategories: new Set(['utensils']) })
  const pdf = await buildTripAdvisorMenuPdf(menu)
  assert.equal(Buffer.from(pdf.subarray(0, 5)).toString(), '%PDF-')
  assert.ok(pdf.length > 5000)
  await assert.rejects(() => buildTripAdvisorMenuPdf({ sections: [] }), /no dishes/)
  await assert.rejects(() => buildTripAdvisorMenuPdf(buildTripAdvisorMenu(categories, items.map(item => ({ ...item, deleted_at: 'x' })))), /no dishes/)
  assert.equal(formatUzs(42000), '42 000 UZS')
})
