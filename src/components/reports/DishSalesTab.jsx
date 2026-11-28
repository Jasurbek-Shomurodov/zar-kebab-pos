// Reports: best sellers and the per-dish sales table with its Excel export.
import { useState, useMemo, useEffect, useRef } from 'react'
import { getCategoryName } from '../../lib/i18n'
import { formatCurrency } from '../../lib/formatCurrency'
import { OperationalError, OperationalLoading } from '../OperationalState'
import {
  ShoppingBag,
  DollarSign,
  Package,
  X,
  ChevronRight,
  Search,
  SlidersHorizontal,
  UtensilsCrossed,
  Clock,
} from 'lucide-react'
import { ALL_DISHES_KEY, getDishSalesAnalysis } from '../../lib/dishSales'
import {
  buildDishSalesExportRows,
  dishSalesExportFilename,
  downloadDishSalesWorkbook,
} from '../../lib/dishSalesExport'
import { formatLongDate, formatLongDateTime } from '../../lib/dateFormat'
import { buildDishAnalysisFromRpc, loadReportsDishSales } from '../../lib/reportsRpc'
import { RollingValue } from '../RollingNumber'
import {
  LOAD_TEXT,
  ProgressBar,
  EmptyState,
  ExcelButton,
  useExportState,
  formatQuantity,
  dishDisplayName,
  dishCategoryLabel,
  hourLabel,
  CompactEmpty,
  DishMetric,
} from './reportPrimitives'

export function BestSellingTab({ products, menuItemMap, categories, lang }) {
  const [sortBy, setSortBy] = useState('quantity') // 'quantity' | 'revenue'

  const items = useMemo(() => (
    (products || []).map(p => {
      const mi = menuItemMap[p.menu_item_id]
      return {
        name: p.item_name || mi?.name_en || mi?.name_uz || mi?.name_ru || 'Unknown',
        menuItem: mi || null,
        image: mi?.image_url || null,
        categoryId: mi?.category_id || null,
        quantity: Number(p.qty) || 0,
        revenue: Number(p.revenue) || 0,
      }
    }).sort((a, b) => sortBy === 'revenue' ? b.revenue - a.revenue : b.quantity - a.quantity)
  ), [products, menuItemMap, sortBy])

  const maxQty = items[0]?.quantity || 1
  const maxRev = items[0]?.revenue  || 1

  const s = {
    sortBy:   { uz: 'Saralash:',  ru: 'Сортировка:', en: 'Sort by:' },
    units:    { uz: 'Dona',       ru: 'Кол-во',      en: 'Units sold' },
    revenue:  { uz: 'Daromad',    ru: 'Выручка',     en: 'Revenue' },
    product:  { uz: 'Mahsulot',   ru: 'Продукт',     en: 'Product' },
    category: { uz: 'Kategoriya', ru: 'Категория',   en: 'Category' },
    sold:     { uz: 'Sotilgan',   ru: 'Продано',     en: 'Sold' },
  }

  if (items.length === 0) return <EmptyState lang={lang} />

  return (
    <div>
      {/* Sort toggle */}
      <div className="flex items-center justify-end gap-2 mb-4">
        <span className="ws-caption">{s.sortBy[lang] || s.sortBy.en}</span>
        <div className="ws-segmented">
          {['quantity', 'revenue'].map(k => (
            <button
              key={k}
              type="button"
              aria-pressed={sortBy === k}
              onClick={() => setSortBy(k)}
            >
              {k === 'quantity' ? (s.units[lang] || s.units.en) : (s.revenue[lang] || s.revenue.en)}
            </button>
          ))}
        </div>
      </div>

      <div className="ws-panel ws-panel-flush w-full !overflow-x-auto">
        <div className="min-w-[520px]">
        {/* Header */}
        <div className="ws-table-head hidden md:grid grid-cols-[32px_48px_1fr_120px_80px_110px] gap-3 px-5 py-3">
          <span>#</span><span></span><span>{s.product[lang] || s.product.en}</span><span>{s.category[lang] || s.category.en}</span>
          <span className="text-center">{s.sold[lang] || s.sold.en}</span><span className="text-right">{s.revenue[lang] || s.revenue.en}</span>
        </div>

        {items.slice(0, 20).map((item, i) => (
          <div key={i} className="ws-row grid grid-cols-[32px_48px_1fr_120px_80px_110px] gap-3 px-5 py-3.5 items-center">
            <span className={`w-7 h-7 rounded-full text-xs font-semibold tabular-nums flex items-center justify-center ${
              i === 0 ? 'bg-[#ff5a00] text-white' :
              i < 3   ? 'bg-[#fff1e8] text-[#ff5a00]' :
                        'bg-[#efece9] text-[#68655f]'
            }`}>{i + 1}</span>

            <div className="w-12 h-12 rounded-[10px] overflow-hidden bg-[#efece9] border border-[#e4e1de] flex-shrink-0">
              {item.image ? (
                <img src={item.image} alt="" className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full flex items-center justify-center">
                  <UtensilsCrossed size={14} className="text-[#a8a49e]" />
                </div>
              )}
            </div>

            <div className="min-w-0">
              <p className="font-medium text-sm text-[#22201d] truncate">{item.menuItem ? dishDisplayName(item.menuItem, lang) : item.name}</p>
              <ProgressBar pct={sortBy === 'revenue'
                ? Math.round(item.revenue  / maxRev  * 100)
                : Math.round(item.quantity / maxQty * 100)} />
            </div>

            <span className="ws-caption truncate">{dishCategoryLabel({ category_id: item.categoryId }, categories, lang)}</span>
            <span className="text-center text-sm font-semibold tabular-nums text-[#22201d]"><RollingValue value={item.quantity} /></span>
            <span className="text-right font-semibold tabular-nums text-sm text-[#22201d]"><RollingValue value={formatCurrency(item.revenue)} /></span>
          </div>
        ))}
        </div>
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// TAB 2 — DISH SALES ANALYSIS
// ─────────────────────────────────────────────────────────────────────────────

export function DishSalesTab({ reportArgs, loadExportOrders, menuItems, categories, lang, dateFrom, dateTo, filterLabel }) {
  const [selectedDishKey, setSelectedDishKey] = useState(ALL_DISHES_KEY)
  const [exportState, setExportState] = useExportState()
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pickerSearch, setPickerSearch] = useState('')
  const [activeSectionKey, setActiveSectionKey] = useState('')
  const pickerRef = useRef(null)

  const [dishRpc, setDishRpc] = useState(null)
  // A failed read is a flag, not empty rankings: "loading/errors never mean zero" (docs/agent/reporting.md).
  const [dishError, setDishError] = useState(false)
  const [dishRetry, setDishRetry] = useState(0)
  useEffect(() => {
    let cancelled = false
    setDishError(false)
    loadReportsDishSales({ ...reportArgs, dishKey: selectedDishKey })
      .then(data => { if (!cancelled) { setDishRpc(data); setDishError(false) } })
      .catch(error => {
        if (cancelled) return
        console.error('[reports] dish sales load failed:', error)
        setDishError(true)
      })
    return () => { cancelled = true }
  }, [reportArgs, selectedDishKey, dishRetry])

  const analysis = useMemo(() => (
    buildDishAnalysisFromRpc(dishRpc, menuItems, selectedDishKey)
  ), [dishRpc, menuItems, selectedDishKey])

  useEffect(() => {
    if (selectedDishKey === ALL_DISHES_KEY) return
    if (!analysis.dishes.some(dish => dish.key === selectedDishKey)) {
      setSelectedDishKey(ALL_DISHES_KEY)
    }
  }, [analysis.dishes, selectedDishKey])

  useEffect(() => {
    if (!pickerOpen) return
    function handlePointerDown(event) {
      if (pickerRef.current && !pickerRef.current.contains(event.target)) {
        setPickerOpen(false)
      }
    }
    document.addEventListener('pointerdown', handlePointerDown)
    return () => document.removeEventListener('pointerdown', handlePointerDown)
  }, [pickerOpen])

  const dishSections = useMemo(() => {
    const categoryMap = new Map(categories.map(category => [category.id, category]))
    const sections = new Map()
    const query = pickerSearch.trim().toLowerCase()

    function ensureSection(key, label, sortOrder = 9999) {
      if (!sections.has(key)) sections.set(key, { key, label, sortOrder, dishes: [] })
      return sections.get(key)
    }

    analysis.dishes.forEach(dish => {
      const category = categoryMap.get(dish.category_id)
      const key = category ? category.id : dish.currentMenuItem ? '__uncategorized__' : '__removed__'
      const label = category
        ? getCategoryName(category, lang)
        : dish.currentMenuItem
          ? (lang === 'uz' ? 'Kategoriyasiz' : lang === 'ru' ? 'Без категории' : 'Uncategorized')
          : (lang === 'uz' ? 'Menyudan olib tashlangan' : lang === 'ru' ? 'Удалено из меню' : 'Removed from menu')
      const sortOrder = Number(category?.sort_order ?? 9999)
      const name = dishDisplayName(dish, lang)
      const haystack = `${name} ${label}`.toLowerCase()
      if (query && !haystack.includes(query)) return
      ensureSection(key, label, sortOrder).dishes.push(dish)
    })

    return Array.from(sections.values())
      .map(section => ({
        ...section,
        dishes: section.dishes.sort((a, b) => (
          dishDisplayName(a, lang).localeCompare(dishDisplayName(b, lang))
        )),
      }))
      .sort((a, b) => a.sortOrder - b.sortOrder || a.label.localeCompare(b.label))
  }, [analysis.dishes, categories, lang, pickerSearch])

  useEffect(() => {
    if (dishSections.length === 0) {
      setActiveSectionKey('')
      return
    }
    if (!dishSections.some(section => section.key === activeSectionKey)) {
      setActiveSectionKey(dishSections[0].key)
    }
  }, [dishSections, activeSectionKey])

  const mostSoldMeals = useMemo(() => (
    selectedDishKey !== ALL_DISHES_KEY ? analysis.sources : analysis.dishes
      .filter(dish => dish.quantity > 0)
      .sort((a, b) => b.quantity - a.quantity || b.revenue - a.revenue || a.key.localeCompare(b.key))
      .slice(0, 30)
  ), [analysis.dishes, analysis.sources, selectedDishKey])

  const lowSellers = useMemo(() => (
    analysis.dishes.filter(dish => dish.currentMenuItem).slice(0, 15)
  ), [analysis.dishes])

  const s = {
    dish:       { uz: 'Taom',             ru: 'Блюдо',           en: 'Dish' },
    allDishes:  { uz: 'Barcha taomlar',   ru: 'Все блюда',       en: 'All dishes' },
    menuItems:  { uz: 'menyu taomi',      ru: 'позиций меню',    en: 'menu items' },
    sold:       { uz: 'Sotildi',          ru: 'Продано',         en: 'Sold' },
    orders:     { uz: 'Buyurtmalar',      ru: 'Заказов',         en: 'Orders' },
    revenue:    { uz: 'Taomlar summasi',   ru: 'Сумма блюд',      en: 'Item sales' },
    lastSale:   { uz: 'Oxirgi sotuv',     ru: 'Последняя продажа', en: 'Last sale' },
    avgOrder:   { uz: "O'rtacha",         ru: 'В среднем',       en: 'Avg per order' },
    noSales:    { uz: 'Sotuv yo‘q',       ru: 'Нет продаж',      en: 'No sales' },
    direct:     { uz: 'Alohida sotilgan', ru: 'Продано отдельно', en: 'Sold directly' },
    included:   { uz: 'Setlar tarkibida', ru: 'В составе сетов', en: 'Sold in sets' },
    sources:    { uz: 'Sotuv tarkibi', ru: 'Источники продаж', en: 'Sales breakdown' },
    overall:    { uz: 'Jami', ru: 'Всего', en: 'Overall' },
    directRevenue: { uz: 'Alohida sotuvlar summasi', ru: 'Сумма отдельных продаж', en: 'Direct item sales' },
    setRevenue: { uz: 'Set narxiga kiritilgan', ru: 'Включено в цену сета', en: 'Included in set price' },
    mostSold:   { uz: 'Eng ko‘p sotilgan taomlar', ru: 'Самые продаваемые блюда', en: 'Most-sold meals' },
    byHour:     { uz: 'Soat bo‘yicha',    ru: 'По часам',        en: 'Sales by hour' },
    lowSellers: { uz: 'Kam sotilganlar',  ru: 'Слабые продажи',  en: 'Low sellers' },
    saleLog:    { uz: 'Sotuv vaqtlari',   ru: 'Время продаж',    en: 'Sale times' },
    product:    { uz: 'Mahsulot',         ru: 'Продукт',         en: 'Product' },
    category:   { uz: 'Kategoriya',       ru: 'Категория',       en: 'Category' },
    qty:        { uz: 'Dona',             ru: 'Кол-во',          en: 'Qty' },
    time:       { uz: 'Vaqt',             ru: 'Время',           en: 'Time' },
    waiter:     { uz: 'Ofitsiant',        ru: 'Официант',        en: 'Waiter' },
    order:      { uz: 'Buyurtma',         ru: 'Заказ',           en: 'Order' },
    current:    { uz: 'Menyuda',          ru: 'В меню',          en: 'On menu' },
    removed:    { uz: 'Olib tashlangan',  ru: 'Удалено',         en: 'Removed' },
    search:     { uz: 'Taom yoki kategoriya', ru: 'Блюдо или категория', en: 'Dish or category' },
    exportExcel: { uz: 'Excel', ru: 'Excel', en: 'Excel' },
    exportTitle: { uz: 'Tanlangan davrdagi sotilgan taomlarni Excelga yuklab olish', ru: 'Скачать проданные блюда за выбранный период в Excel', en: 'Download sold dishes for the selected period as Excel' },
    exportFailed: { uz: 'Excel yaratilmadi. Qayta urining.', ru: 'Не удалось создать Excel. Повторите.', en: 'Excel export failed. Try again.' },
  }

  const selectedName = selectedDishKey === ALL_DISHES_KEY
    ? (s.allDishes[lang] || s.allDishes.en)
    : dishDisplayName(analysis.selectedDish, lang)
  const activeSection = dishSections.find(section => section.key === activeSectionKey) || dishSections[0]
  const maxMealQty = Math.max(...mostSoldMeals.map(row => row.quantity), 1)
  const maxHourlyQty = Math.max(...analysis.hourly.map(row => row.quantity), 1)
  const visibleSales = selectedDishKey === ALL_DISHES_KEY ? analysis.sales.slice(0, 18) : analysis.sales
  const dishByKey = new Map(analysis.dishes.map(dish => [dish.key, dish]))
  const saleDishName = (key, fallback) => (dishByKey.has(key) ? dishDisplayName(dishByKey.get(key), lang) : fallback)

  async function exportSoldDishes() {
    if (exportState === 'busy') return
    setExportState('busy')
    try {
      // Always export every dish, independent of the dish picker selection.
      const { paidSessions } = await loadExportOrders()
      const allAnalysis = getDishSalesAnalysis({ orders: paidSessions, menuItems, selectedDishKey: ALL_DISHES_KEY })
      const rows = buildDishSalesExportRows(allAnalysis, {
        dishName: dish => dishDisplayName(dish, lang),
        categoryName: dish => dishCategoryLabel(dish, categories, lang),
        dateFrom,
        dateTo,
      })
      const periodLabel = dateFrom === dateTo
        ? formatLongDate(dateTo, lang, dateTo)
        : `${formatLongDate(dateFrom, lang, dateFrom)} — ${formatLongDate(dateTo, lang, dateTo)}`
      await downloadDishSalesWorkbook({
        filename: dishSalesExportFilename(dateFrom, dateTo),
        rows,
        lang,
        periodLabel,
        filterLabel,
      })
      setExportState('done')
    } catch (error) {
      console.error('Dish sales export failed', error)
      setExportState('error')
    }
  }

  function selectDish(key) {
    setSelectedDishKey(key)
    setPickerOpen(false)
    setPickerSearch('')
  }

  const loadText = LOAD_TEXT[lang] || LOAD_TEXT.en
  if (dishError) {
    return (
      <div className="ws-panel">
        <OperationalError lang={lang} title={loadText.dishFailed} description={loadText.hint} actionLabel={loadText.retry} onAction={() => setDishRetry(value => value + 1)} />
      </div>
    )
  }
  if (dishRpc === null) return <OperationalLoading layout="table" title={loadText.loadingDishes} className="!p-0" />

  return (
    <div className="space-y-5">
      <div className="ws-panel">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <h2 className="ws-heading">{selectedName}</h2>
            <p className="ws-caption mt-0.5">
              {analysis.selectedDish ? dishCategoryLabel(analysis.selectedDish, categories, lang) : `${analysis.dishes.length} ${s.menuItems[lang] || s.menuItems.en}`}
            </p>
            <p className="ws-muted mt-1 whitespace-pre-line">
              {analysis.selectedDish?.[`description_${lang}`] || analysis.selectedDish?.description_en}
            </p>
            {exportState === 'error' && (
              <p role="alert" className="mt-1 text-xs font-medium text-[#c2410c]">{s.exportFailed[lang] || s.exportFailed.en}</p>
            )}
          </div>
          <div ref={pickerRef} className="relative flex w-full flex-col gap-2 sm:flex-row lg:w-auto">
            <ExcelButton
              state={exportState}
              onClick={exportSoldDishes}
              label={s.exportExcel[lang] || s.exportExcel.en}
              title={s.exportTitle[lang] || s.exportTitle.en}
              className="flex-shrink-0 sm:order-2"
            />
            <button
              type="button"
              onClick={() => setPickerOpen(open => !open)}
              aria-expanded={pickerOpen}
              className="ws-input flex min-w-0 flex-1 items-center gap-2 text-left transition-colors hover:bg-[#ebe8e5] lg:min-w-[360px]"
            >
              <SlidersHorizontal size={14} className="flex-shrink-0 text-[#68655f]" />
              <span className="ws-caption flex-shrink-0 font-medium">{s.dish[lang] || s.dish.en}</span>
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-[#22201d]">{selectedName}</span>
              <ChevronRight size={14} className={`flex-shrink-0 text-[#68655f] transition-transform ${pickerOpen ? 'rotate-90' : ''}`} />
            </button>

            {/* Phones get a bottom sheet sized to the visible screen; wider screens keep the dropdown under the button. */}
            {pickerOpen && <div aria-hidden="true" onClick={() => setPickerOpen(false)} className="fixed inset-0 z-40 bg-[#22201d]/40 sm:hidden" />}
            {pickerOpen && (
              <div className="ws-dialog fixed inset-x-0 bottom-0 z-dialog flex h-[min(640px,85dvh)] flex-col overflow-hidden !rounded-b-none !rounded-t-2xl pb-[env(safe-area-inset-bottom)] sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-0 sm:top-[calc(100%+8px)] sm:z-30 sm:h-auto sm:w-[620px] sm:!rounded-xl sm:pb-0">
                <div className="flex flex-shrink-0 items-center gap-2 border-b border-[#e4e1de] p-3">
                  <div className="relative min-w-0 flex-1">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#68655f]" />
                    <input
                      value={pickerSearch}
                      onChange={event => setPickerSearch(event.target.value)}
                      placeholder={s.search[lang] || s.search.en}
                      className="ws-input !h-10 !pl-9"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setPickerOpen(false)}
                    aria-label={lang === 'uz' ? 'Yopish' : lang === 'ru' ? 'Закрыть' : 'Close'}
                    className="ws-btn ws-btn-ghost !h-10 !w-10 flex-shrink-0 touch-manipulation !px-0 sm:hidden"
                  >
                    <X size={18} />
                  </button>
                </div>

                {/* Phones: categories become a swipeable chip row above a scrolling dish list, so nothing is clipped. */}
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden sm:grid sm:max-h-[440px] sm:min-h-[260px] sm:grid-cols-[230px_1fr]">
                  <div className="flex flex-shrink-0 gap-1 overflow-x-auto border-b border-[#e4e1de] bg-[#f6f5f3] p-2 sm:block sm:overflow-visible sm:border-b-0 sm:border-r">
                    <button
                      type="button"
                      onClick={() => selectDish(ALL_DISHES_KEY)}
                      className={`flex flex-shrink-0 items-center justify-between gap-3 rounded-[10px] px-3 py-2.5 text-left transition-colors sm:mb-1 sm:w-full ${
                        selectedDishKey === ALL_DISHES_KEY
                          ? 'bg-[#ff5a00] text-white'
                          : 'text-[#22201d] hover:bg-white'
                      }`}
                    >
                      <span className="truncate text-sm font-semibold">{s.allDishes[lang] || s.allDishes.en}</span>
                      <span className={`text-xs font-semibold tabular-nums ${selectedDishKey === ALL_DISHES_KEY ? 'text-white/80' : 'text-[#68655f]'}`}>
                        {analysis.dishes.length}
                      </span>
                    </button>
                    <div className="flex gap-1 sm:block sm:max-h-[362px] sm:space-y-1 sm:overflow-y-auto sm:pr-1">
                      {dishSections.map(section => (
                        <button
                          key={section.key}
                          type="button"
                          onMouseEnter={() => setActiveSectionKey(section.key)}
                          onFocus={() => setActiveSectionKey(section.key)}
                          onClick={() => setActiveSectionKey(section.key)}
                          className={`flex flex-shrink-0 items-center justify-between gap-3 whitespace-nowrap rounded-[10px] px-3 py-2.5 text-left transition-colors sm:w-full ${
                            activeSection?.key === section.key ? 'bg-white text-[#ff5a00] shadow-[0_1px_2px_rgb(34_32_29/8%)]' : 'text-[#22201d] hover:bg-white'
                          }`}
                        >
                          <span className="min-w-0 truncate text-sm font-medium">{section.label}</span>
                          <span className="ws-count flex-shrink-0">
                            {section.dishes.length}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2 sm:max-h-[440px]">
                    {activeSection ? (
                      <>
                        <div className="sticky top-0 z-10 mb-1 rounded-[10px] bg-white/95 px-3 py-2 backdrop-blur">
                          <p className="ws-caption truncate font-medium">{activeSection.label}</p>
                        </div>
                        {activeSection.dishes.map(dish => {
                          const isSelected = selectedDishKey === dish.key
                          return (
                            <button
                              key={dish.key}
                              type="button"
                              onClick={() => selectDish(dish.key)}
                              className={`flex w-full items-center gap-3 rounded-[10px] px-3 py-2.5 text-left transition-colors ${
                                isSelected ? 'bg-[#fff1e8] text-[#ff5a00]' : 'text-[#22201d] hover:bg-[#f6f5f3]'
                              }`}
                            >
                              <div className="h-10 w-10 flex-shrink-0 overflow-hidden rounded-[10px] border border-[#e4e1de] bg-[#efece9]">
                                {dish.image_url ? (
                                  <img src={dish.image_url} alt="" className="h-full w-full object-cover" />
                                ) : (
                                  <div className="flex h-full w-full items-center justify-center">
                                    <UtensilsCrossed size={13} className="text-[#a8a49e]" />
                                  </div>
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-medium">{dishDisplayName(dish, lang)}</p>
                                <p className="ws-caption">
                                  {formatQuantity(dish.quantity)} {s.sold[lang] || s.sold.en}
                                </p>
                              </div>
                              {isSelected && <span className="h-2.5 w-2.5 flex-shrink-0 rounded-full bg-[#ff5a00]" />}
                            </button>
                          )
                        })}
                      </>
                    ) : (
                      <CompactEmpty label={s.noSales[lang] || s.noSales.en} />
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {analysis.selectedDish && (
        <p className="ws-caption">
          {lang === 'ru' ? 'Продажи в сетах учитываются по сохранённому составу при продаже. Для старых продаж без сохранённого состава эти количества недоступны.' : lang === 'uz' ? 'Setlardagi sotuvlar sotuv vaqtida saqlangan tarkib bo‘yicha hisoblanadi. Tarkibi saqlanmagan eski sotuvlar uchun bu miqdorlar mavjud emas.' : 'Set quantities use the contents saved at the time of sale. Older sales without saved set contents cannot be included.'}
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <DishMetric
          icon={Package}
          label={s.sold[lang] || s.sold.en}
          value={formatQuantity(analysis.totals.quantity)}
          sub={selectedDishKey === ALL_DISHES_KEY ? `${analysis.totals.saleLines} ${lang === 'uz' ? 'qator' : lang === 'ru' ? 'строк' : 'lines'}` : `${s.direct[lang]}: ${formatQuantity(analysis.totals.directQuantity)} · ${s.included[lang]}: ${formatQuantity(analysis.totals.includedQuantity)}`}
        />
        <DishMetric
          icon={ShoppingBag}
          label={s.orders[lang] || s.orders.en}
          value={analysis.totals.orders ?? '—'}
          sub={`${s.avgOrder[lang] || s.avgOrder.en}: ${analysis.totals.averagePerOrder == null ? '—' : formatQuantity(analysis.totals.averagePerOrder)}`}
        />
        <DishMetric
          icon={DollarSign}
          label={selectedDishKey === ALL_DISHES_KEY ? s.revenue[lang] : s.directRevenue[lang]}
          value={formatCurrency(analysis.totals.revenue)}
        />
        <DishMetric
          icon={Clock}
          label={s.lastSale[lang] || s.lastSale.en}
          value={analysis.totals.lastSoldAt ? formatLongDateTime(analysis.totals.lastSoldAt, lang) : '—'}
        />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="ws-panel">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="ws-heading">{selectedDishKey === ALL_DISHES_KEY ? s.mostSold[lang] : s.sources[lang]}</h2>
            <span className="ws-count">{mostSoldMeals.length}</span>
          </div>
          {selectedDishKey !== ALL_DISHES_KEY && (
            <div className="mb-4 flex items-center justify-between gap-3 rounded-[10px] bg-[#f6f5f3] px-4 py-3">
              <span className="text-sm font-medium text-[#22201d]">{s.overall[lang] || s.overall.en}</span>
              <span className="text-xl font-semibold tracking-[-.02em] tabular-nums text-[#22201d]"><RollingValue value={formatQuantity(analysis.totals.quantity)} /></span>
            </div>
          )}
          {mostSoldMeals.length === 0 ? (
            <CompactEmpty label={s.noSales[lang] || s.noSales.en} />
          ) : (
            <div className="max-h-[340px] space-y-2 overflow-y-auto pr-1">
              {mostSoldMeals.map(row => {
                const pct = Math.round(row.quantity / maxMealQty * 100)
                return (
                  <div key={row.key} className="flex items-center gap-3">
                    <span className="w-28 flex-shrink-0 text-right text-[12px] font-medium text-[#68655f]">
                      {selectedDishKey === ALL_DISHES_KEY ? dishDisplayName(row, lang) : row.includedInSet ? `${s.included[lang]}: ${dishDisplayName(analysis.dishes.find(dish => dish.key === row.key) || row, lang)}` : s.direct[lang]}
                    </span>
                    <div className="h-8 flex-1 overflow-hidden rounded-lg bg-[#efece9]">
                      <div
                        className="flex h-full items-center rounded-lg bg-[#ff5a00] px-2"
                        style={{ width: `${Math.max(pct, 3)}%` }}
                      >
                        {pct > 16 && <span className="truncate text-xs font-semibold tabular-nums text-white">{formatQuantity(row.quantity)}</span>}
                      </div>
                    </div>
                    <span className="w-20 flex-shrink-0 text-right text-[12px] font-semibold tabular-nums text-[#22201d]">
                      {formatQuantity(row.quantity)}
                    </span>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <div className="ws-panel">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="ws-heading">{s.byHour[lang] || s.byHour.en}</h2>
            <span className="ws-count">{analysis.hourly.length}</span>
          </div>
          {analysis.hourly.length === 0 ? (
            <CompactEmpty label={s.noSales[lang] || s.noSales.en} />
          ) : (
            <div className="max-h-[340px] space-y-2 overflow-y-auto pr-1">
              {analysis.hourly.map(row => {
                const pct = Math.round(row.quantity / maxHourlyQty * 100)
                return (
                  <div key={row.hour} className="flex items-center gap-3">
                    <span className="w-14 flex-shrink-0 text-right text-[12px] font-medium text-[#68655f]">{hourLabel(row.hour)}</span>
                    <div className="h-8 flex-1 overflow-hidden rounded-lg bg-[#efece9]">
                      <div
                        className="flex h-full items-center rounded-lg bg-[#ff5a00]/45 px-2"
                        style={{ width: `${Math.max(pct, 3)}%` }}
                      >
                        {pct > 16 && <span className="truncate text-xs font-semibold tabular-nums text-white">{formatQuantity(row.quantity)}</span>}
                      </div>
                    </div>
                    <span className="w-20 flex-shrink-0 text-right text-[12px] font-semibold tabular-nums text-[#22201d]">
                      {formatQuantity(row.quantity)}
                    </span>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>

      <div className={`grid gap-5 ${selectedDishKey === ALL_DISHES_KEY ? 'xl:grid-cols-2' : ''}`}>
        {selectedDishKey === ALL_DISHES_KEY && <div className="ws-panel ws-panel-flush">
          <div className="flex items-center justify-between gap-3 border-b border-[#e4e1de] px-5 py-4">
            <h2 className="ws-heading">{s.lowSellers[lang] || s.lowSellers.en}</h2>
            <span className="ws-count">{lowSellers.length}</span>
          </div>
          {lowSellers.length === 0 ? (
            <CompactEmpty label={s.noSales[lang] || s.noSales.en} />
          ) : (
            <div className="max-h-[440px] overflow-y-auto">
              {lowSellers.map((dish, index) => (
                <div key={dish.key} className="ws-row grid grid-cols-[30px_44px_1fr_76px_96px] items-center gap-3 px-5 py-3">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#efece9] text-xs font-semibold tabular-nums text-[#68655f]">{index + 1}</span>
                  <div className="h-11 w-11 overflow-hidden rounded-[10px] border border-[#e4e1de] bg-[#efece9]">
                    {dish.image_url ? (
                      <img src={dish.image_url} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center">
                        <UtensilsCrossed size={13} className="text-[#a8a49e]" />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-[#22201d]">{dishDisplayName(dish, lang)}</p>
                    <p className="ws-caption truncate">{dishCategoryLabel(dish, categories, lang)}</p>
                  </div>
                  <span className={`text-right text-sm font-semibold tabular-nums ${dish.quantity === 0 ? 'text-[#c4262c]' : 'text-[#22201d]'}`}>
                    {dish.quantity === 0 ? '0' : formatQuantity(dish.quantity)}
                  </span>
                  <span className="text-right text-sm font-semibold tabular-nums text-[#22201d]"><RollingValue value={formatCurrency(dish.revenue)} /></span>
                </div>
              ))}
            </div>
          )}
        </div>}

        <div className="ws-panel ws-panel-flush">
          <div className="flex items-center justify-between gap-3 border-b border-[#e4e1de] px-5 py-4">
            <h2 className="ws-heading">{s.saleLog[lang] || s.saleLog.en}</h2>
            <span className="ws-count">{analysis.sales.length}</span>
          </div>
          {visibleSales.length === 0 ? (
            <CompactEmpty label={s.noSales[lang] || s.noSales.en} />
          ) : (
            <div className="max-h-[440px] overflow-y-auto">
              {visibleSales.map((sale, index) => (
                <div key={`${sale.orderId}-${sale.dishKey}-${index}`} className="ws-row px-5 py-3">
                  <div className="mb-1 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-[#22201d]">
                        {selectedDishKey === ALL_DISHES_KEY ? saleDishName(sale.dishKey, sale.dishName) : `#${String(sale.orderId).slice(-4).toUpperCase()}`}
                      </p>
                      <p className="ws-caption">{formatLongDateTime(sale.orderDate, lang, '—')}</p>
                    </div>
                    <p className="flex-shrink-0 text-sm font-semibold tabular-nums text-[#22201d]">{sale.includedInSet ? s.setRevenue[lang] : formatCurrency(sale.revenue)}</p>
                  </div>
                  <div className="ws-caption flex flex-wrap items-center gap-2">
                    <span>{s.qty[lang] || s.qty.en}: {formatQuantity(sale.quantity)}</span>
                    {sale.includedInSet && <span>· {s.included[lang]}: {saleDishName(sale.sourceKey, sale.sourceName)}</span>}
                    <span>·</span>
                    <span>{s.order[lang] || s.order.en}: #{String(sale.orderId).slice(-4).toUpperCase()}</span>
                    {sale.waiterName && (
                      <>
                        <span>·</span>
                        <span>{s.waiter[lang] || s.waiter.en}: {sale.waiterName.split(' ')[0]}</span>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// TAB 3 — SALES BY CATEGORY
// ─────────────────────────────────────────────────────────────────────────────
