// Menu variant (option group) conversion between stored JSON and the editor rows.
import { numberFromMoneyInput } from './moneyInput.js'

function parseOptionGroupsValue(value) {
  if (!value) return []
  if (Array.isArray(value)) return value
  if (typeof value !== 'string') return []
  try {
    const parsed = JSON.parse(value)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function optionGroupsToEditor(value, variantCosts = {}) {
  const protectedVariantCosts = variantCosts && typeof variantCosts === 'object' && !Array.isArray(variantCosts)
    ? variantCosts
    : {}
  return parseOptionGroupsValue(value).flatMap((group, groupIndex) => {
    const options = Array.isArray(group.options) ? group.options : []
    return options.map((option, optionIndex) => {
      const id = String(option.id || `option-${groupIndex + 1}-${optionIndex + 1}`)
      return {
        id,
        name_uz: option.label_uz || option.label || option.name || '',
        name_ru: option.label_ru || option.label || option.name || '',
        name_en: option.label_en || option.label || option.name || '',
        price: option.price ?? option.variant_price ?? '',
        cost_price: Object.prototype.hasOwnProperty.call(protectedVariantCosts, id) ? protectedVariantCosts[id] : '',
        stock_count: option.stock_count ?? option.stockCount ?? '',
        public_hidden: option.public_hidden === true || option.publicHidden === true || option.available === false,
        waiter_hidden: option.waiter_hidden === true || option.waiterHidden === true || option.available === false,
      }
    })
  })
}

function safeOptionId(value, fallback) {
  return String(value || fallback)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || fallback
}

export function editorToOptionGroups(options, basePrice = 0) {
  const parentPrice = Math.max(0, Math.round(numberFromMoneyInput(basePrice)))
  const normalizedOptions = (options || []).map((option, optionIndex) => {
    const nameUz = String(option.name_uz || '').trim()
    const nameRu = String(option.name_ru || '').trim()
    const nameEn = String(option.name_en || '').trim()
    const fallback = nameUz || nameRu || nameEn
    if (!fallback) return null
    const optionPrice = Math.max(0, Math.round(numberFromMoneyInput(option.price)))
    const stockCount = Math.max(0, Math.round(Number(option.stock_count) || 0))
    return {
      id: safeOptionId(option.id, `option_${optionIndex + 1}`),
      label_uz: nameUz || fallback,
      label_ru: nameRu || fallback,
      label_en: nameEn || fallback,
      price: optionPrice,
      price_delta: Math.max(0, optionPrice - parentPrice),
      stock_count: stockCount,
      available: true,
      public_hidden: !!option.public_hidden,
      waiter_hidden: !!option.waiter_hidden,
    }
  }).filter(Boolean)

  if (normalizedOptions.length === 0) return []
  return [{
    id: 'variants',
    title_uz: 'Variantlar',
    title_ru: 'Варианты',
    title_en: 'Variants',
    required: true,
    options: normalizedOptions,
  }]
}

export function editorToVariantCosts(options) {
  return Object.fromEntries((options || []).flatMap((option, optionIndex) => {
    if (String(option?.cost_price ?? '').trim() === '') return []
    const id = safeOptionId(option?.id, `option_${optionIndex + 1}`)
    const cost = Math.max(0, Math.round(numberFromMoneyInput(option.cost_price)))
    return [[id, cost]]
  }))
}
