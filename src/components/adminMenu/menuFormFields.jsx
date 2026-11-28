// Form primitives shared by the admin menu item and category dialogs.
import { useRef } from 'react'
import WorkspaceDialog from '../WorkspaceDialog'
import TimePicker24 from '../TimePicker24'
import { formatCurrency, formatPercent } from '../../lib/formatCurrency'
import { X, Bold, Lock } from 'lucide-react'
import { formatMoneyInput, normalizeMoneyInput, numberFromMoneyInput } from '../../lib/moneyInput'
import { getSaleProfitSummary } from '../../lib/profit'
import { hasRequiredMenuItemCost, isTechCardMenuItemCost } from '../../lib/menuItemCosts'
import { menuNameHasValidStart } from '../../lib/menuItemText'
import {
  MENU_SALE_UNIT_KG,
  MENU_SALE_UNIT_PIECE,
  menuPriceUnitSuffix,
  menuSaleUnitLabel,
  normalizeMenuSaleUnit,
} from '../../lib/menuSaleUnits'

// Every pop-up of this page is the shared WorkspaceDialog: dialog semantics, focus trap,
// Escape, a pinned title and a body that scrolls on its own.
export function Modal({ title, onClose, children, closeLabel, closeDisabled = false, variant = 'sheet', size = 'lg', footer = null, notice = null, initialFocusRef }) {
  return (
    <WorkspaceDialog
      title={title}
      onClose={onClose}
      closeLabel={closeLabel}
      variant={variant}
      size={size}
      busy={closeDisabled}
      footer={footer}
      notice={notice}
      initialFocusRef={initialFocusRef}
    >
      {children}
    </WorkspaceDialog>
  )
}

export function closeDialogLabel(lang) {
  return lang === 'uz' ? 'Yopish' : lang === 'ru' ? 'Закрыть' : 'Close'
}

// Schedule time in 24-hour form (the native time input follows the device locale and shows AM/PM).
// The stored value stays "HH:MM"; an empty value means "always shown", so the field can be cleared.
export function ScheduleTimeField({ label, value, onChange, lang, disabled = false }) {
  const time = String(value || '').slice(0, 5)
  const labels = {
    hour: lang === 'uz' ? 'Soat' : lang === 'ru' ? 'Часы' : 'Hour',
    minute: lang === 'uz' ? 'Daqiqa' : lang === 'ru' ? 'Минуты' : 'Minute',
    done: lang === 'uz' ? 'Tayyor' : lang === 'ru' ? 'Готово' : 'Done',
    clear: lang === 'uz' ? 'Vaqtni tozalash' : lang === 'ru' ? 'Очистить время' : 'Clear time',
  }
  const pick = next => {
    const [hour = '', minute = ''] = String(next || '').split(':')
    onChange(`${hour || '00'}:${minute || '00'}`)
  }
  return (
    <div className="flex min-w-0 items-end gap-1">
      <div className="min-w-0 flex-1">
        <TimePicker24
          value={time}
          onChange={pick}
          label={label}
          hourLabel={labels.hour}
          minuteLabel={labels.minute}
          doneLabel={labels.done}
          className="ws-input"
          disabled={disabled}
        />
      </div>
      {time && (
        <button
          type="button"
          onClick={() => onChange('')}
          disabled={disabled}
          aria-label={`${labels.clear}: ${label}`}
          title={labels.clear}
          className="ws-btn ws-btn-ghost ws-btn-sm ws-btn-icon shrink-0"
        >
          <X aria-hidden="true" />
        </button>
      )}
    </div>
  )
}

export function Field({ label, type = 'text', value, onChange, placeholder, error = '', ...inputProps }) {
  return (
    <div>
      <label className="ws-caption mb-1.5 block font-medium">{label}</label>
      <input
        type={type}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        aria-invalid={error ? true : undefined}
        {...inputProps}
        className={`ws-input ${error ? '!border-red-400' : ''}`}
      />
      {error ? <p role="alert" className="mt-1 text-xs font-medium text-[#c4262c]">{error}</p> : null}
    </div>
  )
}

export function menuNameStartError(lang, value) {
  if (menuNameHasValidStart(value)) return ''
  return lang === 'uz'
    ? 'Nom bosh harf yoki raqam bilan boshlanishi kerak'
    : lang === 'ru'
      ? 'Название должно начинаться с заглавной буквы или цифры'
      : 'Name must start with a capital letter or a number'
}

export function MoneyField({ label, value, onChange, placeholder, className = '', labelClassName = '', ...inputProps }) {
  const formattedPlaceholder = formatMoneyInput(placeholder) || placeholder
  return (
    <div>
      <label className={labelClassName || 'ws-caption mb-1.5 block font-medium'}>{label}</label>
      <input
        type="text"
        inputMode="numeric"
        value={formatMoneyInput(value)}
        onChange={event => onChange({ target: { value: normalizeMoneyInput(event.target.value) } })}
        placeholder={formattedPlaceholder}
        autoComplete="off"
        {...inputProps}
        className={className || 'ws-input tabular-nums'}
      />
    </div>
  )
}

function formatProfitPct(value, lang) {
  if (value == null) return '—'
  return formatPercent(value, lang)
}

export function ItemMarginBadge({ item, lang }) {
  if (item.cost_price == null || String(item.cost_price).trim() === '') return null
  const summary = getSaleProfitSummary(item.price, item.cost_price)
  if (!summary) return null
  const label = lang === 'uz' ? 'Marja' : lang === 'ru' ? 'Маржа' : 'Margin'
  return (
    <span className={`ws-badge tabular-nums ${summary.profit >= 0 ? 'ws-tone-positive' : 'ws-tone-negative'}`}>
      {label}: {formatProfitPct(summary.marginPct, lang)}
    </span>
  )
}

export function ProfitMarginPreview({ price, cost, lang, inheritedCost = false }) {
  if (String(price ?? '').trim() === '' || String(cost ?? '').trim() === '') return null
  const summary = getSaleProfitSummary(numberFromMoneyInput(price), numberFromMoneyInput(cost))
  if (!summary) return null

  const labels = lang === 'uz'
    ? { profit: 'Sotuv foydasi', margin: 'Marja', markup: 'Ustama', inherited: 'Asosiy tannarx' }
    : lang === 'ru'
      ? { profit: 'Прибыль с продажи', margin: 'Маржа', markup: 'Наценка', inherited: 'Себестоимость товара' }
      : { profit: 'Profit per sale', margin: 'Margin', markup: 'Markup', inherited: 'Parent cost' }
  const margin = formatProfitPct(summary.marginPct, lang)
  const markup = formatProfitPct(summary.markupPct, lang)
  const positive = summary.profit >= 0

  return (
    <div className={`flex flex-wrap items-center justify-between gap-2 rounded-[10px] border px-3 py-2 ${positive ? 'border-[#e4e1de] bg-[#f6f5f3]' : 'border-[#c4262c]/30 bg-[#c4262c]/[.06]'}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="ws-caption font-medium">{labels.profit}</span>
        {inheritedCost && <span className="ws-badge">{labels.inherited}</span>}
      </div>
      <div className={`flex items-center gap-2 text-sm font-semibold tabular-nums ${positive ? 'text-[#1d7a52]' : 'text-[#c4262c]'}`}>
        <span>{formatCurrency(summary.profit)}</span>
        <span className={`ws-badge ${positive ? 'ws-tone-positive' : 'ws-tone-negative'}`}>{labels.margin}: {margin}</span>
        <span className="ws-badge">{labels.markup}: {markup}</span>
      </div>
    </div>
  )
}

export function PricingFields({ form, setF, lang, compact = false, costRequired = false }) {
  const priceUnit = menuPriceUnitSuffix(form.sale_unit, lang)
  const techCardCost = isTechCardMenuItemCost(form)
  const labels = lang === 'uz'
    ? {
        title: 'Narx va foyda',
        private: 'Ichki ma’lumot',
        current: 'Hozirgi narx',
        old: 'Eski narx',
        cost: 'Haqiqiy tannarx',
        hint: 'Tannarx faqat sof foydani hisoblash uchun ishlatiladi. Menyu, buyurtma va cheklarda ko‘rsatilmaydi.',
        techCardHint: 'Bu tannarx texnologik kartadan hisoblangan. Uni o‘zgartirish uchun texnologik kartani tahrirlang.',
        required: 'Yangi mahsulot uchun haqiqiy tannarx majburiy.',
      }
    : lang === 'ru'
      ? {
          title: 'Цена и прибыль',
          private: 'Внутренние данные',
          current: 'Текущая цена',
          old: 'Старая цена',
          cost: 'Реальная себестоимость',
          hint: 'Себестоимость используется только для расчёта чистой прибыли. Она не показывается в меню, заказах и чеках.',
          techCardHint: 'Эта себестоимость рассчитана по техкарте. Чтобы изменить её, отредактируйте техкарту.',
          required: 'Для нового товара реальная себестоимость обязательна.',
        }
      : {
          title: 'Pricing and profit',
          private: 'Internal data',
          current: 'Current price',
          old: 'Old price',
          cost: 'Real cost',
          hint: 'Cost is used only to calculate net profit. It is never shown in menus, orders, or receipts.',
          techCardHint: 'This cost is calculated from the tech card. Edit the tech card to change it.',
          required: 'Real cost is required for every new product.',
        }
  const missingRequiredCost = costRequired && !hasRequiredMenuItemCost(form.cost_price)

  return (
    <div className={`rounded-xl border border-[#e4e1de] ${compact ? 'p-3' : 'p-4'}`}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="ws-heading">{labels.title}</p>
        <span className="ws-badge">
          <Lock size={12} />
          {labels.private}
        </span>
      </div>
      <div className={`grid gap-3 ${compact ? 'sm:grid-cols-1' : 'sm:grid-cols-3'}`}>
        <MoneyField label={`${labels.current} (UZS${priceUnit})`} value={form.price} onChange={setF('price')} placeholder="35000" />
        <MoneyField label={`${labels.old} (UZS)`} value={form.old_price} onChange={setF('old_price')} placeholder="40000" />
        <MoneyField
          label={`${labels.cost} (UZS${priceUnit})${costRequired ? ' *' : ''}`}
          value={form.cost_price}
          onChange={setF('cost_price')}
          placeholder="18000"
          required={costRequired}
          disabled={techCardCost}
          aria-required={costRequired}
          aria-invalid={missingRequiredCost}
          className={`ws-input tabular-nums disabled:cursor-not-allowed disabled:!bg-[#efece9] disabled:!text-[#68655f] ${
            missingRequiredCost ? '!border-[#c4262c]' : ''
          }`}
          labelClassName={`ws-caption mb-1.5 block font-medium ${missingRequiredCost ? '!text-[#c4262c]' : ''}`}
        />
      </div>
      {costRequired && (
        <p className={`ws-caption mt-2 font-medium ${missingRequiredCost ? '!text-[#c4262c]' : ''}`}>
          * {labels.required}
        </p>
      )}
      <div className="mt-3">
        <ProfitMarginPreview price={form.price} cost={form.cost_price} lang={lang} />
      </div>
      <p className="ws-caption mt-3">
        {techCardCost ? labels.techCardHint : labels.hint}
      </p>
    </div>
  )
}

export function SaleUnitField({ value, onChange, lang }) {
  const label = lang === 'uz' ? 'Sotish birligi' : lang === 'ru' ? 'Единица продажи' : 'Sold by'
  const hint = normalizeMenuSaleUnit(value) === MENU_SALE_UNIT_KG
    ? (lang === 'uz' ? 'Narx va tannarx 1 kg uchun. Ofitsiant vaznni o‘nlik son bilan kiritadi.' : lang === 'ru' ? 'Цена и себестоимость указаны за 1 кг. Официант вводит вес дробным числом.' : 'Price and real cost are per 1 kg. The waiter enters a decimal weight.')
    : (lang === 'uz' ? 'Miqdor faqat butun dona bilan kiritiladi.' : lang === 'ru' ? 'Количество вводится только целыми штуками.' : 'Quantity is entered in whole items.')

  return (
    <label className="block">
      <span className="ws-caption mb-1.5 block font-medium">{label}</span>
      <select
        value={normalizeMenuSaleUnit(value)}
        onChange={onChange}
        className="ws-input"
      >
        <option value={MENU_SALE_UNIT_PIECE}>{menuSaleUnitLabel(MENU_SALE_UNIT_PIECE, lang)}</option>
        <option value={MENU_SALE_UNIT_KG}>{menuSaleUnitLabel(MENU_SALE_UNIT_KG, lang)}</option>
      </select>
      <span className="ws-caption mt-1.5 block">{hint}</span>
    </label>
  )
}

export function DescriptionField({ label, value, onChange, onBlur, lang }) {
  const textareaRef = useRef(null)
  const boldLabel = lang === 'uz' ? 'Qalin' : lang === 'ru' ? 'Жирный' : 'Bold'

  function updateValue(nextValue) {
    onChange({ target: { value: nextValue } })
  }

  function applyBold() {
    const textarea = textareaRef.current
    if (!textarea) return
    const start = textarea.selectionStart
    const end = textarea.selectionEnd
    const current = String(value || '')
    const selected = current.slice(start, end)
    const insert = selected ? `**${selected}**` : '**bold**'
    const nextValue = `${current.slice(0, start)}${insert}${current.slice(end)}`
    updateValue(nextValue)
    window.requestAnimationFrame(() => {
      textarea.focus()
      const cursorStart = selected ? start + insert.length : start + 2
      const cursorEnd = selected ? cursorStart : start + 6
      textarea.setSelectionRange(cursorStart, cursorEnd)
    })
  }

  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <label className="ws-caption block font-medium">{label}</label>
        <button
          type="button"
          onClick={applyBold}
          title={boldLabel}
          aria-label={boldLabel}
          className="ws-btn ws-btn-outline ws-btn-sm ws-btn-icon"
        >
          <Bold size={15} />
        </button>
      </div>
      <textarea
        ref={textareaRef}
        value={value}
        onChange={onChange}
        onBlur={onBlur}
        rows={4}
        className="ws-input !h-auto min-h-[112px] resize-y leading-6"
      />
    </div>
  )
}
