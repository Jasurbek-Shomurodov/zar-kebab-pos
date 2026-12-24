import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, Search, Undo2, X } from 'lucide-react'
import CalendarPicker from './CalendarPicker'
import DateRangePicker from './DateRangePicker'
import WorkspaceDialog from './WorkspaceDialog'
import { OperationalLoading } from './OperationalState'
import { supabase } from '../lib/supabase'
import { collectPagedRows } from '../lib/orderHistory'
import { useMenuData } from '../store/appHooks'
import { getItemName } from '../lib/i18n'
import { isActiveMenuItem } from '../lib/menuItems'
import { bazaarUnitLabel, formatBazaarQuantity, getBazaarRange, todayBazaarDate } from '../lib/bazaar'
import { formatCurrency } from '../lib/formatCurrency'
import { formatLongDate } from '../lib/dateFormat'
import { withWriteTimeout } from '../lib/writeTimeout'
import {
  MAX_WRITE_OFF_NOTE_LENGTH,
  WRITE_OFF_KINDS,
  WRITE_OFF_REASONS,
  earliestWriteOffDate,
  menuItemStockVariants,
  stockWriteOffErrorCode,
  stockWriteOffMatchesSaved,
  stockWriteOffName,
  validateWriteOffDraft,
  writeOffReasonLabel,
} from '../lib/stockWriteOffs'
import { cancelStockWriteOff, loadStockWriteOffs, newStockWriteOffId, saveStockWriteOff } from '../lib/stockWriteOffsData'

const COPY = {
  en: {
    newTitle: 'New write-off', newHelp: 'Record goods that are missing, spoiled or damaged. A menu product’s available count goes down by the same amount.',
    kind: 'What is written off', ingredient: 'Ingredient', product: 'Menu product',
    item: 'Item', searchIngredient: 'Search ingredients…', searchProduct: 'Search menu products…', change: 'Change', noMatches: 'Nothing found.', typeToSearch: 'Type a name to search.',
    variant: 'Variant', quantity: 'Quantity', date: 'Date', reason: 'Reason', note: 'Note', notePlaceholder: 'What happened (optional)',
    onShelf: count => `Available now: ${count}`, notCounted: 'This item is not counted, so only the loss is recorded.', ingredientNoStock: 'Ingredient stock is not counted: the quantity and its value are recorded.',
    save: 'Write off', saving: 'Saving…', saved: 'Write-off saved.',
    listTitle: 'Write-offs', total: 'Total written off', empty: 'No write-offs in this period.', loading: 'Loading write-offs…', retry: 'Try again',
    value: 'Value', perUnit: 'per', by: 'By', cancelled: 'Cancelled', cancelledBy: 'Cancelled by', countReturned: count => `Count put back: ${count}`, countTaken: count => `Count lowered by ${count}`,
    cancel: 'Cancel write-off', cancelTitle: 'Cancel this write-off?', cancelHelp: 'The record stays in the list as cancelled and the available count is put back.', cancelNote: 'Why it is cancelled', keep: 'Keep', cancelling: 'Cancelling…',
    costBazaar: 'bazaar price', costEstimate: 'estimate price', costProduct: 'product cost', costVariant: 'variant cost',
    readOnly: 'Only an owner or admin with Ingredients access can write off stock.',
    errors: {
      item: 'Choose what is written off.', variant: 'Choose the variant.', quantity: 'Enter a quantity greater than zero (up to three decimals).', quantityWhole: 'Enter a whole number of pieces.',
      exceedsStock: stock => `Only ${stock} available. Enter ${stock} or less.`, date: 'Choose today or one of the three days before.', reason: 'Choose a reason.', note: 'The note is too long.',
      monthClosed: 'This month is closed as owner profit and cannot change.', itemGone: 'This item no longer exists. Choose another.', forbidden: 'Only an owner or admin with Ingredients access can do this.',
      migrationMissing: 'Write-offs are not set up in the database yet (migration 314).', failed: 'Could not save. Check the connection and try again.', alreadySaved: 'An earlier attempt was already saved. Check the list below before saving again.', loadFailed: 'Could not load write-offs.', range: 'Choose a range of at most 366 days.', ingredientsFailed: 'Could not load the ingredient list.',
    },
  },
  ru: {
    newTitle: 'Новое списание', newHelp: 'Запишите товар, которого не хватает, который испорчен или повреждён. У позиции меню доступное количество уменьшится на столько же.',
    kind: 'Что списывается', ingredient: 'Ингредиент', product: 'Позиция меню',
    item: 'Позиция', searchIngredient: 'Поиск ингредиентов…', searchProduct: 'Поиск позиций меню…', change: 'Изменить', noMatches: 'Ничего не найдено.', typeToSearch: 'Введите название для поиска.',
    variant: 'Вариант', quantity: 'Количество', date: 'Дата', reason: 'Причина', note: 'Примечание', notePlaceholder: 'Что произошло (необязательно)',
    onShelf: count => `Сейчас в наличии: ${count}`, notCounted: 'Количество этой позиции не ведётся, поэтому записывается только потеря.', ingredientNoStock: 'Остатки ингредиентов не ведутся: записываются количество и его стоимость.',
    save: 'Списать', saving: 'Сохранение…', saved: 'Списание сохранено.',
    listTitle: 'Списания', total: 'Всего списано', empty: 'За этот период списаний нет.', loading: 'Загрузка списаний…', retry: 'Повторить',
    value: 'Стоимость', perUnit: 'за', by: 'Записал(а)', cancelled: 'Отменено', cancelledBy: 'Отменил(а)', countReturned: count => `Возвращено в наличие: ${count}`, countTaken: count => `Наличие уменьшено на ${count}`,
    cancel: 'Отменить списание', cancelTitle: 'Отменить это списание?', cancelHelp: 'Запись останется в списке как отменённая, а доступное количество вернётся.', cancelNote: 'Почему отменяется', keep: 'Оставить', cancelling: 'Отмена…',
    costBazaar: 'цена с базара', costEstimate: 'расчётная цена', costProduct: 'себестоимость позиции', costVariant: 'себестоимость варианта',
    readOnly: 'Списывать может только владелец или администратор с доступом к ингредиентам.',
    errors: {
      item: 'Выберите, что списывается.', variant: 'Выберите вариант.', quantity: 'Введите количество больше нуля (до трёх знаков после запятой).', quantityWhole: 'Введите целое число штук.',
      exceedsStock: stock => `В наличии только ${stock}. Введите ${stock} или меньше.`, date: 'Выберите сегодня или один из трёх предыдущих дней.', reason: 'Выберите причину.', note: 'Примечание слишком длинное.',
      monthClosed: 'Этот месяц закрыт как прибыль владельца и не может меняться.', itemGone: 'Этой позиции больше нет. Выберите другую.', forbidden: 'Это может сделать только владелец или администратор с доступом к ингредиентам.',
      migrationMissing: 'Списания ещё не настроены в базе данных (миграция 314).', failed: 'Не удалось сохранить. Проверьте соединение и повторите.', alreadySaved: 'Предыдущая попытка уже сохранена. Проверьте список ниже, прежде чем сохранять снова.', loadFailed: 'Не удалось загрузить списания.', range: 'Выберите период не более 366 дней.', ingredientsFailed: 'Не удалось загрузить список ингредиентов.',
    },
  },
  uz: {
    newTitle: 'Yangi hisobdan chiqarish', newHelp: 'Yetishmayotgan, buzilgan yoki shikastlangan mahsulotni yozing. Menyu mahsulotining mavjud soni shuncha kamayadi.',
    kind: 'Nima hisobdan chiqariladi', ingredient: 'Masalliq', product: 'Menyu mahsuloti',
    item: 'Mahsulot', searchIngredient: 'Masalliq qidirish…', searchProduct: 'Menyu mahsulotini qidirish…', change: 'O‘zgartirish', noMatches: 'Hech narsa topilmadi.', typeToSearch: 'Qidirish uchun nom yozing.',
    variant: 'Variant', quantity: 'Miqdor', date: 'Sana', reason: 'Sabab', note: 'Izoh', notePlaceholder: 'Nima bo‘ldi (ixtiyoriy)',
    onShelf: count => `Hozir mavjud: ${count}`, notCounted: 'Bu mahsulot soni yuritilmaydi, shuning uchun faqat yo‘qotish yoziladi.', ingredientNoStock: 'Masalliq qoldig‘i yuritilmaydi: miqdor va uning qiymati yoziladi.',
    save: 'Hisobdan chiqarish', saving: 'Saqlanmoqda…', saved: 'Hisobdan chiqarish saqlandi.',
    listTitle: 'Hisobdan chiqarishlar', total: 'Jami hisobdan chiqarilgan', empty: 'Bu davrda hisobdan chiqarish yo‘q.', loading: 'Hisobdan chiqarishlar yuklanmoqda…', retry: 'Qayta urinish',
    value: 'Qiymati', perUnit: 'har', by: 'Yozgan', cancelled: 'Bekor qilingan', cancelledBy: 'Bekor qilgan', countReturned: count => `Mavjud songa qaytarildi: ${count}`, countTaken: count => `Mavjud son ${count} ga kamaydi`,
    cancel: 'Hisobdan chiqarishni bekor qilish', cancelTitle: 'Bu hisobdan chiqarish bekor qilinsinmi?', cancelHelp: 'Yozuv ro‘yxatda bekor qilingan holda qoladi, mavjud son qaytariladi.', cancelNote: 'Nega bekor qilinmoqda', keep: 'Qoldirish', cancelling: 'Bekor qilinmoqda…',
    costBazaar: 'bozor narxi', costEstimate: 'taxminiy narx', costProduct: 'mahsulot tannarxi', costVariant: 'variant tannarxi',
    readOnly: 'Faqat masalliqlarga ruxsati bor egasi yoki administrator hisobdan chiqara oladi.',
    errors: {
      item: 'Nima hisobdan chiqarilishini tanlang.', variant: 'Variantni tanlang.', quantity: 'Noldan katta miqdor kiriting (verguldan keyin uch xonagacha).', quantityWhole: 'Butun dona sonini kiriting.',
      exceedsStock: stock => `Faqat ${stock} ta mavjud. ${stock} yoki kamroq kiriting.`, date: 'Bugun yoki oldingi uch kundan birini tanlang.', reason: 'Sababni tanlang.', note: 'Izoh juda uzun.',
      monthClosed: 'Bu oy egasi foydasi sifatida yopilgan va o‘zgartirilmaydi.', itemGone: 'Bu mahsulot endi yo‘q. Boshqasini tanlang.', forbidden: 'Buni faqat masalliqlarga ruxsati bor egasi yoki administrator qila oladi.',
      migrationMissing: 'Hisobdan chiqarish hali ma’lumotlar bazasida sozlanmagan (314-migratsiya).', failed: 'Saqlab bo‘lmadi. Aloqani tekshirib, qayta urinib ko‘ring.', alreadySaved: 'Oldingi urinish allaqachon saqlangan. Qayta saqlashdan oldin quyidagi ro‘yxatni tekshiring.', loadFailed: 'Hisobdan chiqarishlarni yuklab bo‘lmadi.', range: '366 kundan oshmaydigan davrni tanlang.', ingredientsFailed: 'Masalliqlar ro‘yxatini yuklab bo‘lmadi.',
    },
  },
}

const DATE_LABELS = {
  en: { from: 'From', to: 'To', today: 'Today', month: 'This month', previousMonth: 'Previous month', presets: 'Presets', previousWeek: 'Previous week', previousCurrentWeek: 'Previous & current week', currentWeek: 'Current week', currentNextWeek: 'Current & next week', nextWeek: 'Next week', nextMonth: 'Next month', applyRange: 'Apply range', cancel: 'Cancel', selectDateRange: 'Select date range', weekdays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] },
  ru: { from: 'С', to: 'По', today: 'Сегодня', month: 'Текущий месяц', previousMonth: 'Прошлый месяц', presets: 'Готовые периоды', previousWeek: 'Прошлая неделя', previousCurrentWeek: 'Прошлая и текущая неделя', currentWeek: 'Текущая неделя', currentNextWeek: 'Текущая и следующая неделя', nextWeek: 'Следующая неделя', nextMonth: 'Следующий месяц', applyRange: 'Применить период', cancel: 'Отмена', selectDateRange: 'Выбрать период', weekdays: ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'] },
  uz: { from: 'Dan', to: 'Gacha', today: 'Bugun', month: 'Joriy oy', previousMonth: 'O‘tgan oy', presets: 'Tayyor davrlar', previousWeek: 'O‘tgan hafta', previousCurrentWeek: 'O‘tgan va joriy hafta', currentWeek: 'Joriy hafta', currentNextWeek: 'Joriy va keyingi hafta', nextWeek: 'Keyingi hafta', nextMonth: 'Keyingi oy', applyRange: 'Davrni qo‘llash', cancel: 'Bekor qilish', selectDateRange: 'Davrni tanlang', weekdays: ['Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh', 'Ya'] },
}

const COST_SOURCE_KEY = { bazaar: 'costBazaar', estimate: 'costEstimate', product: 'costProduct', variant: 'costVariant' }
const searchKey = value => String(value || '').toLowerCase().replace(/[’‘ʻʼ`]/g, "'").trim().replace(/\s+/g, ' ')
const emptyDraft = today => ({ kind: 'ingredient', productKey: '', menuItemId: '', variantGroupId: '', variantOptionId: '', quantity: '', date: today, reason: 'missing', note: '' })

// A stored error is a code (plus the count, when there is one); the words are
// chosen at render so a language switch never leaves an old-language message.
function errorText(l, failure) {
  if (!failure) return ''
  const message = l.errors[failure.error] || l.errors.failed
  return typeof message === 'function' ? message(failure.stock) : message
}

const unitLabel = (unit, lang) => bazaarUnitLabel(unit === 'piece' ? 'pcs' : unit, lang)

export default function StockWriteOffs({ lang = 'ru', canManage = false }) {
  const l = COPY[lang] || COPY.en
  const { menuItems } = useMenuData()
  const today = todayBazaarDate()

  // ── Ingredient names for the picker (prices stay in the database) ─────────
  const [ingredients, setIngredients] = useState({ status: 'loading', rows: [] })
  const [ingredientRetry, setIngredientRetry] = useState(0)
  useEffect(() => {
    if (!canManage) return undefined
    let active = true
    setIngredients(current => ({ ...current, status: 'loading' }))
    collectPagedRows((from, to) => supabase
      .from('bazaar_product_catalog')
      .select('product_key, product_name, unit')
      .eq('is_catalog_managed', true)
      .eq('is_active', true)
      .order('product_name')
      .order('product_key')
      .range(from, to))
      .then(rows => { if (active) setIngredients({ status: 'ready', rows: rows || [] }) })
      .catch(() => { if (active) setIngredients({ status: 'error', rows: [] }) })
    return () => { active = false }
  }, [canManage, ingredientRetry])

  const products = useMemo(() => menuItems.filter(isActiveMenuItem), [menuItems])

  // ── The list ──────────────────────────────────────────────────────────────
  const initialRange = useMemo(() => getBazaarRange('month'), [])
  const [rangeKey, setRangeKey] = useState('month')
  const [from, setFrom] = useState(initialRange.dateFrom)
  const [to, setTo] = useState(initialRange.dateTo)
  const [reload, setReload] = useState(0)
  const [list, setList] = useState({ status: 'loading', data: null, failure: null })
  useEffect(() => {
    if (!canManage) return undefined
    const controller = new AbortController()
    let active = true
    const days = (Date.parse(to) - Date.parse(from)) / 86400000
    if (!from || !to || !Number.isFinite(days) || days < 0 || days > 366) {
      setList({ status: 'error', data: null, failure: { error: 'range' } })
      return undefined
    }
    setList(current => ({ status: 'loading', data: current.data, failure: null }))
    loadStockWriteOffs(from, to, { signal: controller.signal })
      .then(data => { if (active) setList({ status: 'ready', data, failure: null }) })
      .catch(error => {
        if (!active) return
        const failure = stockWriteOffErrorCode(error)
        setList({ status: 'error', data: null, failure: failure.error === 'failed' ? { error: 'loadFailed' } : failure })
      })
    return () => { active = false; controller.abort() }
  }, [canManage, from, to, reload])

  // ── The form ──────────────────────────────────────────────────────────────
  const [draft, setDraft] = useState(() => emptyDraft(today))
  const [query, setQuery] = useState('')
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState(null)
  const [savedAt, setSavedAt] = useState(0)
  // One id per filled-in form: a retry after a lost answer reuses it.
  const requestId = useRef('')
  // The id is kept across edits until a save is known to be stored: if an earlier
  // attempt did reach the database, the next one is refused instead of doubled.
  const set = patch => { setDraft(current => ({ ...current, ...patch })); setFailure(null); setSavedAt(0) }

  const ingredient = draft.kind === 'ingredient' ? ingredients.rows.find(row => row.product_key === draft.productKey) : null
  const product = draft.kind === 'product' ? products.find(item => item.id === draft.menuItemId) : null
  const variants = useMemo(() => (product ? menuItemStockVariants(product, lang) : []), [product, lang])
  const variant = variants.find(option => option.optionId === draft.variantOptionId) || null
  const wholeOnly = Boolean(product) && (product.sale_unit || product.saleUnit || 'piece') === 'piece'
  const stock = !product || !wholeOnly ? 0 : variants.length ? (variant?.stock || 0) : Math.max(0, Number(product.stock_count ?? product.stockCount) || 0)
  const chosen = Boolean(ingredient || product)
  const unit = ingredient ? unitLabel(ingredient.unit, lang) : product ? unitLabel(product.sale_unit || product.saleUnit || 'piece', lang) : ''

  const matches = useMemo(() => {
    const words = searchKey(query).split(' ').filter(Boolean)
    if (!words.length) return []
    const rows = draft.kind === 'ingredient'
      ? ingredients.rows.map(row => ({ key: row.product_key, name: row.product_name, sub: unitLabel(row.unit, lang) }))
      : products.map(item => ({ key: item.id, name: getItemName(item, lang), sub: '' }))
    return rows.filter(row => words.every(word => searchKey(row.name).includes(word))).slice(0, 30)
  }, [query, draft.kind, ingredients.rows, products, lang])

  const submit = useCallback(async event => {
    event.preventDefault()
    if (saving) return
    const checked = validateWriteOffDraft(draft, { today, stock, wholeOnly, needsVariant: variants.length > 0 })
    if (checked.error) { setFailure(checked); return }
    if (!requestId.current) requestId.current = newStockWriteOffId()
    const id = requestId.current
    setSaving(true)
    setFailure(null)
    try {
      try {
        await withWriteTimeout(signal => saveStockWriteOff(id, checked.value, { signal }), 'stockWriteOff')
      } catch (error) {
        // An unknown outcome: read the day back and treat it as saved only when the stored write-off is the one sent.
        const stored = await loadStockWriteOffs(checked.value.date, checked.value.date).catch(() => null)
        if (!stockWriteOffMatchesSaved(stored, id, checked.value)) throw error
      }
      requestId.current = ''
      setDraft(current => ({ ...emptyDraft(today), kind: current.kind, date: current.date }))
      setQuery('')
      setSavedAt(Date.now())
      setReload(count => count + 1)
    } catch (error) {
      const failed = stockWriteOffErrorCode(error)
      if (failed.error === 'alreadySaved') {
        // The earlier attempt is stored: show it in the list and start a new id.
        requestId.current = ''
        setReload(count => count + 1)
      }
      setFailure(failed)
    } finally {
      setSaving(false)
    }
  }, [draft, saving, stock, today, variants.length, wholeOnly])

  // ── Cancelling ────────────────────────────────────────────────────────────
  const [cancelTarget, setCancelTarget] = useState(null)
  const [cancelNote, setCancelNote] = useState('')
  const [cancelling, setCancelling] = useState(false)
  const [cancelFailure, setCancelFailure] = useState(null)
  const confirmCancel = useCallback(async () => {
    if (!cancelTarget || cancelling) return
    setCancelling(true)
    setCancelFailure(null)
    try {
      try {
        await withWriteTimeout(signal => cancelStockWriteOff(cancelTarget.id, cancelNote.trim(), { signal }), 'stockWriteOffCancel')
      } catch (error) {
        const stored = await loadStockWriteOffs(cancelTarget.date, cancelTarget.date).catch(() => null)
        if (!stored?.writeOffs.find(row => row.id === cancelTarget.id)?.cancelled) throw error
      }
      setCancelTarget(null)
      setCancelNote('')
      setReload(count => count + 1)
    } catch (error) {
      setCancelFailure(stockWriteOffErrorCode(error))
    } finally {
      setCancelling(false)
    }
  }, [cancelTarget, cancelNote, cancelling])

  if (!canManage) {
    return <section className="ws-panel"><h2 className="ws-display">{l.listTitle}</h2><p className="ws-notice ws-tone-caution mt-4">{l.readOnly}</p></section>
  }

  const rows = list.data?.writeOffs || []
  return (
    <>
      <section className="ws-panel" aria-labelledby="write-off-new-heading">
        <h2 id="write-off-new-heading" className="ws-display">{l.newTitle}</h2>
        <p className="ws-muted mt-1">{l.newHelp}</p>
        <form onSubmit={submit} className="mt-4 grid max-w-3xl gap-4" noValidate>
          <div className="ws-caption font-medium">
            <span className="block">{l.kind}</span>
            <div role="group" aria-label={l.kind} className="ws-segmented mt-1.5">
              {WRITE_OFF_KINDS.map(kind => (
                <button key={kind} type="button" aria-pressed={draft.kind === kind}
                  onClick={() => { if (draft.kind !== kind) { set({ kind, productKey: '', menuItemId: '', variantGroupId: '', variantOptionId: '', quantity: '' }); setQuery('') } }}>
                  {l[kind]}
                </button>
              ))}
            </div>
          </div>

          <div className="ws-caption font-medium">
            <span className="block">{l.item}</span>
            {chosen ? (
              <div className="mt-1.5 flex flex-wrap items-center gap-2 rounded-[10px] bg-[#efece9] px-3 py-2">
                <span className="min-w-0 flex-1 text-sm font-semibold text-[#22201d]">{ingredient ? ingredient.product_name : getItemName(product, lang)}</span>
                <button type="button" className="ws-btn ws-btn-ghost ws-btn-sm" onClick={() => { set({ productKey: '', menuItemId: '', variantGroupId: '', variantOptionId: '', quantity: '' }); setQuery('') }}>
                  <X size={14} aria-hidden="true" />{l.change}
                </button>
              </div>
            ) : (
              <>
                <div className="relative mt-1.5">
                  <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#68655f]" aria-hidden="true" />
                  <input type="search" value={query} onChange={event => setQuery(event.target.value)} className="ws-input !pl-9"
                    placeholder={draft.kind === 'ingredient' ? l.searchIngredient : l.searchProduct}
                    aria-label={draft.kind === 'ingredient' ? l.searchIngredient : l.searchProduct}
                    aria-invalid={failure?.error === 'item' || undefined} />
                </div>
                {draft.kind === 'ingredient' && ingredients.status === 'error' ? (
                  <div role="alert" className="ws-notice ws-tone-negative mt-2"><p>{l.errors.ingredientsFailed}</p><button type="button" className="ws-btn ws-btn-outline ws-btn-sm mt-2" onClick={() => setIngredientRetry(count => count + 1)}>{l.retry}</button></div>
                ) : !searchKey(query) ? (
                  <p className="ws-caption mt-2 font-normal">{l.typeToSearch}</p>
                ) : draft.kind === 'ingredient' && ingredients.status === 'loading' ? (
                  <OperationalLoading title={l.loading} layout="writeOffRows" className="mt-2" />
                ) : !matches.length ? (
                  <p className="ws-caption mt-2 font-normal">{l.noMatches}</p>
                ) : (
                  <ul className="mt-2 max-h-64 overflow-y-auto rounded-[10px] border border-[#e4e1de] bg-white">
                    {matches.map(match => (
                      <li key={match.key} className="border-b border-[#e4e1de] last:border-b-0">
                        <button type="button" className="flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm font-medium text-[#22201d] hover:bg-[#ebe8e5]"
                          onClick={() => set(draft.kind === 'ingredient' ? { productKey: match.key } : { menuItemId: match.key, variantGroupId: '', variantOptionId: '' })}>
                          <span className="min-w-0">{match.name}</span>
                          {match.sub && <span className="ws-caption flex-shrink-0 font-normal">{match.sub}</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>

          {product && variants.length > 0 && (
            <div className="ws-caption font-medium">
              <span className="block">{l.variant}</span>
              <div role="group" aria-label={l.variant} className="mt-1.5 flex flex-wrap gap-2">
                {variants.map(option => (
                  <button key={`${option.groupId}:${option.optionId}`} type="button" aria-pressed={draft.variantOptionId === option.optionId}
                    className={`ws-btn ws-btn-sm ${draft.variantOptionId === option.optionId ? 'ws-btn-primary' : 'ws-btn-outline'}`}
                    onClick={() => set({ variantGroupId: option.groupId, variantOptionId: option.optionId })}>
                    {option.label}{wholeOnly && option.stock > 0 ? ` · ${option.stock}` : ''}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="ws-caption block font-medium">{l.quantity}{unit ? `, ${unit}` : ''}
              <input type="text" inputMode={wholeOnly ? 'numeric' : 'decimal'} value={draft.quantity} onChange={event => set({ quantity: event.target.value })}
                className="ws-input mt-1.5 tabular-nums" autoComplete="off"
                aria-invalid={['quantity', 'quantityWhole', 'exceedsStock'].includes(failure?.error) || undefined} />
              {chosen && (
                <span className="mt-1.5 block font-normal">
                  {ingredient ? l.ingredientNoStock : stock > 0 ? l.onShelf(stock) : (variants.length > 0 && !variant) ? '' : l.notCounted}
                </span>
              )}
            </label>
            <div className="ws-caption font-medium">
              <span id="write-off-date-label" className="block">{l.date}</span>
              <div className="mt-1.5">
                <CalendarPicker value={draft.date} onChange={value => set({ date: value })} lang={lang} min={earliestWriteOffDate(today)} max={today} aria-labelledby="write-off-date-label" />
              </div>
            </div>
          </div>

          <div className="ws-caption font-medium">
            <span className="block">{l.reason}</span>
            <div role="group" aria-label={l.reason} className="mt-1.5 flex flex-wrap gap-2">
              {WRITE_OFF_REASONS.map(reason => (
                <button key={reason} type="button" aria-pressed={draft.reason === reason}
                  className={`ws-btn ws-btn-sm ${draft.reason === reason ? 'ws-btn-primary' : 'ws-btn-outline'}`}
                  onClick={() => set({ reason })}>
                  {writeOffReasonLabel(reason, lang)}
                </button>
              ))}
            </div>
          </div>

          <label className="ws-caption block font-medium">{l.note}
            <textarea value={draft.note} onChange={event => set({ note: event.target.value })} rows={2} maxLength={MAX_WRITE_OFF_NOTE_LENGTH}
              placeholder={l.notePlaceholder} className="ws-input mt-1.5" />
          </label>

          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" className="ws-btn ws-btn-primary" disabled={saving}>
              {saving && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
              {saving ? l.saving : l.save}
            </button>
            {failure && <p role="alert" className="text-sm font-medium text-[#c4262c]">{errorText(l, failure)}</p>}
            {!failure && savedAt > 0 && <p role="status" className="text-sm font-medium text-[#1d7a52]">{l.saved}</p>}
          </div>
        </form>
      </section>

      <section className="ws-panel" aria-labelledby="write-off-list-heading">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="write-off-list-heading" className="ws-display">{l.listTitle}</h2>
          {list.status === 'ready' && (
            <p className="ws-caption">{l.total}: <span className="whitespace-nowrap text-base font-semibold tabular-nums text-[#22201d]">{formatCurrency(list.data.total)}</span></p>
          )}
        </div>
        <div className="mt-4">
          <DateRangePicker l={DATE_LABELS[lang] || DATE_LABELS.en} lang={lang} rangeKey={rangeKey} dateFrom={from} dateTo={to} today={today}
            onPreset={key => { const range = getBazaarRange(key); setRangeKey(key); setFrom(range.dateFrom); setTo(range.dateTo) }}
            onApply={(dateFrom, dateTo) => { setRangeKey('custom'); setFrom(dateFrom); setTo(dateTo) }} />
        </div>
        <div className="mt-4">
          {list.status === 'error' ? (
            <div role="alert" className="ws-notice ws-tone-negative"><p>{errorText(l, list.failure)}</p><button type="button" onClick={() => setReload(count => count + 1)} className="ws-btn ws-btn-outline ws-btn-sm mt-2">{l.retry}</button></div>
          ) : list.status === 'loading' && !list.data ? (
            <OperationalLoading title={l.loading} layout="writeOffRows" />
          ) : !rows.length ? (
            <p className="ws-empty">{l.empty}</p>
          ) : (
            <ul>
              {rows.map(row => (
                <li key={row.id} className="ws-row flex flex-wrap items-start justify-between gap-x-4 gap-y-2 py-3">
                  <div className="min-w-0 flex-1 basis-64">
                    <p className={`text-[15px] font-semibold leading-snug ${row.cancelled ? 'text-[#68655f] line-through' : 'text-[#22201d]'}`}>{stockWriteOffName(row, lang)}</p>
                    <p className="ws-caption mt-1">
                      {formatLongDate(row.date, lang, row.date)} · <span className="whitespace-nowrap tabular-nums">{formatBazaarQuantity(row.quantity)} {unitLabel(row.unit, lang)}</span> · <span className="whitespace-nowrap tabular-nums">{formatCurrency(Math.round(row.unitCost))}</span> {l.perUnit} {unitLabel(row.unit, lang)} ({l[COST_SOURCE_KEY[row.costSource]] || l.costEstimate})
                    </p>
                    <p className="ws-caption mt-1">
                      {l.by}: {row.createdByName || '—'}
                      {row.stockDeducted + row.parentStockDeducted > 0 && ` · ${(row.cancelled ? l.countReturned : l.countTaken)(row.stockDeducted || row.parentStockDeducted)}`}
                    </p>
                    {row.note && <p className="mt-1 whitespace-pre-wrap text-sm text-[#22201d]">{row.note}</p>}
                    {row.cancelled && <p className="ws-caption mt-1">{l.cancelledBy}: {row.cancelledByName || '—'}{row.cancelNote ? ` · ${row.cancelNote}` : ''}</p>}
                  </div>
                  <div className="flex flex-shrink-0 flex-col items-end gap-2">
                    <span className={`whitespace-nowrap text-[15px] font-semibold tabular-nums ${row.cancelled ? 'text-[#68655f] line-through' : 'text-[#c4262c]'}`}>{formatCurrency(row.totalValue)}</span>
                    <span className="flex flex-wrap items-center justify-end gap-2">
                      <span className={`ws-badge ${row.cancelled ? '' : 'ws-tone-caution'}`}>{row.cancelled ? l.cancelled : writeOffReasonLabel(row.reason, lang)}</span>
                      {!row.cancelled && (
                        <button type="button" className="ws-btn ws-btn-outline ws-btn-sm" onClick={() => { setCancelTarget(row); setCancelNote(''); setCancelFailure(null) }}>
                          <Undo2 size={14} aria-hidden="true" />{l.cancel}
                        </button>
                      )}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {cancelTarget && (
        <WorkspaceDialog
          variant="alert"
          title={l.cancelTitle}
          description={`${stockWriteOffName(cancelTarget, lang)} · ${formatBazaarQuantity(cancelTarget.quantity)} ${unitLabel(cancelTarget.unit, lang)} · ${formatCurrency(cancelTarget.totalValue)}`}
          onClose={() => setCancelTarget(null)}
          closeLabel={l.keep}
          busy={cancelling}
          footer={(
            <>
              <button type="button" className="ws-btn ws-btn-outline" onClick={() => setCancelTarget(null)} disabled={cancelling}>{l.keep}</button>
              <button type="button" className="ws-btn ws-btn-danger-solid" onClick={confirmCancel} disabled={cancelling}>
                {cancelling && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
                {cancelling ? l.cancelling : l.cancel}
              </button>
            </>
          )}
        >
          <p className="ws-muted">{l.cancelHelp}</p>
          <label className="ws-caption mt-4 block font-medium">{l.cancelNote}
            <textarea value={cancelNote} onChange={event => setCancelNote(event.target.value)} rows={2} maxLength={MAX_WRITE_OFF_NOTE_LENGTH} className="ws-input mt-1.5" />
          </label>
          {cancelFailure && <p role="alert" className="mt-3 text-sm font-medium text-[#c4262c]">{errorText(l, cancelFailure)}</p>}
        </WorkspaceDialog>
      )}
    </>
  )
}
