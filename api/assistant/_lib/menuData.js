import { loadSalaryRows } from '../../../src/lib/salaryData.js'
import { menuItemStockSummary } from '../../../src/lib/stockWriteOffs.js'
import { localizedText, publicMenuOnly, publicVariants } from '../../_lib/posMenu.js'

// Named columns only: never costs, recipes or tech cards.
const MENU_COLUMNS = [
  'id', 'category_id', 'name_uz', 'name_ru', 'name_en', 'price', 'available', 'stock_count',
  'option_groups', 'sort_order', 'public_hidden', 'cashier_only', 'deleted_at',
].join(',')
const CATEGORY_COLUMNS = 'id,name_uz,name_ru,name_en,sort_order,frozen_shop,hidden,deleted_at'

async function loadCatalog(dbClient) {
  const [{ data: categories, error: categoryError }, { data: items, error: itemError }] = await Promise.all([
    dbClient.from('menu_categories').select(CATEGORY_COLUMNS).is('deleted_at', null),
    loadSalaryRows(() => dbClient.from('menu_items').select(MENU_COLUMNS).is('deleted_at', null)),
  ])
  if (categoryError) throw categoryError
  if (itemError) throw itemError
  return { categories: categories || [], items: items || [] }
}

const bySort = (a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0)

const variantName = (option, lang) => (
  localizedText({ label_uz: option.label_uz, label_ru: option.label_ru, label_en: option.label_en }, 'label', lang)
  || String(option.label || option.name || '')
)

/** The guest menu (same dishes as the website) with prices and whether each can be ordered now. */
export async function loadMenuForAgents(dbClient, lang) {
  const catalog = await loadCatalog(dbClient)
  const { categories, items } = publicMenuOnly(catalog.categories, catalog.items)
  return [...categories].sort(bySort).flatMap(category => items
    .filter(item => item.category_id === category.id)
    .sort(bySort)
    .map(item => {
      const variants = publicVariants(item).map(option => ({ name: variantName(option, lang), price: option.price }))
      return {
        category: localizedText(category, 'name', lang),
        dish: localizedText(item, 'name', lang),
        price: Number(item.price) || 0,
        available: item.available === true,
        ...(variants.length ? { variants } : {}),
      }
    }))
}

/** Shelf counts. A product whose count is 0 is not counted by the cafe, so it is left out. */
export async function loadStockForAgents(dbClient, lang) {
  const { categories, items } = await loadCatalog(dbClient)
  const categoryNames = new Map(categories.map(category => [category.id, localizedText(category, 'name', lang)]))
  return items
    .map(item => ({ item, stock: menuItemStockSummary(item, lang) }))
    .filter(({ stock }) => stock.counted)
    .map(({ item, stock }) => ({
      category: categoryNames.get(item.category_id) || '',
      product: localizedText(item, 'name', lang),
      inStock: stock.product,
      ...(stock.variants.length ? { variants: stock.variants.map(({ label, stock: inStock }) => ({ name: label, inStock })) } : {}),
    }))
    .sort((a, b) => a.category.localeCompare(b.category, 'ru') || a.product.localeCompare(b.product, 'ru'))
}
