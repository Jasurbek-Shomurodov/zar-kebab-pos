// Badges, cards and small helpers shared by the Reports tabs.
import { useState, useEffect } from 'react'
import { getCategoryName } from '../../lib/i18n'
import { formatCurrency, formatGroupedNumber } from '../../lib/formatCurrency'
import { getOrderPaymentBreakdown, toLocalDateStr } from '../../lib/analytics'
import { getPriceModeLabel, normalizePriceMode } from '../../lib/priceModes'
import {
  CreditCard,
  Monitor,
  Banknote,
  BarChart2,
  Tag,
  HelpCircle,
  Globe2,
  UserRound,
  FileSpreadsheet,
  Check,
} from 'lucide-react'
import { inferOrderType, orderTypeLabel } from '../../lib/orderTypes'
import { formatLongDateTime } from '../../lib/dateFormat'
import { RollingValue } from '../RollingNumber'
import { salaryPayerName, useOrderSalaryPayers } from '../../lib/orderSalaryPayers'

// Hours other than the peak: the brand orange, lighter, still a mark colour in both themes.
export const HOUR_REST_COLOR = 'color-mix(in srgb, var(--ws-primary) 45%, var(--ws-card))'

/** Payment method with fallback */
function getPaymentMethod(o) {
  const breakdown = getOrderPaymentBreakdown(o)
  if (breakdown.length > 1) return 'mixed'
  return breakdown[0]?.method || o.payment_method || null
}

export function PriceModeBadge({ mode, lang }) {
  const normalized = normalizePriceMode(mode)
  const tourist = normalized === 'tourist'
  const Icon = tourist ? Globe2 : UserRound
  return (
    <span className={`ws-badge ${tourist ? 'ws-tone-info' : ''}`}>
      <Icon size={11} aria-hidden="true" />
      {getPriceModeLabel(normalized, lang)}
    </span>
  )
}

export const PAGE_SIZE    = 8

const STATUS_CFG = {
  paid:      { label: { uz: 'To\'landi',   ru: 'Оплачен',    en: 'Paid'      }, cls: 'ws-tone-positive' },
  unpaid:    { label: { uz: 'To\'lanmagan',ru: 'Не оплачен', en: 'Unpaid'    }, cls: 'ws-tone-caution'  },
  cancelled: { label: { uz: 'Bekor',       ru: 'Отменён',    en: 'Cancelled' }, cls: 'ws-tone-negative' },
}

export const PAY_CFG = {
  salary: { label: { uz: 'Maoshdan', ru: 'Из зарплаты', en: 'Salary deduction' }, cls: 'ws-tone-info', Icon: Banknote, bar: '#2a6fdb' },
  cash:     { label: { uz: 'Naqd',      ru: 'Наличные',   en: 'Cash'     }, cls: 'ws-tone-positive', Icon: Banknote,   bar: '#1d7a52' },
  card:     { label: { uz: 'Karta',     ru: 'Карта',      en: 'Card'     }, cls: 'ws-tone-info',     Icon: CreditCard, bar: '#2a6fdb' },
  terminal: { label: { uz: 'Terminal',  ru: 'Терминал',   en: 'Terminal' }, cls: 'ws-tone-accent',   Icon: Monitor,    bar: '#ff5a00' },
  loyalty_card: { label: { uz: 'Sodiqlik', ru: 'Лояльность', en: 'Loyalty' }, cls: 'ws-tone-caution', Icon: Tag, bar: '#9a5a00' },
  mixed:    { label: { uz: 'Aralash',    ru: 'Смешанная',  en: 'Mixed'    }, cls: '',                 Icon: CreditCard, bar: '#68655f' },
  unknown:  { label: { uz: "Noma'lum",  ru: 'Неизвестно', en: 'Unknown'  }, cls: '',                 Icon: HelpCircle, bar: '#a8a49e' },
}

// ─────────────────────────────────────────────────────────────────────────────
// SMALL UI ATOMS
// ─────────────────────────────────────────────────────────────────────────────

export function todayStr() {
  return toLocalDateStr(new Date().toISOString())
}

export function fmtDate(iso, lang) {
  return formatLongDateTime(iso, lang, '—')
}

export function orderTableLabel(order, lang) {
  const orderType = inferOrderType(order)
  return orderType === 'dine_in' ? (order?.table_name || '—') : orderTypeLabel(orderType, lang)
}

export function StatusBadge({ status, lang }) {
  const cfg = STATUS_CFG[status] || STATUS_CFG.unpaid
  return (
    <span className={`ws-status ${cfg.cls}`}>
      {cfg.label[lang] || cfg.label.en}
    </span>
  )
}

export function PayBadge({ method, lang, amount = null, payerName = '' }) {
  const key = (method || '').toLowerCase()
  const cfg = PAY_CFG[key] || PAY_CFG.unknown
  const { Icon } = cfg
  const hasAmount = amount != null
  return (
    <span className={`inline-flex items-center font-medium ${
      hasAmount
        ? 'min-w-[170px] flex-1 justify-between gap-3 rounded-[10px] border border-[#e4e1de] bg-white px-3 py-2.5 text-xs text-[#22201d]'
        : `ws-badge ${cfg.cls}`
    }`}>
      <span className={`inline-flex items-center whitespace-nowrap ${hasAmount ? 'gap-1.5' : 'gap-1'}`}>
        <Icon size={hasAmount ? 13 : 10} className={hasAmount ? 'text-[#68655f]' : ''} />
        {cfg.label[lang] || cfg.label.en}
        {key === 'salary' && payerName && <span className="font-semibold">· {payerName}</span>}
      </span>
      {hasAmount && <span className="whitespace-nowrap font-semibold tabular-nums">{formatCurrency(amount)}</span>}
    </span>
  )
}

export function PaymentMethodBadges({ order, lang, showAmounts = false }) {
  // Whose salary paid the bill: full name with amounts (drawer), first names in lists.
  const salaryPayers = useOrderSalaryPayers(order ? [order] : [])
  const fullPayer = salaryPayerName(salaryPayers, order)
  const salaryPayer = showAmounts ? fullPayer : fullPayer.split(', ').map(name => name.split(' ')[0]).join(', ')
  const payments = getOrderPaymentBreakdown(order)
    .filter(row => row.method !== 'loyalty_card' && row.amount > 0)
  const visiblePayments = payments.length > 0
    ? payments
    : [{ method: order?.payment_method, amount: null }]
  return (
    <span className={showAmounts ? 'flex w-full flex-wrap items-center gap-2' : 'inline-flex flex-wrap items-center gap-1'}>
      {visiblePayments.filter(row => row.method).map(row => (
        <PayBadge
          key={row.method}
          method={row.method}
          lang={lang}
          amount={showAmounts ? row.amount : null}
          payerName={salaryPayer}
        />
      ))}
    </span>
  )
}

// Load states of the detail tabs and the order drawer: a failed read is said out loud, never shown as "nothing sold".
export const LOAD_TEXT = {
  uz: { dishFailed: 'Taom savdosini yuklab bo‘lmadi', ordersFailed: 'Buyurtmalarni yuklab bo‘lmadi', itemsFailed: 'Buyurtma taomlarini yuklab bo‘lmadi', hint: 'Ulanishni tekshirib, qayta urinib ko‘ring.', retry: 'Qayta urinish', loadingDishes: 'Taom savdosi yuklanmoqda', loadingOrders: 'Buyurtmalar yuklanmoqda', loadingItems: 'Taomlar yuklanmoqda', closeOrder: 'Buyurtma tafsilotlarini yopish', terminal: 'Terminal' },
  ru: { dishFailed: 'Не удалось загрузить продажи блюд', ordersFailed: 'Не удалось загрузить заказы', itemsFailed: 'Не удалось загрузить блюда заказа', hint: 'Проверьте соединение и повторите.', retry: 'Повторить', loadingDishes: 'Продажи блюд загружаются', loadingOrders: 'Заказы загружаются', loadingItems: 'Блюда загружаются', closeOrder: 'Закрыть детали заказа', terminal: 'Терминал' },
  en: { dishFailed: 'Could not load dish sales', ordersFailed: 'Could not load orders', itemsFailed: 'Could not load the order items', hint: 'Check the connection and try again.', retry: 'Retry', loadingDishes: 'Loading dish sales', loadingOrders: 'Loading orders', loadingItems: 'Loading items', closeOrder: 'Close order details', terminal: 'Terminal' },
}

export function ReportGroupTitle({ title, icon: Icon }) {
  return (
    <h2 className="-mb-2 flex items-center gap-2 pt-1 text-[13px] font-semibold text-[#68655f]">
      {Icon && (
        <span className="grid h-6 w-6 place-items-center rounded-full bg-[#fff1e8] text-[#ff5a00]">
          <Icon size={13} />
        </span>
      )}
      {title}
    </h2>
  )
}

export function KpiCard({ icon: Icon, iconCls, label, value, sub }) {
  return (
    <div className="ws-panel h-full">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="ws-caption">{label}</p>
          <p className={`mt-1 whitespace-nowrap text-[clamp(20px,1.7vw,24px)] font-semibold leading-tight tracking-[-.02em] tabular-nums ${iconCls || 'text-[#22201d]'}`}><RollingValue value={value} /></p>
        </div>
        <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-[#efece9] text-[#68655f]">
          <Icon size={16} />
        </div>
      </div>
      {sub && <p className="ws-caption mt-3 leading-relaxed">{sub}</p>}
    </div>
  )
}

export function ProgressBar({ pct, color = '#ff5a00' }) {
  return (
    <div className="mt-2 h-1.5 bg-[#efece9] rounded-full overflow-hidden">
      <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: color }} />
    </div>
  )
}

export function EmptyState({ label, lang }) {
  return (
    <div className="ws-panel ws-empty">
      <BarChart2 aria-hidden="true" />
      <h3>
        {label || (lang === 'uz' ? "Bu davr uchun ma'lumot yo'q" : lang === 'ru' ? 'Нет данных за этот период' : 'No data for this period')}
      </h3>
      <p>
        {lang === 'uz' ? 'Boshqa sana yoki filterni tanlang' : lang === 'ru' ? 'Выберите другую дату или уберите фильтры' : 'Try selecting a different date or removing filters'}
      </p>
    </div>
  )
}

export function PageBtn({ children, onClick, disabled, active }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-current={active ? 'page' : undefined}
      className={`ws-btn ws-btn-sm ws-btn-icon tabular-nums ${active ? 'ws-btn-primary' : 'ws-btn-ghost'}`}
    >
      {children}
    </button>
  )
}

// One button for every Excel download: a spinner while the file is built, a
// brief tick once the browser has it, so a slow export never looks ignored.
export function ExcelButton({ state, onClick, label, title, disabled = false, small = false, compactOnMobile = false, className = '' }) {
  const size = small ? 14 : 16
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || state === 'busy'}
      aria-busy={state === 'busy'}
      aria-label={title}
      title={title}
      className={`ws-btn ws-btn-outline ${small ? 'ws-btn-sm' : ''} ${className}`}
    >
      {state === 'busy'
        ? <span className={`${small ? 'h-3.5 w-3.5' : 'h-4 w-4'} animate-spin rounded-full border-2 border-current border-t-transparent`} />
        : state === 'done'
          ? <Check size={size} className="text-[#1d7a52]" />
          : <FileSpreadsheet size={size} className="text-[#1d7a52]" />}
      <span className={compactOnMobile ? 'hidden sm:inline' : ''}>{label}</span>
    </button>
  )
}

// 'done' falls back to 'idle' after a moment.
export function useExportState() {
  const [state, setState] = useState('idle')
  useEffect(() => {
    if (state !== 'done') return undefined
    const timer = setTimeout(() => setState('idle'), 2500)
    return () => clearTimeout(timer)
  }, [state])
  return [state, setState]
}

export function SummaryRow({ label, value, bold, valueClass, icon: Icon, roll }) {
  return (
    <div className="flex justify-between items-center gap-3">
      <span className={`flex min-w-0 items-center gap-2 text-sm ${bold ? 'font-semibold text-[#22201d]' : 'text-[#68655f]'}`}>
        {Icon && <Icon size={15} className="flex-shrink-0 text-[#a8a49e]" />}
        {label}
      </span>
      <span className={`text-sm tabular-nums ${bold ? `font-semibold ${valueClass || 'text-[#22201d]'}` : `font-medium text-[#22201d] ${valueClass || ''}`}`}>
        {roll ? <RollingValue value={value} /> : value}
      </span>
    </div>
  )
}

export function formatQuantity(value) {
  const qty = Number(value) || 0
  // One decimal at most, printed like every other figure (decimal comma, no trailing zero).
  return formatGroupedNumber(qty, 1)
}

export function dishDisplayName(dish, lang) {
  if (!dish) return '—'
  return dish[`name_${lang}`] || dish.name_en || dish.name_uz || dish.name_ru || dish.name || '—'
}

export function dishCategoryLabel(dish, categories, lang) {
  const category = categories.find(cat => cat.id === dish?.category_id)
  return category ? getCategoryName(category, lang) : '—'
}

export function hourLabel(hour) {
  if (hour === null || hour === undefined || hour === '') return '—'
  return `${String(hour).padStart(2, '0')}:00`
}

export function CompactEmpty({ label }) {
  return (
    <div className="ws-empty !py-8">
      <BarChart2 aria-hidden="true" />
      <p>{label}</p>
    </div>
  )
}

export function DishMetric({ icon: Icon, iconCls, label, value, sub }) {
  return (
    <div className="ws-panel h-full">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="ws-caption">{label}</p>
          <p className={`mt-1 whitespace-nowrap text-xl font-semibold leading-tight tracking-[-.02em] tabular-nums ${iconCls || 'text-[#22201d]'}`}><RollingValue value={value} /></p>
        </div>
        <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-[#efece9] text-[#68655f]">
          <Icon size={16} />
        </div>
      </div>
      {sub && <p className="ws-caption mt-2">{sub}</p>}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// TAB 1 — BEST SELLING
// ─────────────────────────────────────────────────────────────────────────────
