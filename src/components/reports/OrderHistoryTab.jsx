// Reports: paid order history and the order detail drawer.
import { useState, useEffect } from 'react'
import { supabase } from '../../lib/supabase'
import { ORDER_ITEM_COLUMNS } from '../../lib/orderItemColumns'
import { formatCurrency } from '../../lib/formatCurrency'
import { gramsLabel, kcalLabel, millilitresLabel, servesLabel } from '../../lib/nutrition'
import {
  getOrderDate,
  getOrderItems,
  getOrderPaymentBreakdown,
  getOrderPaymentSummary,
  isCancelledOrderItem,
  isPaidOrder,
} from '../../lib/analytics'
import { getOrderItemUnitPrice } from '../../lib/priceModes'
import PaidPaymentSplitEditor from '../PaidPaymentSplitEditor'
import { OperationalError, OperationalLoading } from '../OperationalState'
import { Shimmer } from '../PageShimmer'
import {
  X,
  Printer,
  Eye,
  ChevronLeft,
  ChevronRight,
  Search,
  UtensilsCrossed,
  Trash2,
  Pencil,
} from 'lucide-react'
import { formatMenuQuantity, isMenuItemSoldByWeight } from '../../lib/menuSaleUnits'
import { getConfiguredServiceRatePct } from '../../lib/serviceRates'
import { loadReportsOrderPage } from '../../lib/reportsRpc'
import {
  PAGE_SIZE,
  LOAD_TEXT,
  PriceModeBadge,
  fmtDate,
  orderTableLabel,
  StatusBadge,
  PayBadge,
  PaymentMethodBadges,
  EmptyState,
  PageBtn,
  SummaryRow,
} from './reportPrimitives'

export function applyIndividualPaymentMethodChanges(order, changes) {
  const methodByPaymentId = new Map(changes.map(row => [row.paymentId, row.method]))
  const payments = (order.payments || []).map(payment => methodByPaymentId.has(payment.id)
    ? { ...payment, method: methodByPaymentId.get(payment.id) }
    : payment)
  const methods = [...new Set(payments
    .filter(payment => payment.method !== 'loyalty_card' && Number(payment.amount) > 0)
    .map(payment => payment.method))]
  return {
    ...order,
    payment_method: methods.length > 1 ? 'mixed' : (methods[0] || order.payment_method),
    payments,
  }
}

export function OrderDrawer({ order, menuItemMap, onClose, navigate, lang, canOpenReceipt = false, serviceRateSettings, canDeleteOrder, onDeleteOrder, deletingOrderId, confirmDeleteOrderId, onCancelDeleteOrder, canChangePaymentMethod, paymentMethodOrderId, paymentMethodDraft, onStartPaymentMethodChange, onPaymentMethodDraftChange, onSavePaymentMethod, onCancelPaymentMethod, savingPaymentOrderId, onPaymentSplitSaved, onPaymentSplitSaving }) {
  const [fetchedItems, setFetchedItems] = useState(null)
  const [splitPayment, setSplitPayment] = useState(null)
  const [itemsState, setItemsState] = useState('loading') // 'loading' | 'ready' | 'error'
  const [itemsRetry, setItemsRetry] = useState(0)

  useEffect(() => {
    if (!order) return undefined
    let cancelled = false
    setFetchedItems(null)
    setSplitPayment(null)
    setItemsState('loading')
    const ids = order._mergedIds?.length ? order._mergedIds : [order.id]
    const fail = error => {
      if (cancelled) return
      console.error('[reports] order items load failed:', error)
      setItemsState('error')
    }
    supabase
      .from('order_items')
      .select(ORDER_ITEM_COLUMNS)
      .in('order_id', ids)
      .then(({ data, error }) => {
        if (cancelled) return
        if (error) { fail(error); return }
        if (data?.length) setFetchedItems(data)
        setItemsState('ready')
      }, fail)
    return () => { cancelled = true }
  }, [order?.id, itemsRetry])

  if (!order) return null

  const loadText = LOAD_TEXT[lang] || LOAD_TEXT.en
  const embeddedItems = getOrderItems(order)
  // The list row may arrive without its items: until they load, the item list and the figures built on it are unknown.
  const itemsKnown = itemsState === 'ready' || embeddedItems.length > 0
  const items    = (fetchedItems || getOrderItems(order)).filter(item => !isCancelledOrderItem(item))
  const payment = getOrderPaymentSummary(
    order,
    items,
    getConfiguredServiceRatePct(serviceRateSettings, order.price_mode)
  )
  const subtotal = payment.subtotal
  const loyaltyUsed = payment.loyaltyUsedAmount || payment.discountAmount
  const servicePct = payment.serviceRatePct
  const serviceAmt = payment.serviceFee
  const total = payment.total
  const received   = order.amount_received || 0
  const change     = order.change_amount   || (received > 0 ? Math.max(0, received - total) : 0)
  const orderNum   = order.id ? `#${String(order.id).slice(-4).toUpperCase()}` : '—'
  const sessionCnt = order._orderCount || 1
  const paymentRows = (order.payments || []).filter(row => Number(row.amount) > 0)

  return (
    <div className="flex flex-col h-full">
      {/* Drawer header */}
      <div className="flex items-center justify-between px-5 py-4 border-b border-[#e4e1de] flex-shrink-0 bg-white">
        <div className="flex items-center gap-2.5 flex-wrap">
          <span className="ws-heading flex items-center gap-1.5">
            {lang === 'uz' ? 'Buyurtma' : lang === 'ru' ? 'Заказ' : 'Order'} {orderNum}
            {sessionCnt > 1 && (
              <span className="ws-badge ws-tone-accent">
                {sessionCnt} {lang === 'uz' ? 'tur' : lang === 'ru' ? 'раунд' : 'rounds'}
              </span>
            )}
          </span>
          <StatusBadge status={order.payment_status || (isPaidOrder(order) ? 'paid' : 'unpaid')} lang={lang} />
          <PriceModeBadge mode={order.price_mode} lang={lang} />
        </div>
        <button type="button" onClick={onClose} aria-label={loadText.closeOrder} title={loadText.closeOrder} className="ws-btn ws-btn-ghost ws-btn-sm ws-btn-icon">
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      {/* Scrollable body */}
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">

        {/* Order meta */}
        <div className="grid grid-cols-2 gap-3">
          {[
            { label: lang === 'uz' ? 'Stol'      : lang === 'ru' ? 'Стол'      : 'Table',    value: orderTableLabel(order, lang) },
            { label: lang === 'uz' ? 'Mijoz turi' : lang === 'ru' ? 'Тип клиента' : 'Customer type', value: <PriceModeBadge mode={order.price_mode} lang={lang} /> },
            { label: lang === 'uz' ? 'Ochgan'    : lang === 'ru' ? 'Открыл'    : 'Opened by', value: order.opened_by_name || order.waiter_name || '—' },
            { label: lang === 'uz' ? "To'lov"    : lang === 'ru' ? 'Оплата'    : 'Payment',  value: <PaymentMethodBadges order={order} lang={lang} showAmounts />, fullWidth: true },
            { label: lang === 'uz' ? 'Yopgan'    : lang === 'ru' ? 'Закрыл'    : 'Completed by', value: order.completed_by_name || '—' },
            { label: lang === 'uz' ? 'Holat'     : lang === 'ru' ? 'Статус'    : 'Status',   value: <StatusBadge status={order.payment_status || (isPaidOrder(order) ? 'paid' : 'unpaid')} lang={lang} /> },
            { label: lang === 'uz' ? 'Yaratildi' : lang === 'ru' ? 'Создан'    : 'Created',  value: fmtDate(order.created_at, lang) },
            { label: lang === 'uz' ? "To'landi"  : lang === 'ru' ? 'Оплачен'   : 'Paid at',  value: fmtDate(order.paid_at, lang) },
          ].map(({ label, value, fullWidth = false }) => (
            <div key={label} className={`min-w-0 rounded-xl bg-[#f6f5f3] ${fullWidth ? 'col-span-2 p-4' : 'p-3'}`}>
              <p className={`ws-caption font-medium ${fullWidth ? 'mb-2' : 'mb-1'}`}>{label}</p>
              <div className={`text-sm font-medium text-[#22201d] ${fullWidth ? 'w-full' : ''}`}>{value}</div>
            </div>
          ))}
        </div>

        {/* Items */}
        <div>
          <p className="ws-caption font-medium mb-3">
            {lang === 'uz' ? 'Buyurtma qilingan' : lang === 'ru' ? 'Заказанные блюда' : 'Ordered items'}{itemsKnown ? ` (${items.length})` : ''}
          </p>
          {!itemsKnown && itemsState === 'loading' && (
            <div role="status" className="space-y-3">
              <span className="sr-only">{loadText.loadingItems}</span>
              {[0, 1, 2].map(index => (
                <div key={index} className="flex items-center gap-3" aria-hidden="true">
                  <Shimmer className="h-12 w-12 flex-shrink-0 rounded-[10px]" />
                  <div className="flex-1 space-y-2"><Shimmer className="h-3 w-3/5" /><Shimmer className="h-2.5 w-2/5" /></div>
                  <Shimmer className="h-4 w-20" />
                </div>
              ))}
            </div>
          )}
          {!itemsKnown && itemsState === 'error' && (
            <div role="alert" className="ws-notice ws-tone-negative flex flex-wrap items-center justify-between gap-3">
              <span>{loadText.itemsFailed}. {loadText.hint}</span>
              <button type="button" onClick={() => setItemsRetry(value => value + 1)} className="ws-btn ws-btn-outline ws-btn-sm">{loadText.retry}</button>
            </div>
          )}
          <div className="space-y-3">
            {items.map((item, i) => {
              const mi = menuItemMap[item.menu_item_id]
              const grams = gramsLabel(mi || item, lang)
              const millilitres = millilitresLabel(mi || item, lang)
              const kcal = kcalLabel(mi || item, lang)
              const serves = servesLabel(mi || item, lang)
              return (
                <div key={i} className="flex items-start gap-3">
                  <div className="w-12 h-12 rounded-[10px] overflow-hidden bg-[#efece9] border border-[#e4e1de] flex-shrink-0">
                    {(item.image_url || mi?.image_url) ? (
                      <img src={item.image_url || mi.image_url} alt={item.name} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <UtensilsCrossed size={14} className="text-[#a8a49e]" />
                      </div>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-sm text-[#22201d] truncate">{item.name || mi?.name_en || 'Item'}</p>
                    {(grams || millilitres || kcal || serves) && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {grams && (
                          <span className="ws-badge">
                            {grams}
                          </span>
                        )}
                        {millilitres && (
                          <span className="ws-badge">
                            {millilitres}
                          </span>
                        )}
                        {kcal && (
                          <span className="ws-badge">
                            {kcal}
                          </span>
                        )}
                        {serves && (
                          <span className="ws-badge">
                            {serves}
                          </span>
                        )}
                      </div>
                    )}
                    {item.notes && <p className="ws-caption">{item.notes}</p>}
                    <p className="ws-caption mt-0.5 tabular-nums">
                      {isMenuItemSoldByWeight(item)
                        ? `${formatMenuQuantity(item.quantity, item)} · ${formatCurrency(getOrderItemUnitPrice(item))} / kg`
                        : `${lang === 'uz' ? 'Dona' : lang === 'ru' ? 'Кол' : 'Qty'} ${formatMenuQuantity(item.quantity, item)} × ${formatCurrency(getOrderItemUnitPrice(item))}`}
                    </p>
                  </div>
                  <p className="font-semibold whitespace-nowrap tabular-nums text-sm text-[#22201d] flex-shrink-0">
                    {formatCurrency(getOrderItemUnitPrice(item) * (Number(item.quantity) || 1))}
                  </p>
                </div>
              )
            })}
          </div>
        </div>

        {/* Payment summary */}
        <div>
          <p className="ws-caption font-medium mb-3">{lang === 'uz' ? "To'lov xulosasi" : lang === 'ru' ? 'Итог оплаты' : 'Payment summary'}</p>
          <div className="bg-[#f6f5f3] rounded-xl p-4 space-y-2.5">
            <SummaryRow label={lang === 'uz' ? 'Jami' : lang === 'ru' ? 'Подитог' : 'Subtotal'}                                      value={itemsKnown ? formatCurrency(subtotal) : '—'}   />
            {loyaltyUsed > 0 && (
              <SummaryRow label={lang === 'uz' ? 'Sodiqlik ishlatildi' : lang === 'ru' ? 'Использовано с карты' : 'Loyalty used'} value={`− ${formatCurrency(loyaltyUsed)}`} valueClass="text-[#1d7a52]" />
            )}
            <SummaryRow label={`${lang === 'uz' ? 'Xizmat' : lang === 'ru' ? 'Сервис' : 'Service'} (${servicePct}%)`}               value={itemsKnown ? formatCurrency(serviceAmt) : '—'} />
            <div className="border-t border-dashed border-[#dcd9d6] pt-2.5">
              <SummaryRow label={lang === 'uz' ? "To'lash kerak" : lang === 'ru' ? 'К оплате' : 'Total to pay'}                      value={itemsKnown ? formatCurrency(total) : '—'} bold />
            </div>
            {received > 0 && <SummaryRow label={lang === 'uz' ? 'Qabul qilindi' : lang === 'ru' ? 'Получено' : 'Amount received'}    value={formatCurrency(received)} />}
            {received > 0 && <SummaryRow label={lang === 'uz' ? 'Qaytim' : lang === 'ru' ? 'Сдача' : 'Change'}                       value={formatCurrency(change)} valueClass="text-[#1d7a52]" />}
          </div>
        </div>
      </div>

      {/* Footer actions */}
      <div className="max-h-[65dvh] overflow-y-auto flex-shrink-0 px-5 py-4 border-t border-[#e4e1de] bg-white grid grid-cols-2 gap-2">
        {/* /receipt needs the cashier or tables feature; an account without it would only be bounced home. */}
        {canOpenReceipt && (
          <>
            <button
              onClick={() => navigate(`/receipt/${order.id}`)}
              type="button"
              className="ws-btn ws-btn-outline"
            >
              <Eye size={14} />
              {lang === 'uz' ? 'Chek' : lang === 'ru' ? 'Чек' : 'View receipt'}
            </button>
            {/* The receipt page prints itself once the bill has loaded (?print=1); a timer here printed a blank page. */}
            <button
              onClick={() => navigate(`/receipt/${order.id}?print=1`)}
              type="button"
              className="ws-btn ws-btn-outline"
            >
              <Printer size={14} />
              {lang === 'uz' ? 'Bosish' : lang === 'ru' ? 'Печать' : 'Print'}
            </button>
          </>
        )}
        {canChangePaymentMethod && !getOrderPaymentBreakdown(order).some(row => row.method === 'salary') && (
          <div className="col-span-2 grid gap-2">
            {paymentMethodOrderId === order.id && splitPayment ? (
              <PaidPaymentSplitEditor
                key={splitPayment.id}
                orderId={order.id} payment={splitPayment} lang={lang}
                onSaved={result => { setSplitPayment(null); onPaymentSplitSaved(result) }}
                onCancel={() => setSplitPayment(null)}
                onSavingChange={onPaymentSplitSaving}
              />
            ) : paymentMethodOrderId === order.id ? (
              <div className="grid gap-2 rounded-xl border border-[#e4e1de] bg-[#f6f5f3] p-3">
                <p className="ws-caption leading-relaxed">
                  {lang === 'uz'
                    ? 'Har bir to‘lov turini alohida o‘zgartirish mumkin. Summalar va sodiqlik ma’lumotlari o‘zgarmaydi.'
                    : lang === 'ru'
                      ? 'Каждый способ оплаты можно изменить отдельно. Суммы и данные лояльности не изменятся.'
                      : 'Each payment method can be changed separately. Amounts and loyalty data stay unchanged.'}
                </p>
                {(paymentRows.length > 0 ? paymentRows : [{ id: 'legacy', method: order.payment_method, amount: total }]).map((row, index) => (
                  <div key={row.id || `${row.method}-${index}`} className="grid grid-cols-[1fr_150px] items-center gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-[#22201d]">
                        {row.method === 'loyalty_card'
                          ? (lang === 'uz' ? 'Sodiqlik' : lang === 'ru' ? 'Лояльность' : 'Loyalty')
                          : `${lang === 'uz' ? "To‘lov" : lang === 'ru' ? 'Платёж' : 'Payment'} ${index + 1}`}
                      </p>
                      <p className="ws-caption tabular-nums">{formatCurrency(row.amount)}</p>
                      {row.method !== 'loyalty_card' && Number(row.amount) >= 2
                        && ((row.id && row.id !== 'legacy') || !(order._mergedIds?.length > 1)) && (
                        <button
                          onClick={() => setSplitPayment(row)}
                          disabled={savingPaymentOrderId === order.id}
                          type="button"
                          className="mt-1 inline-flex min-h-10 items-center text-left text-xs font-medium text-[#bf4300] hover:underline disabled:opacity-60"
                        >
                          + {lang === 'uz' ? 'Ikkinchi to‘lovni qo‘shish' : lang === 'ru' ? 'Добавить второй платёж' : 'Add second payment'}
                        </button>
                      )}
                    </div>
                    {row.method === 'loyalty_card' ? (
                      <div className="flex justify-end"><PayBadge method="loyalty_card" lang={lang} /></div>
                    ) : (
                      <select
                        value={paymentMethodDraft[row.id || 'legacy'] || row.method || 'cash'}
                        onChange={event => onPaymentMethodDraftChange(row.id || 'legacy', event.target.value)}
                        disabled={savingPaymentOrderId === order.id}
                        className="ws-input !h-10"
                      >
                        <option value="cash">{lang === 'uz' ? 'Naqd' : lang === 'ru' ? 'Наличные' : 'Cash'}</option>
                        {row.method === 'card' && (
                          <option value="card" disabled>
                            {lang === 'uz' ? 'Karta (tarixiy)' : lang === 'ru' ? 'Карта (исторический)' : 'Card (historical)'}
                          </option>
                        )}
                        <option value="terminal">{loadText.terminal}</option>
                        {row.method === 'other' && <option value="other" disabled>{lang === 'uz' ? 'Boshqa' : lang === 'ru' ? 'Другое' : 'Other'}</option>}
                      </select>
                    )}
                  </div>
                ))}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => onSavePaymentMethod(order)}
                    disabled={savingPaymentOrderId === order.id}
                    type="button"
                    className="ws-btn ws-btn-primary"
                  >
                    {savingPaymentOrderId === order.id
                      ? (lang === 'uz' ? 'Saqlanmoqda…' : lang === 'ru' ? 'Сохранение…' : 'Saving…')
                      : (lang === 'uz' ? 'Saqlash' : lang === 'ru' ? 'Сохранить' : 'Save')}
                  </button>
                  <button
                    onClick={onCancelPaymentMethod}
                    disabled={savingPaymentOrderId === order.id}
                    type="button"
                    className="ws-btn ws-btn-outline"
                  >
                    {lang === 'uz' ? 'Bekor qilish' : lang === 'ru' ? 'Отмена' : 'Cancel'}
                  </button>
                </div>
              </div>
            ) : (
              <button
                onClick={() => onStartPaymentMethodChange(order)}
                disabled={deletingOrderId === order.id}
                type="button"
                className="ws-btn ws-btn-outline"
              >
                <Pencil size={14} />
                {lang === 'uz' ? 'To‘lov turini o‘zgartirish' : lang === 'ru' ? 'Изменить способ оплаты' : 'Change payment method'}
              </button>
            )}
          </div>
        )}
        {canDeleteOrder && (
          <div className="col-span-2 grid gap-2">
            <button
              onClick={() => onDeleteOrder(order)}
              disabled={deletingOrderId === order.id || savingPaymentOrderId === order.id}
              type="button"
              className={`ws-btn ${
                confirmDeleteOrderId === order.id
                  ? 'ws-btn-danger-solid'
                  : 'ws-btn-outline ws-btn-danger !text-[#c4262c]'
              }`}
            >
              <Trash2 size={14} />
              {deletingOrderId === order.id
                ? (lang === 'uz' ? 'O‘chirilmoqda...' : lang === 'ru' ? 'Удаление...' : 'Deleting...')
                : confirmDeleteOrderId === order.id
                  ? (lang === 'uz' ? 'O‘chirishni tasdiqlash' : lang === 'ru' ? 'Подтвердить удаление' : 'Confirm delete')
                  : (lang === 'uz' ? 'Buyurtmani o‘chirish' : lang === 'ru' ? 'Удалить заказ' : 'Delete order')}
            </button>
            {confirmDeleteOrderId === order.id && (
              <button
                onClick={onCancelDeleteOrder}
                type="button"
                className="ws-btn ws-btn-ghost"
              >
                {lang === 'uz' ? 'Bekor qilish' : lang === 'ru' ? 'Отмена' : 'Cancel'}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export function OrderHistoryTab({ reportArgs, reloadKey, menuItemMap, lang, navigate, selectedOrder, onSelect, serviceRateSettings }) {
  const [page,      setPage]      = useState(1)
  const [search,    setSearch]    = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [filterPay, setFilterPay] = useState('all')
  // error is a flag; the message is translated at render.
  const [result,    setResult]    = useState({ total: 0, rows: [], loading: true, error: false })
  const [ordersRetry, setOrdersRetry] = useState(0)
  const loadText = LOAD_TEXT[lang] || LOAD_TEXT.en

  // Search text is debounced; every filter, sort and page is a server query.
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300)
    return () => clearTimeout(timer)
  }, [search])

  useEffect(() => { setPage(1) }, [reportArgs, debouncedSearch, filterPay])

  useEffect(() => {
    let cancelled = false
    setResult(current => ({ ...current, loading: true, error: false }))
    loadReportsOrderPage({
      ...reportArgs,
      paymentMethod: filterPay,
      status: 'all',
      search: debouncedSearch,
      sort: 'date_desc',
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
    })
      .then(data => {
        if (!cancelled) setResult({ total: Number(data?.total) || 0, rows: data?.rows || [], loading: false, error: false })
      })
      .catch(error => {
        if (cancelled) return
        console.error('[reports] order list load failed:', error)
        setResult({ total: 0, rows: [], loading: false, error: true })
      })
    return () => { cancelled = true }
  }, [reportArgs, reloadKey, debouncedSearch, filterPay, page, ordersRetry])

  const totalCount = result.total
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE))
  const pageOrders = result.rows.map(row => row.session)
  function resetPage() { setPage(1) }

  return (
    <div>
      {/* In-tab filters */}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="relative flex-1 min-w-[180px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#68655f]" />
          <input
            type="text" value={search}
            onChange={e => { setSearch(e.target.value); resetPage() }}
            placeholder={lang === 'uz' ? 'Buyurtma, stol, xodim…' : lang === 'ru' ? 'Заказ, стол, сотрудник…' : 'Search by order, table, staff…'}
            aria-label={lang === 'uz' ? 'Buyurtmalarni qidirish' : lang === 'ru' ? 'Поиск заказов' : 'Search orders'}
            className="ws-input !pl-9"
          />
        </div>
        <select value={filterPay} onChange={e => { setFilterPay(e.target.value); resetPage() }}
          className="ws-input !w-auto">
          <option value="all">{lang === 'uz' ? "Barcha to'lovlar" : lang === 'ru' ? 'Все методы' : 'All payments'}</option>
          <option value="cash">{lang === 'uz' ? 'Naqd' : lang === 'ru' ? 'Наличные' : 'Cash'}</option>
          <option value="card">{lang === 'uz' ? 'Karta' : lang === 'ru' ? 'Карта' : 'Card'}</option>
          <option value="terminal">{loadText.terminal}</option>
        </select>
      </div>

      {result.error ? (
        <div className="ws-panel">
          <OperationalError lang={lang} title={loadText.ordersFailed} description={loadText.hint} actionLabel={loadText.retry} onAction={() => setOrdersRetry(value => value + 1)} />
        </div>
      ) : result.loading && pageOrders.length === 0 ? (
        <OperationalLoading layout="table" title={loadText.loadingOrders} className="!p-0" />
      ) : pageOrders.length === 0 ? (
        <EmptyState label={lang === 'uz' ? 'Buyurtmalar topilmadi' : lang === 'ru' ? 'Заказы не найдены' : 'No orders found'} lang={lang} />
      ) : (
        <div className="ws-panel ws-panel-flush w-full !overflow-x-auto">
        <div className="lg:min-w-[1340px]">
          {/* Desktop header */}
          <div className="ws-table-head hidden lg:grid grid-cols-[80px_90px_90px_120px_120px_minmax(145px,1fr)_90px_140px_60px_60px_110px_100px] gap-2 px-4 py-3">
            <span>{lang === 'uz' ? 'Buyurtma' : lang === 'ru' ? 'Заказ' : 'Order'}</span>
            <span>{lang === 'uz' ? 'Stol' : lang === 'ru' ? 'Стол' : 'Table'}</span>
            <span>{lang === 'uz' ? 'Mijoz' : lang === 'ru' ? 'Клиент' : 'Customer'}</span>
            <span>{lang === 'uz' ? 'Ochgan' : lang === 'ru' ? 'Открыл' : 'Opened by'}</span>
            <span>{lang === 'uz' ? 'Yopgan' : lang === 'ru' ? 'Закрыл' : 'Completed by'}</span>
            <span>{lang === 'uz' ? 'Sana va vaqt' : lang === 'ru' ? 'Дата и время' : 'Date and time'}</span>
            <span>{lang === 'uz' ? 'Holat' : lang === 'ru' ? 'Статус' : 'Status'}</span>
            <span>{lang === 'uz' ? "To'lov" : lang === 'ru' ? 'Оплата' : 'Payment'}</span>
            <span className="text-center">{lang === 'uz' ? 'Sodiqlik' : lang === 'ru' ? 'Лояльность' : 'Loyalty'}</span>
            <span className="text-center">{lang === 'uz' ? 'Xizmat' : lang === 'ru' ? 'Серв.' : 'Service'}</span>
            <span className="text-right">{lang === 'uz' ? 'Jami' : lang === 'ru' ? 'Итого' : 'Total'}</span>
            <span className="text-right">{lang === 'uz' ? 'Amal' : lang === 'ru' ? 'Действие' : 'Action'}</span>
          </div>

          <div>
            {pageOrders.map(order => {
              const orderNum    = order.id ? `#${String(order.id).slice(-4).toUpperCase()}` : '—'
              const sessionCnt  = order._orderCount || 1
              const loyaltyUsed = Number(order.loyalty_used_amount ?? order.loyalty_redeem_amount ?? order.loyalty_discount_amount ?? 0) || 0
              const servicePct  = getOrderPaymentSummary(
                order,
                getOrderItems(order),
                getConfiguredServiceRatePct(serviceRateSettings, order.price_mode)
              ).serviceRatePct
              const status      = order.payment_status || (isPaidOrder(order) ? 'paid' : 'unpaid')
              const isSelected  = selectedOrder?.id === order.id
              return (
                <div
                  key={order.id || orderNum}
                  onClick={() => onSelect(isSelected ? null : order)}
                  className={`ws-row px-4 py-3 cursor-pointer ${isSelected ? '!bg-[#fff1e8]' : ''}`}
                >
                  {/* Desktop row */}
                  <div className="hidden lg:grid grid-cols-[80px_90px_90px_120px_120px_minmax(145px,1fr)_90px_140px_60px_60px_110px_100px] gap-2 items-center">
                    <span className="font-semibold tabular-nums text-[#22201d] text-sm flex items-center gap-1">
                      {orderNum}
                      {sessionCnt > 1 && (
                        <span className="ws-count !min-w-0 !px-1.5">+{sessionCnt - 1}</span>
                      )}
                    </span>
                    <span className="text-sm font-medium text-[#22201d] truncate">{orderTableLabel(order, lang)}</span>
                    <span><PriceModeBadge mode={order.price_mode} lang={lang} /></span>
                    <span className="text-sm text-[#68655f] truncate">{(order.opened_by_name || order.waiter_name || '—').split(' ')[0]}</span>
                    <span className="text-sm text-[#68655f] truncate">{(order.completed_by_name || '—').split(' ')[0]}</span>
                    <span className="ws-caption">{fmtDate(getOrderDate(order), lang)}</span>
                    <span><StatusBadge status={status} lang={lang} /></span>
                    <span><PaymentMethodBadges order={order} lang={lang} /></span>
                    <span className="text-center text-sm tabular-nums text-[#68655f]">{loyaltyUsed > 0 ? formatCurrency(loyaltyUsed) : '—'}</span>
                    <span className="text-center text-sm tabular-nums text-[#68655f]">{servicePct}%</span>
                    <span className="text-right font-semibold tabular-nums text-sm text-[#22201d]">{formatCurrency(Number(order.total) || 0)}</span>
                    <div className="flex justify-end">
                      <button
                        onClick={e => { e.stopPropagation(); onSelect(isSelected ? null : order) }}
                        type="button"
                        className={`ws-btn ws-btn-sm ${isSelected ? 'ws-btn-primary' : 'ws-btn-outline'}`}
                      >
                        {isSelected ? (lang === 'uz' ? 'Yopish' : lang === 'ru' ? 'Закрыть' : 'Close') : (lang === 'uz' ? 'Batafsil' : lang === 'ru' ? 'Детали' : 'Details')}
                      </button>
                    </div>
                  </div>

                  {/* Mobile card */}
                  <div className="lg:hidden flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <span className="font-semibold tabular-nums text-[#22201d] text-sm">{orderNum}</span>
                        <StatusBadge status={status} lang={lang} />
                        <PriceModeBadge mode={order.price_mode} lang={lang} />
                      </div>
                      <p className="text-sm font-medium text-[#22201d]">{orderTableLabel(order, lang)} · {(order.opened_by_name || order.waiter_name || '').split(' ')[0]}</p>
                      {order.completed_by_name && (
                        <p className="ws-caption mt-0.5">
                          {lang === 'uz' ? 'Yopgan' : lang === 'ru' ? 'Закрыл' : 'Completed by'}: {order.completed_by_name.split(' ')[0]}
                        </p>
                      )}
                      <p className="ws-caption mt-0.5">{fmtDate(getOrderDate(order), lang)}</p>
                      <div className="mt-1.5"><PaymentMethodBadges order={order} lang={lang} /></div>
                    </div>
                    <div className="flex flex-col items-end gap-1.5">
                      <span className="whitespace-nowrap font-semibold tabular-nums text-[#22201d] text-base">{formatCurrency(Number(order.total) || 0)}</span>
                      <button type="button" className="ws-btn ws-btn-outline ws-btn-sm">{lang === 'uz' ? 'Batafsil' : lang === 'ru' ? 'Детали' : 'Details'}</button>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>

          {/* Pagination */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 bg-[#f6f5f3] border-t border-[#e4e1de]">
            <p className="ws-caption tabular-nums">
              {totalCount === 0
                ? (lang === 'uz' ? "Buyurtma yo'q" : lang === 'ru' ? 'Нет заказов' : 'No orders')
                : `${lang === 'uz' ? "Ko'rsatilmoqda" : lang === 'ru' ? 'Показано' : 'Showing'} ${Math.min((page - 1) * PAGE_SIZE + 1, totalCount)}–${Math.min(page * PAGE_SIZE, totalCount)} ${lang === 'uz' ? 'dan' : lang === 'ru' ? 'из' : 'of'} ${totalCount} ${lang === 'uz' ? 'ta buyurtma' : lang === 'ru' ? 'заказов' : 'orders'}`
              }
            </p>
            <div className="flex items-center gap-1">
              <PageBtn disabled={page <= 1}           onClick={() => setPage(p => p - 1)}><ChevronLeft  size={14} /></PageBtn>
              {Array.from({ length: Math.min(totalPages, 5) }, (_, i) => {
                const n = totalPages <= 5 ? i + 1 : page <= 3 ? i + 1 : page >= totalPages - 2 ? totalPages - 4 + i : page - 2 + i
                return <PageBtn key={n} active={n === page} onClick={() => setPage(n)}>{n}</PageBtn>
              })}
              <PageBtn disabled={page >= totalPages} onClick={() => setPage(p => p + 1)}><ChevronRight size={14} /></PageBtn>
            </div>
          </div>
        </div>
        </div>
      )}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// MAIN PAGE
// ─────────────────────────────────────────────────────────────────────────────
