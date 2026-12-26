import { loadSalaryRows } from '../../src/lib/salaryData.js'

// Public POS menu shared by the Google Maps sync and the Yandex Business feed.
// Only public columns: never costs, recipes or tech cards.
const DEFAULT_EXCLUDED_CATEGORIES = 'Utensils,Corporate set'

const ITEM_COLUMNS = [
  'id', 'category_id', 'name_uz', 'name_ru', 'name_en', 'description_uz', 'description_ru', 'description_en',
  'price', 'image_url', 'sort_order', 'option_groups', 'grams', 'millilitres', 'litres', 'kcal', 'serves',
  'public_hidden', 'cashier_only',
].join(',')

export function clean(value) {
  return String(value || '').replace(/\s+/g, ' ').trim()
}

// A stored text in the requested language, else the first filled translation (en, ru, uz).
// Google rejects a menu label with an empty displayName, so a dish typed in one language only
// still gets a name in every language it is published in.
export function localizedText(row, key, lang) {
  for (const code of [lang, 'en', 'ru', 'uz']) {
    const value = clean(row?.[`${key}_${code}`])
    if (value) return value
  }
  return ''
}

export function bySortOrder(a, b) {
  return (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0)
}

// Mirrors src/lib/menuPricing.js: a variant's own price, else parent price + delta.
export function publicVariants(item) {
  return (Array.isArray(item.option_groups) ? item.option_groups : [])
    .filter(group => group?.id === 'variants')
    .flatMap(group => group.options || [])
    .filter(option => !option?.public_hidden)
    .map(option => ({
      ...option,
      price: Number(option.price) > 0 ? Number(option.price) : (Number(item.price) || 0) + (Number(option.price_delta) || 0),
    }))
}

export function excludedCategoryNames(env = process.env) {
  return new Set(String(env.GOOGLE_MENU_EXCLUDED_CATEGORIES ?? DEFAULT_EXCLUDED_CATEGORIES)
    .split(',').map(name => clean(name).toLowerCase()).filter(Boolean))
}

export async function loadPosMenu(supabase) {
  const [{ data: categories, error: categoryError }, { data: items, error: itemError }] = await Promise.all([
    supabase.from('menu_categories').select('id,name_uz,name_ru,name_en,sort_order,frozen_shop,hidden').is('deleted_at', null),
    loadSalaryRows(() => supabase.from('menu_items').select(ITEM_COLUMNS).is('deleted_at', null)),
  ])
  if (categoryError) throw categoryError
  if (itemError) throw itemError
  // Frozen half-prepared meals (272) are a retail line with their own site page, not the cafe menu.
  return publicMenuOnly((categories || []).filter(category => !category.frozen_shop), items || [])
}

// The maps show what the public website menu shows (owner rule 2026-12-26, same boundary as the
// public RLS policy in 241): archived, hidden-category, "hide from public menu" and cashier-only dishes
// never leave the POS. Stop-list dishes stay listed. Frozen-shop categories are dropped here too.
export function publicMenuOnly(categories, items) {
  const shown = categories.filter(category => !category.deleted_at && !category.hidden && !category.frozen_shop)
  const shownIds = new Set(shown.map(category => category.id))
  return {
    categories: shown,
    items: items.filter(item => !item.deleted_at && !item.public_hidden && !item.cashier_only && shownIds.has(item.category_id)),
  }
}
