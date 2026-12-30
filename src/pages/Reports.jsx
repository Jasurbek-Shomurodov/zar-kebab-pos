import { Fragment, useState, useMemo, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../store/AppContext'
import { useOrderDeletionDate } from '../store/useOrderDeletionDate'
import { useAuth } from '../contexts/AuthContext'
import { supabase } from '../lib/supabase'
import { getCategoryName } from '../lib/i18n'
import { formatCurrency, formatGroupedNumber } from '../lib/formatCurrency'
import {
  getOrderDate,
  getOrderPaymentBreakdown,
  groupOrdersBySession,
  isPaidOrder,
  matchesRange,
} from '../lib/analytics'
import { getPriceModeLabel } from '../lib/priceModes'
import AppShell from '../components/AppShell'
import CarryLines from '../components/CarryLines'
import { getCarriedLeft, loadCarryMonths, periodTakesCarry, useCarryMonths } from '../lib/monthCarry'
import DateRangePicker from '../components/DateRangePicker'
import { applyPaymentSplit } from '../lib/paidPaymentSplit'
import { OperationalError, OperationalLoading } from '../components/OperationalState'
import { Shimmer } from '../components/PageShimmer'
import { useAppDataStatus } from '../store/appHooks'
import {
  TrendingUp,
  ShoppingBag,
  DollarSign,
  ChevronRight,
  CreditCard,
  Monitor,
  Banknote,
  UtensilsCrossed,
  BarChart2,
  Clock,
  Tag,
  Users,
  ListOrdered,
  Truck,
  Wallet,
  Scale,
  Receipt,
  Gift,
  RotateCcw,
  XCircle,
} from 'lucide-react'
import {
  buildDailyReceiptRows,
  downloadPeriodReportWorkbook,
  periodReportFilename,
} from '../lib/periodReportExport'
import { ORDER_TYPE_LABELS } from '../lib/orderTypes'
import {
  buildSalaryBonusExpenseRows,
  buildFinalizedEmployeeMealExpenseRows,
  isEmployeeMealRow,
  buildSalaryPaymentExpenseRows,
  expenseCategoryLabel,
  expenseDescriptionLabel,
  expensePaymentMethodLabel,
  normalizeExpenseAmount,
  normalizeExpenseEntryType,
  summarizeExpenseCashflowFromIncome,
  summarizeExpenses,
  summarizeEarnedIncome,
  earnedIncomeBreakdown,
} from '../lib/expenses'
import { formatLongDate } from '../lib/dateFormat'
import { canChangeCompletedOrderPaymentMethod, canDeleteOrderToday, canViewPage } from '../lib/permissions'
import { collectPagedRows, loadOrdersForRange, mergeOrderHistory } from '../lib/orderHistory'
import {
  buildCloseoutFromOverview,
  loadReportsFilterOptions,
  loadReportsItemSales,
  loadReportsOverview,
} from '../lib/reportsRpc'
import { loadReportsAccountingBundle } from '../lib/accountingSummary'
import { getAccountingQuickRange } from '../lib/accounting'
import { RollingHold, RollingValue } from '../components/RollingNumber'
import { buildReportHighlights } from '../lib/dashboardInsights'
import {
  PAY_CFG,
  todayStr,
  ReportGroupTitle,
  KpiCard,
  ExcelButton,
  useExportState,
  SummaryRow,
} from '../components/reports/reportPrimitives'
import { ExpenseBreakdownDialog } from '../components/reports/ExpenseBreakdownDialog'
import { BestSellingTab, DishSalesTab } from '../components/reports/DishSalesTab'
import {
  ByCategoryTab,
  ByHourTab,
  PaymentMethodsTab,
  OrderTypesTab,
  WaiterPerformanceTab,
} from '../components/reports/ReportBreakdownTabs'
import { applyIndividualPaymentMethodChanges, OrderDrawer, OrderHistoryTab } from '../components/reports/OrderHistoryTab'

function composeSalaryProfiles(rows = [], rates = [], payments = [], bonuses = [], absences = [], profiles = []) {
  const profileMap = Object.fromEntries(profiles.map(profile => [profile.id, profile]))
  return rows.map(row => ({
    ...row,
    profile: profileMap[row.profile_id] || null,
    rates: rates.filter(rate => rate.salary_profile_id === row.id),
    payments: payments.filter(payment => payment.salary_profile_id === row.id),
    bonuses: bonuses.filter(bonus => bonus.salary_profile_id === row.id),
    absences: absences.filter(absence => absence.salary_profile_id === row.id),
  }))
}

function loadPagedResult(loadPage) {
  return collectPagedRows(loadPage)
    .then(data => ({ data, error: null }))
    .catch(error => ({ data: [], error }))
}

// ─────────────────────────────────────────────────────────────────────────────
// CONSTANTS
// ─────────────────────────────────────────────────────────────────────────────

// Every tab owns everything below the tab bar: Overview holds the period totals,
// the other tabs show only their own report. Groups only add a visual divider.
const TABS = [
  { key: 'overview',           group: 'summary',    label: { uz: 'Umumiy',            ru: 'Обзор',          en: 'Overview'           }, hint: { uz: 'Daromad, tushumlar, xarajatlar va natija', ru: 'Доход, поступления, расходы и итог', en: 'Income, money received, expenses and the result' }, Icon: BarChart2 },
  { key: 'best_selling',       group: 'sales',      label: { uz: 'Ko\'p sotiladigan', ru: 'Бестселлеры',    en: 'Best selling'       }, hint: { uz: 'Eng ko‘p sotilgan taomlar', ru: 'Самые продаваемые блюда', en: 'Which dishes sold the most' }, Icon: TrendingUp  },
  { key: 'dish_sales',         group: 'sales',      label: { uz: 'Taom tahlili',      ru: 'Анализ блюд',    en: 'Dish analysis'      }, hint: { uz: 'Bitta taom: qachon va qancha sotilgan', ru: 'Одно блюдо: когда и сколько продано', en: 'One dish in detail: when and how much it sold' }, Icon: UtensilsCrossed },
  { key: 'by_category',        group: 'sales',      label: { uz: 'Kategoriya',         ru: 'По категории',   en: 'Sales by Category'  }, hint: { uz: 'Har bir kategoriya daromadi', ru: 'Доход по каждой категории', en: 'Income from each menu category' }, Icon: Tag         },
  { key: 'by_hour',            group: 'sales',      label: { uz: 'Soat bo\'yicha',     ru: 'По часам',       en: 'Sales by Hour'      }, hint: { uz: 'Kunning qaysi soatlari band', ru: 'Самые загруженные часы', en: 'The busiest hours of the day' }, Icon: Clock       },
  { key: 'payment_methods',    group: 'operations', label: { uz: 'To\'lov usullari',   ru: 'Методы оплаты',  en: 'Payment methods'    }, hint: { uz: 'Mijozlar qanday to‘lagan', ru: 'Как платили гости', en: 'How guests paid' }, Icon: CreditCard  },
  { key: 'order_types',        group: 'operations', label: { uz: 'Buyurtma turi',      ru: 'Типы заказов',   en: 'Order types'        }, hint: { uz: 'Zal, olib ketish va yetkazib berish', ru: 'Зал, с собой и доставка', en: 'Dine-in, take-away and delivery' }, Icon: Truck       },
  { key: 'waiter_performance', group: 'operations', label: { uz: 'Ofitsiantlar',       ru: 'Официанты',      en: 'Waiter performance' }, hint: { uz: 'Har bir ofitsiant savdosi', ru: 'Продажи каждого официанта', en: 'Sales by each waiter' }, Icon: Users       },
  { key: 'order_history',      group: 'operations', label: { uz: 'Buyurtmalar',        ru: 'История',        en: 'Order history'      }, hint: { uz: 'Har bir buyurtma va chek', ru: 'Каждый заказ и чек', en: 'Every order and receipt' }, Icon: ListOrdered },
]

const HIGHLIGHT_LABELS = {
  uz: { title: 'Bir qarashda', sub: 'Davrning yetakchilari. Bosib, to‘liq hisobotni oching.', mostSold: 'Eng ko‘p sotilgan taom', topEarner: 'Eng ko‘p daromad bergan taom', topCategory: 'Yetakchi kategoriya', busiestHour: 'Eng band soat', topType: 'Asosiy buyurtma turi', topMethod: 'Asosiy to‘lov usuli', topWaiter: 'Yetakchi ofitsiant', pcs: 'dona', orders: 'buyurtma', ofIncome: 'daromadning {pct}' },
  ru: { title: 'С одного взгляда', sub: 'Лидеры периода. Нажмите, чтобы открыть полный отчёт.', mostSold: 'Самое продаваемое блюдо', topEarner: 'Самое доходное блюдо', topCategory: 'Ведущая категория', busiestHour: 'Самый загруженный час', topType: 'Главный тип заказа', topMethod: 'Главный способ оплаты', topWaiter: 'Лучший официант', pcs: 'шт.', orders: 'заказов', ofIncome: '{pct} дохода' },
  en: { title: 'At a glance', sub: 'The period’s leaders. Tap one to open its full report.', mostSold: 'Most sold dish', topEarner: 'Top earning dish', topCategory: 'Top category', busiestHour: 'Busiest hour', topType: 'Main order type', topMethod: 'Main payment method', topWaiter: 'Top waiter', pcs: 'pcs', orders: 'orders', ofIncome: '{pct} of income' },
}

// The Overview's leaders at one look; each cell opens the tab that explains it.
function ReportHighlights({ highlights, menuItemMap, categories, lang, onOpenTab }) {
  const t = HIGHLIGHT_LABELS[lang] || HIGHLIGHT_LABELS.en
  const share = pct => (pct == null ? '' : t.ofIncome.replace('{pct}', `${pct}%`))
  const dishName = dish => {
    const item = dish?.menuItemId != null ? menuItemMap[dish.menuItemId] : null
    return (item && (item[`name_${lang}`] || item.name_en || item.name_uz || item.name_ru)) || dish?.name || '—'
  }
  const category = highlights.topCategory?.categoryId ? categories.find(row => row.id === highlights.topCategory.categoryId) : null
  const hour = h => `${String(h).padStart(2, '0')}:00–${String((h + 1) % 24).padStart(2, '0')}:00`
  const cells = [
    { key: 'qty', tab: 'best_selling', label: t.mostSold, value: highlights.topDishByQty && dishName(highlights.topDishByQty), sub: highlights.topDishByQty && `${formatGroupedNumber(highlights.topDishByQty.qty)} ${t.pcs}` },
    { key: 'earner', tab: 'best_selling', label: t.topEarner, value: highlights.topDishByRevenue && dishName(highlights.topDishByRevenue), sub: highlights.topDishByRevenue && `${formatCurrency(highlights.topDishByRevenue.revenue)} · ${share(highlights.topDishByRevenue.sharePct)}` },
    { key: 'category', tab: 'by_category', label: t.topCategory, value: highlights.topCategory && (category ? getCategoryName(category, lang) : '—'), sub: highlights.topCategory && `${formatCurrency(highlights.topCategory.revenue)} · ${share(highlights.topCategory.sharePct)}` },
    { key: 'hour', tab: 'by_hour', label: t.busiestHour, value: highlights.busiestHour && hour(highlights.busiestHour.hour), sub: highlights.busiestHour && `${formatCurrency(highlights.busiestHour.revenue)} · ${highlights.busiestHour.orders} ${t.orders}` },
    { key: 'type', tab: 'order_types', label: t.topType, value: highlights.topOrderType && (ORDER_TYPE_LABELS[highlights.topOrderType.type]?.[lang] || ORDER_TYPE_LABELS[highlights.topOrderType.type]?.en || highlights.topOrderType.type), sub: highlights.topOrderType && share(highlights.topOrderType.sharePct) },
    { key: 'method', tab: 'payment_methods', label: t.topMethod, value: highlights.topPaymentMethod && ((PAY_CFG[highlights.topPaymentMethod.method] || PAY_CFG.unknown).label[lang] || (PAY_CFG[highlights.topPaymentMethod.method] || PAY_CFG.unknown).label.en), sub: highlights.topPaymentMethod && share(highlights.topPaymentMethod.sharePct) },
    { key: 'waiter', tab: 'waiter_performance', label: t.topWaiter, value: highlights.topWaiter?.name, sub: highlights.topWaiter && `${formatCurrency(highlights.topWaiter.revenue)} · ${highlights.topWaiter.orders} ${t.orders}` },
  ].filter(cell => cell.value)
  if (!cells.length) return null
  return (
    <section className="ws-panel" aria-labelledby="reports-highlights-heading">
      <div className="mb-4">
        <h2 id="reports-highlights-heading" className="ws-heading">{t.title}</h2>
        <p className="ws-caption mt-0.5">{t.sub}</p>
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] gap-3">
        {cells.map(cell => (
          <button key={cell.key} type="button" onClick={() => onOpenTab(cell.tab)} className="min-w-0 rounded-[10px] bg-[#f6f5f3] px-4 py-3 text-left transition-colors hover:bg-[#ebe8e5] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff5a00]">
            <span className="ws-caption block truncate">{cell.label}</span>
            <span className="mt-1 block truncate text-base font-semibold leading-tight text-[#22201d]">{cell.value}</span>
            {cell.sub && <span className="ws-caption mt-1 block leading-snug tabular-nums">{cell.sub}</span>}
          </button>
        ))}
      </div>
    </section>
  )
}

function ReportsSkeleton({ canViewExpenses, lang, overview }) {
  return (
    <div role="status" aria-busy="true" className="space-y-5">
      <span className="sr-only">{lang === 'ru' ? 'Загрузка отчётов' : lang === 'uz' ? 'Hisobotlar yuklanmoqda' : 'Loading reports'}</span>
      {overview && <div aria-hidden="true" className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {Array.from({ length: canViewExpenses ? 6 : 3 }, (_, index) => (
          <div key={index} className="ws-panel">
            <Shimmer className="mb-3 h-3 w-2/3 rounded" />
            <Shimmer className="h-7 w-full rounded" />
          </div>
        ))}
      </div>}
      <div aria-hidden="true" className="space-y-5">
        {overview && Array.from({ length: canViewExpenses ? 3 : 2 }, (_, index) => (
          <div key={index} className="ws-panel">
            <Shimmer className="mb-4 h-4 w-40 rounded" />
            <div className="grid grid-cols-2 gap-4">
              <Shimmer className="h-12 rounded" />
              <Shimmer className="h-12 rounded" />
            </div>
          </div>
        ))}
        <div className="ws-panel space-y-6">
          {Array.from({ length: 5 }, (_, index) => <Shimmer key={index} className="h-10 rounded" />)}
        </div>
      </div>
    </div>
  )
}

export default function Reports() {
  const { state, dispatch } = useApp()
  const { profile } = useAuth()
  const { loaded, loadError, retry: retryPOSLoad } = useAppDataStatus()
  const navigate     = useNavigate()
  const lang         = state.lang
  const deletionDate = useOrderDeletionDate()
  const canDeleteOrder = candidate => !getOrderPaymentBreakdown(candidate).some(row => row.method === 'salary') && canDeleteOrderToday(profile || { role: state.user?.role }, candidate, deletionDate)
  const canChangePaymentMethod = canChangeCompletedOrderPaymentMethod(profile || { role: state.user?.role })
  const canViewExpenses = canViewPage(profile || { role: state.user?.role }, 'expenses')
  // Same rule as the /receipt route (cashier or tables): without it the receipt buttons are not offered.
  const canOpenReceipt = canViewPage(profile || { role: state.user?.role }, 'cashier') || canViewPage(profile || { role: state.user?.role }, 'tables')

  const [activeTab,     setActiveTab]     = useState('overview')
  const [exportState,   setExportState]   = useExportState()
  const [dateFrom, setDateFrom] = useState(todayStr())
  const [dateTo,   setDateTo]   = useState(todayStr())
  const [activeRangeKey, setActiveRangeKey] = useState('today')
  const [tableFilter,   setTableFilter]   = useState('all')
  const [waiterFilter,  setWaiterFilter]  = useState('all')
  const [selectedOrder, setSelectedOrder] = useState(null)
  const [deletingOrderId, setDeletingOrderId] = useState('')
  const [confirmDeleteOrderId, setConfirmDeleteOrderId] = useState('')
  const [paymentMethodOrderId, setPaymentMethodOrderId] = useState('')
  const [paymentMethodDraft, setPaymentMethodDraft] = useState({})
  const [savingPaymentOrderId, setSavingPaymentOrderId] = useState('')
  const [expenses, setExpenses] = useState([])
  const [salaryProfiles, setSalaryProfiles] = useState([])
  const [employeeMealSnapshots, setEmployeeMealSnapshots] = useState([])
  // A code ('expenses' | 'salary' | 'meals'), translated at render; any value means the expense figures are unknown.
  const [expensesError, setExpensesError] = useState('')
  const [expensesRetry, setExpensesRetry] = useState(0)
  const [expenseBreakdownOpen, setExpenseBreakdownOpen] = useState(false)
  const [settledExpenseRange, setSettledExpenseRange] = useState('')
  const reportRange = `${dateFrom}:${dateTo}`
  const [reportsVersion, setReportsVersion] = useState(0)
  const reportArgs = useMemo(
    () => ({ dateFrom, dateTo, tableId: tableFilter, waiterName: waiterFilter }),
    [dateFrom, dateTo, tableFilter, waiterFilter]
  )
  const reportsKey = `${reportRange}|${tableFilter}|${waiterFilter}|${reportsVersion}`
  const [reportsState, setReportsState] = useState({ key: '', overview: null, items: null, options: null, error: '' })
  // Overview, items and filter choices come from SQL readers; the page waits for these only.
  useEffect(() => {
    let cancelled = false
    Promise.all([
      loadReportsOverview(reportArgs),
      loadReportsItemSales(reportArgs),
      loadReportsFilterOptions(reportArgs),
    ])
      .then(([overview, items, options]) => {
        if (!cancelled) setReportsState({ key: reportsKey, overview, items, options, error: '' })
      })
      .catch(error => {
        if (!cancelled) {
          console.error('[reports] overview load failed:', error)
          setReportsState({ key: reportsKey, overview: null, items: null, options: null, error: 'reports' })
        }
      })
    return () => { cancelled = true }
    // reportArgs is derived from the fields inside reportsKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reportsKey])
  // Compare during render so applying dates hides stale results before effects run.
  const reportsLoading = reportsState.key !== reportsKey ||
    (canViewExpenses && settledExpenseRange !== reportRange)
  const reportsError = reportsState.key === reportsKey ? reportsState.error : ''

  // ── Lookups ────────────────────────────────────────────────────────────────

  const menuItemMap = useMemo(() => {
    const m = {}
    state.menuItems.forEach(mi => { m[mi.id] = mi })
    return m
  }, [state.menuItems])

  const uniqueWaiters = reportsState.options?.waiters || []

  const dishExportFilterLabel = useMemo(() => {
    const parts = []
    if (tableFilter !== 'all') parts.push(state.tables.find(table => table.id === tableFilter)?.name || tableFilter)
    if (waiterFilter !== 'all') parts.push(waiterFilter)
    return parts.join(', ')
  }, [tableFilter, waiterFilter, state.tables])

  // ── Excel only: full-range rows, loaded when an export is requested ─────
  //
  // Every figure on screen comes from the SQL readers. The Excel files still need
  // per-order rows (daily receipts, every dish), so they load the range on demand.
  async function loadExportOrders() {
    const rows = await loadOrdersForRange(dateFrom, dateTo)
    const reportOrders = mergeOrderHistory(rows, state.orders, dateFrom, dateTo)
    const paidSessions = groupOrdersBySession([...reportOrders])
      .filter(o => (
        matchesRange(o, dateFrom, dateTo) &&
        (tableFilter === 'all' || o.table_id === tableFilter) &&
        (waiterFilter === 'all' || o.waiter_name === waiterFilter) &&
        isPaidOrder(o)
      ))
      .sort((a, b) => new Date(getOrderDate(b) || 0) - new Date(getOrderDate(a) || 0))
    return { reportOrders, paidSessions }
  }

  // ── KPI ───────────────────────────────────────────────────────────────────

  const overview = useMemo(() => reportsState.overview || {}, [reportsState.overview])
  const reportHighlights = useMemo(() => buildReportHighlights(overview, reportsState.items || {}), [overview, reportsState.items])
  const kpiRevenue   = Number(overview.kpi?.revenue) || 0
  const kpiLoyaltyIncome = Number(overview.kpi?.loyalty) || 0
  const kpiOrders    = Number(overview.kpi?.orders) || 0
  const kpiAvg       = kpiOrders > 0 ? Math.round(kpiRevenue / kpiOrders) : 0
  const priceModeBreakdown = useMemo(() => ['regular', 'tourist'].map(mode => {
    const row = (overview.price_modes || []).find(r => r.mode === mode)
    return { mode, orders: Number(row?.orders) || 0, revenue: Number(row?.revenue) || 0 }
  }), [overview])
  const closeout = useMemo(
    () => buildCloseoutFromOverview(overview, dateFrom, dateTo),
    [overview, dateFrom, dateTo]
  )
  const salaryExpenses = useMemo(() => (
    buildSalaryPaymentExpenseRows(salaryProfiles, dateFrom, dateTo)
  ), [salaryProfiles, dateFrom, dateTo])
  const salaryBonusExpenses = useMemo(() => (
    buildSalaryBonusExpenseRows(salaryProfiles, dateFrom, dateTo)
  ), [salaryProfiles, dateFrom, dateTo])
  const employeeMealExpenses = useMemo(() => (
    buildFinalizedEmployeeMealExpenseRows(employeeMealSnapshots)
  ), [employeeMealSnapshots])
  const allExpenses = useMemo(
    () => [...salaryExpenses, ...salaryBonusExpenses, ...employeeMealExpenses, ...expenses],
    [salaryExpenses, salaryBonusExpenses, employeeMealExpenses, expenses],
  )
  const expenseBreakdownRows = useMemo(() => (
    allExpenses
      .filter(expense => (
        normalizeExpenseEntryType(expense?.entry_type) === 'expense' &&
        normalizeExpenseAmount(expense?.amount) > 0 &&
        !isEmployeeMealRow(expense)
      ))
      .sort((a, b) => (
        String(b.expense_date || '').localeCompare(String(a.expense_date || '')) ||
        String(b.created_at || '').localeCompare(String(a.created_at || '')) ||
        String(b.id || '').localeCompare(String(a.id || ''))
      ))
  ), [allExpenses])
  const expenseSummary = useMemo(() => summarizeExpenses(allExpenses), [allExpenses])
  // Uzum, Yandex and catering income has no POS order: it is its own line, never
  // part of sales or the average order. Investor support stays out of the result.
  const earnedIncome = useMemo(() => summarizeEarnedIncome(expenses), [expenses])
  const incomeByMethod = useMemo(() => {
    const methods = Object.fromEntries((overview.payment_methods || []).map(row => [row.method, Number(row.revenue) || 0]))
    for (const [method, amount] of Object.entries(earnedIncome.byMethod)) methods[method] = (methods[method] || 0) + amount
    return methods
  }, [overview, earnedIncome])
  const expenseCashflow = useMemo(
    () => summarizeExpenseCashflowFromIncome(incomeByMethod, allExpenses, { includeIncomeEntries: false }),
    [incomeByMethod, allExpenses]
  )
  const cashflowLeft = kpiRevenue - expenseSummary.total + earnedIncome.total
  const netIncome = cashflowLeft
  // What earlier months left (without investor support, like the result above).
  // The monthly figures need Financial analysis access and cover the whole cafe,
  // so a table or waiter filter hides them.
  const carry = useCarryMonths(todayStr(), {
    enabled: canViewExpenses && canViewPage(profile || { role: state.user?.role }, 'financial_analysis') && tableFilter === 'all' && waiterFilter === 'all',
    reloadKey: `${reportsVersion}|${expensesRetry}`,
  })
  const showOtherIncome = !expensesError && earnedIncome.total > 0
  const employeeMealTotal = expenseSummary.employeeMeals

  useEffect(() => {
    let cancelled = false
    setSettledExpenseRange('')
    setExpensesError('')
    async function loadExpenses() {
      if (!canViewExpenses) {
        setExpenses([])
        setEmployeeMealSnapshots([])
        setExpensesError('')
        return
      }
      // Reports only turns salary payments and bonuses inside the range into
      // cash rows; one round trip (migration 235), else the same rows separately.
      const ok = data => ({ data, error: null })
      const bundle = await loadReportsAccountingBundle({ dateFrom, dateTo })
      const [expenseResult, salaryProfileResult, salaryPaymentResult, salaryBonusResult, teamResult, employeeMealResult] = bundle
        ? [ok(bundle.expenses), ok(bundle.salary.profiles), ok(bundle.salary.payments), ok(bundle.salary.bonuses), ok(bundle.salary.team), ok(bundle.employeeMealSnapshots)]
        : await Promise.all([
          loadPagedResult((from, to) => supabase
            .from('expenses')
            .select('id, entry_type, expense_date, category, payment_method, amount, vendor, description, created_at')
            .gte('expense_date', dateFrom)
            .lte('expense_date', dateTo)
            .order('expense_date')
            .order('id')
            .range(from, to)),
          loadPagedResult((from, to) => supabase.from('employee_salary_profiles').select('*').order('id').range(from, to)),
          loadPagedResult((from, to) => supabase.from('employee_salary_payments').select('*').gte('paid_date', dateFrom).lte('paid_date', dateTo).order('id').range(from, to)),
          loadPagedResult((from, to) => supabase.from('employee_salary_bonuses').select('*').gte('bonus_date', dateFrom).lte('bonus_date', dateTo).order('id').range(from, to)),
          loadPagedResult((from, to) => supabase.from('profiles').select('id, full_name, email, role, status').order('id').range(from, to)),
          loadPagedResult((from, to) => supabase.from('employee_daily_meal_expenses').select('business_date, average_daily_amount, present_employee_count, total_amount, source_type, finalized_at, created_at').gte('business_date', dateFrom).lte('business_date', dateTo).order('business_date').range(from, to)),
        ])
      if (cancelled) return
      const { data, error } = expenseResult
      const message = `${error?.code || ''} ${error?.message || ''} ${error?.details || ''}`.toLowerCase()
      if (error && message.includes('expenses') && (message.includes('does not exist') || message.includes('schema cache') || message.includes('42p01'))) {
        setExpenses([])
        setExpensesError('')
      } else if (error) {
        console.error('[reports] expenses load failed:', error)
        setExpenses([])
        setExpensesError('expenses')
      } else {
        setExpenses(data || [])
        setExpensesError('')
      }
      if (salaryProfileResult.error || salaryPaymentResult.error || salaryBonusResult.error) {
        setSalaryProfiles([])
        const salaryError = salaryProfileResult.error || salaryPaymentResult.error || salaryBonusResult.error
        console.error('[reports] salary accounting load failed:', salaryError)
        setExpensesError(current => current || 'salary')
      } else {
        setSalaryProfiles(composeSalaryProfiles(
          salaryProfileResult.data || [],
          [],
          salaryPaymentResult.data || [],
          salaryBonusResult.data || [],
          [],
          teamResult.data || [],
        ))
      }
      if (employeeMealResult.error) {
        setEmployeeMealSnapshots([])
        console.error('[reports] employee meals load failed:', employeeMealResult.error)
        setExpensesError(current => current || 'meals')
      } else {
        setEmployeeMealSnapshots(employeeMealResult.data || [])
      }
    }
    loadExpenses()
      .catch(error => {
        if (cancelled) return
        console.error('[reports] expenses load failed:', error)
        setExpensesError('expenses')
      })
      .finally(() => {
        if (!cancelled) setSettledExpenseRange(`${dateFrom}:${dateTo}`)
      })
    return () => { cancelled = true }
  }, [dateFrom, dateTo, canViewExpenses, expensesRetry])

  function selectQuickRange(key) {
    const range = getAccountingQuickRange(key, todayStr())
    setActiveRangeKey(key)
    setDateFrom(range.dateFrom)
    setDateTo(range.dateTo)
  }

  function setCustomRange(from, to) {
    if (!from || !to) return
    setActiveRangeKey('custom')
    setDateFrom(from <= to ? from : to)
    setDateTo(from <= to ? to : from)
  }

  async function exportCloseout() {
    if (reportsLoading || reportsError || exportState === 'busy') return
    setExportState('busy')
    try {
      const { reportOrders } = await loadExportOrders()
      // The file never leaves the carry out silently: a load that is running or
      // failed is asked for again, and a second failure is written in the file.
      const wantsCarry = carry.status !== 'off' && periodTakesCarry(dateFrom)
      const carryMonths = !wantsCarry || carry.status === 'ready' ? carry.months : await loadCarryMonths(todayStr()).catch(() => null)
      const expenseRows = expenseBreakdownRows.map(expense => ({
        date: formatLongDate(expense.expense_date, lang, expense.expense_date),
        isoDate: expense.expense_date,
        type: expense.is_salary_payment
          ? l.salaryPayment
          : expense.is_salary_bonus
            ? l.salaryBonus
            : expenseCategoryLabel(expense.category, lang),
        details: [expense.vendor, expenseDescriptionLabel(expense.description, lang)].filter(Boolean).join(' · '),
        method: expensePaymentMethodLabel(expense.payment_method, lang),
        amount: normalizeExpenseAmount(expense.amount),
      }))
      await downloadPeriodReportWorkbook({
        filename: periodReportFilename(closeout.dateFrom, closeout.dateTo),
        lang,
        periodLabel: closeout.dateFrom === closeout.dateTo
          ? formatLongDate(closeout.dateTo, lang, closeout.dateTo)
          : `${formatLongDate(closeout.dateFrom, lang, closeout.dateFrom)} — ${formatLongDate(closeout.dateTo, lang, closeout.dateTo)}`,
        filterLabel: dishExportFilterLabel,
        revenue: kpiRevenue,
        orders: kpiOrders,
        averageOrder: kpiAvg,
        priceModes: priceModeBreakdown,
        closeout,
        daily: buildDailyReceiptRows(reportOrders, closeout.dateFrom, closeout.dateTo, { tableId: tableFilter, waiterName: waiterFilter }),
        // Expense data stays out of the file for people who cannot see it on the page.
        expenses: canViewExpenses && !expensesError ? {
          total: expenseSummary.total,
          employeeMeals: employeeMealTotal,
          net: netIncome,
          carriedIn: wantsCarry ? getCarriedLeft(carryMonths, dateFrom) : null,
          carryFailed: wantsCarry && !carryMonths,
          otherIncome: earnedIncome.total,
          otherIncomeNote: earnedIncomeBreakdown(earnedIncome, lang, formatCurrency),
          leftByMethod: {
            cash: expenseCashflow.byMethod.cash.left,
            card: expenseCashflow.byMethod.card.left,
            terminal: expenseCashflow.byMethod.terminal.left,
          },
          rows: expenseRows,
        } : null,
      })
      setExportState('done')
    } catch (error) {
      console.error('Period report export failed', error)
      setExportState('error')
    }
  }

  async function deleteOrder(order) {
    if (!canDeleteOrderToday(profile || { role: state.user?.role }, order) || !order?.id || deletingOrderId) return
    setDeletingOrderId(order.id)
    try {
      const result = await dispatch({ type: 'DELETE_ORDER', payload: { orderId: order.id } })
      if (!result?.error) {
        setReportsVersion(version => version + 1)
        setSelectedOrder(null)
        setConfirmDeleteOrderId('')
      }
    } finally {
      setDeletingOrderId('')
    }
  }

  function startPaymentMethodChange(order) {
    if (!canChangePaymentMethod || !order?.id) return
    const currentMethod = ['cash', 'card', 'terminal'].includes(order.payment_method)
      ? order.payment_method
      : 'cash'
    const editablePayments = (order.payments || []).filter(payment => payment.id && payment.method !== 'loyalty_card')
    setConfirmDeleteOrderId('')
    setPaymentMethodDraft(editablePayments.length > 0
      ? Object.fromEntries(editablePayments.map(payment => [payment.id, payment.method || 'cash']))
      : { legacy: currentMethod })
    setPaymentMethodOrderId(order.id)
  }

  function changePaymentMethodDraft(paymentId, method) {
    setPaymentMethodDraft(current => ({ ...current, [paymentId]: method }))
  }

  async function saveCompletedOrderPaymentMethod(order) {
    if (!canChangePaymentMethod || !order?.id || savingPaymentOrderId || paymentMethodOrderId !== order.id) return
    const orderIds = [...new Set((order._mergedIds?.length ? order._mergedIds : [order.id]).filter(Boolean))]
    const editablePayments = (order.payments || [])
      .filter(payment => payment.id && payment.method !== 'loyalty_card')
    const changes = editablePayments
      .map(payment => ({ paymentId: payment.id, method: paymentMethodDraft[payment.id] || payment.method, previousMethod: payment.method }))
      .filter(change => change.method !== change.previousMethod)
      .map(({ paymentId, method }) => ({ paymentId, method }))
    if (editablePayments.length > 0 && changes.length === 0) {
      setPaymentMethodOrderId('')
      return
    }
    setSavingPaymentOrderId(order.id)
    try {
      const result = editablePayments.length > 0
        ? await dispatch({
            type: 'CHANGE_PAID_ORDER_PAYMENT_METHODS',
            payload: { changes },
          })
        : await dispatch({
            type: 'CHANGE_PAID_ORDER_PAYMENT_METHOD',
            payload: { orderIds, paymentMethod: paymentMethodDraft.legacy },
          })
      if (result?.error) return
      setReportsVersion(version => version + 1)
      setSelectedOrder(current => current?.id === order.id
        ? (changes.length > 0
            ? applyIndividualPaymentMethodChanges(current, changes)
            : {
                ...current,
                payment_method: paymentMethodDraft.legacy,
                payments: (current.payments || []).map(payment => payment.method === 'loyalty_card'
                  ? payment
                  : { ...payment, method: paymentMethodDraft.legacy }
                ),
              })
        : current
      )
      setPaymentMethodOrderId('')
    } finally {
      setSavingPaymentOrderId('')
    }
  }

  const showDrawer = !!selectedOrder

  const L = {
    uz: { title: 'Hisobotlar', sub: 'Savdo ko\'rsatkichlari va tahlil', totalRev: 'Daromad', loyaltyIncome: 'Loyallik daromadi', otherIncome: 'Boshqa daromad', numOrders: 'Buyurtmalar', avgOrder: 'O\'rtacha buyurtma', expenses: 'Xarajatlar', employeeMeals: 'Xodimlar ovqati', employeeMealsSub: 'Ma’lumot uchun, bozor xarajatlari ichida', netIncome: 'Barcha xarajatlardan keyin', allTables: 'Barcha stollar', allWaiters: 'Barcha ofitsiantlar', export: 'Eksport', today: 'Bugun', yesterday: 'Kecha', week: '7 kun', month: 'Oy', previousMonth: 'O‘tgan oy', previousWeek: 'O‘tgan hafta', previousCurrentWeek: 'O‘tgan va joriy hafta', currentWeek: 'Joriy hafta', currentNextWeek: 'Joriy va keyingi hafta', nextWeek: 'Keyingi hafta', nextMonth: 'Keyingi oy', presets: 'Tayyor davrlar', applyRange: 'Davrni qo‘llash', cancel: 'Bekor qilish', selectDateRange: 'Sana oralig‘ini tanlash', weekdays: ['Du', 'Se', 'Cho', 'Pa', 'Ju', 'Sha', 'Ya'], from: 'Dan', to: 'Gacha', closeout: 'Davr tushumlari', leftAfterExpenses: 'Xarajatlardan keyin qolgan', totalLeft: 'Xarajatlardan keyin', cash: 'Naqd', card: 'Karta', terminal: 'Terminal', cashbackIssued: 'Cashback berildi', cancelled: 'Bekor qilingan', variance: 'Farq', tapForDetails: 'Xarajatlarni ko‘rish', expenseDetails: 'Xarajatlar tafsiloti', periodExpenses: 'Davr xarajatlari', entries: 'ta yozuv', noExpenses: 'Bu davrda xarajatlar yo‘q', salaryPayment: 'Maosh to‘lovi', salaryBonus: 'Maosh bonusi', close: 'Yopish' , exportExcel: 'Excel', exportReportTitle: 'Umumiy hisobot, kunlar va xarajatlarni Excelga yuklab olish', exportFailed: 'Excel yaratilmadi. Qayta urining.', retry: 'Qayta urinish', salesGroup: 'Savdo', receivedGroup: 'Kelgan pul', resultGroup: 'Xarajatlar va natija', reportsLoadFailed: 'Hisobotlarni yuklab bo‘lmadi. Ulanishni tekshirib, qayta urinib ko‘ring.', expensesLoadFailed: { expenses: 'Xarajatlarni yuklab bo‘lmadi.', salary: 'Maosh to‘lovlarini yuklab bo‘lmadi.', meals: 'Xodimlar ovqati hisobini yuklab bo‘lmadi.' }, expensesUnknown: 'Xarajat summalari «—» bilan ko‘rsatilgan.', notLoaded: 'Yuklanmadi', loadingReports: 'Hisobotlar yuklanmoqda', reload: 'Qayta yuklash' },
    ru: { title: 'Отчёты',     sub: 'Обзор продаж и аналитика',         totalRev: 'Доход', loyaltyIncome: 'Доход по лояльности', otherIncome: 'Прочий доход', numOrders: 'Заказов',     avgOrder: 'Средний чек',      expenses: 'Расходы', employeeMeals: 'Питание сотрудников', employeeMealsSub: 'Справочно, уже в расходах базара', netIncome: 'После всех расходов',   allTables: 'Все столы',         allWaiters: 'Все официанты',       export: 'Экспорт', today: 'Сегодня', yesterday: 'Вчера', week: '7 дней', month: 'Месяц', previousMonth: 'Прошлый месяц', previousWeek: 'Прошлая неделя', previousCurrentWeek: 'Прошлая и текущая неделя', currentWeek: 'Текущая неделя', currentNextWeek: 'Текущая и следующая неделя', nextWeek: 'Следующая неделя', nextMonth: 'Следующий месяц', presets: 'Готовые периоды', applyRange: 'Применить период', cancel: 'Отмена', selectDateRange: 'Выбрать период', weekdays: ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'], from: 'С', to: 'По', closeout: 'Поступления за период', leftAfterExpenses: 'Остаток после расходов', totalLeft: 'После расходов', cash: 'Наличные', card: 'Карта', terminal: 'Терминал', cashbackIssued: 'Кешбэк выдан', cancelled: 'Отменено', variance: 'Расхождение', tapForDetails: 'Показать расходы', expenseDetails: 'Детализация расходов', periodExpenses: 'Расходы за период', entries: 'записей', noExpenses: 'За этот период расходов нет', salaryPayment: 'Выплата зарплаты', salaryBonus: 'Бонус к зарплате', close: 'Закрыть' , exportExcel: 'Excel', exportReportTitle: 'Скачать обзор, данные по дням и расходы в Excel', exportFailed: 'Не удалось создать Excel. Повторите.', retry: 'Повторить', salesGroup: 'Продажи', receivedGroup: 'Поступившие деньги', resultGroup: 'Расходы и итог', reportsLoadFailed: 'Не удалось загрузить отчёты. Проверьте соединение и повторите.', expensesLoadFailed: { expenses: 'Не удалось загрузить расходы.', salary: 'Не удалось загрузить выплаты зарплат.', meals: 'Не удалось загрузить расчёт питания сотрудников.' }, expensesUnknown: 'Суммы расходов показаны как «—».', notLoaded: 'Не загружено', loadingReports: 'Загрузка отчётов', reload: 'Перезагрузить' },
    en: { title: 'Reports',    sub: 'Sales overview and analytics',      totalRev: 'Income', loyaltyIncome: 'Loyalty income', otherIncome: 'Other income', numOrders: 'Orders',      avgOrder: 'Average order',  expenses: 'Expenses', employeeMeals: 'Employee meals', employeeMealsSub: 'For information, already in Bazaar spending', netIncome: 'After all expenses', allTables: 'All tables',        allWaiters: 'All waiters',         export: 'Export',  today: 'Today', yesterday: 'Yesterday', week: '7 days', month: 'Month', previousMonth: 'Previous month', previousWeek: 'Previous week', previousCurrentWeek: 'Previous & current week', currentWeek: 'Current week', currentNextWeek: 'Current & next week', nextWeek: 'Next week', nextMonth: 'Next month', presets: 'Presets', applyRange: 'Apply range', cancel: 'Cancel', selectDateRange: 'Select date range', weekdays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], from: 'From', to: 'To', closeout: 'Period receipts', leftAfterExpenses: 'Left after expenses', totalLeft: 'After expenses', cash: 'Cash', card: 'Card', terminal: 'Terminal', cashbackIssued: 'Cashback issued', cancelled: 'Cancelled', variance: 'Variance', tapForDetails: 'View expenses', expenseDetails: 'Expense breakdown', periodExpenses: 'Expenses for the period', entries: 'entries', noExpenses: 'No expenses were recorded for this period', salaryPayment: 'Salary payment', salaryBonus: 'Salary bonus', close: 'Close' , exportExcel: 'Excel', exportReportTitle: 'Download the overview, daily figures and expenses as Excel', exportFailed: 'Excel export failed. Try again.', retry: 'Retry', salesGroup: 'Sales', receivedGroup: 'Money received', resultGroup: 'Expenses and result', reportsLoadFailed: 'Could not load reports. Check the connection and try again.', expensesLoadFailed: { expenses: 'Could not load expenses.', salary: 'Could not load salary payments.', meals: 'Could not load the employee meal calculation.' }, expensesUnknown: 'Expense figures are shown as “—”.', notLoaded: 'Not loaded', loadingReports: 'Loading reports', reload: 'Reload' },
  }
  const l = L[lang] || L.en

  if (!loaded || loadError) {
    return (
      <AppShell title={l.title}>
        <div className="min-h-full bg-[#f6f5f3]">
          {!loaded ? (
            <OperationalLoading layout="dashboard"
              title={l.loadingReports}
            />
          ) : (
            // POS hydration failed before this page had anything to load, so there is no page loader to re-run: reload the app.
            <OperationalError
              lang={lang}
              title={l.reportsLoadFailed}
              actionLabel={l.reload}
              onAction={retryPOSLoad}
            />
          )}
        </div>
      </AppShell>
    )
  }

  const reportTabs = {
    label: l.title,
    value: activeTab,
    onChange: setActiveTab,
    items: TABS.map(({ key, group, label, hint, Icon }) => ({ key, group, Icon, label: label[lang] || label.en, hint: hint[lang] || hint.en })),
  }

  const activeTabItem = reportTabs.items.find(item => item.key === activeTab) || reportTabs.items[0]
  const periodLabel = dateFrom === dateTo
    ? formatLongDate(dateTo, lang, dateTo)
    : `${formatLongDate(dateFrom, lang, dateFrom)} — ${formatLongDate(dateTo, lang, dateTo)}`
  const filterSummary = dishExportFilterLabel

  function renderFilters(compact) {
    // Top-bar controls match the compact date picker: 38px with a mouse, 44px on touch.
    const control = compact ? '!h-[38px] [@media(pointer:coarse)]:!h-11' : '!h-11'
    return (
      <div className="flex flex-wrap items-stretch gap-2">
        <DateRangePicker
          l={l}
          lang={lang}
          rangeKey={activeRangeKey}
          dateFrom={dateFrom}
          dateTo={dateTo}
          today={todayStr()}
          onPreset={selectQuickRange}
          onApply={setCustomRange}
          compact={compact}
          className={compact ? 'w-auto flex-shrink-0' : 'w-full sm:w-auto sm:min-w-[280px] sm:max-w-[420px] sm:flex-1'}
        />
        <div className="flex flex-wrap items-stretch gap-2">
          <select value={tableFilter} onChange={e => setTableFilter(e.target.value)}
            aria-label={l.allTables}
            className={`ws-input ${control} !w-auto max-w-[200px]`}>
            <option value="all">{l.allTables}</option>
            {state.tables.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <select value={waiterFilter} onChange={e => setWaiterFilter(e.target.value)}
            aria-label={l.allWaiters}
            className={`ws-input ${control} !w-auto max-w-[200px]`}>
            <option value="all">{l.allWaiters}</option>
            {uniqueWaiters.map(w => <option key={w} value={w}>{w}</option>)}
          </select>
        </div>
      </div>
    )
  }

  return (
    <AppShell
      title={l.title}
      titleAccessory={<div className="zk-filters-in-header">{renderFilters(true)}</div>}
      headerActions={(
        <ExcelButton
          state={exportState}
          onClick={exportCloseout}
          disabled={reportsLoading || Boolean(reportsError)}
          label={l.exportExcel}
          title={l.exportReportTitle}
          compactOnMobile
          className="!h-[38px] [@media(pointer:coarse)]:!h-11"
        />
      )}
    >
      {/* AppShell's <main> is the only scroller: a nested one stops scrolling and clips dropdowns on iOS Safari. */}
      <div className="flex min-h-full bg-[#f6f5f3]">

        {/* ── Main content ── */}
        <div className={`flex-1 min-w-0 transition-[margin] ${showDrawer ? 'lg:mr-[380px]' : ''}`}>
          <div className="min-h-full bg-[#f6f5f3]">
          <div className="ws-page !pt-2">

            {/* Report views sit at the top of the page; the filters live in the top bar when it has room. */}
            <nav aria-label={reportTabs.label} className="ws-page-tabs border-b border-[#e4e1de]">
              {reportTabs.items.map((item, index) => (
                <Fragment key={item.key}>
                  {index > 0 && item.group !== reportTabs.items[index - 1].group && (
                    <span aria-hidden="true" className="mx-1 my-2 w-px flex-shrink-0 bg-[#e4e1de]" />
                  )}
                  <button type="button" aria-pressed={reportTabs.value === item.key} onClick={() => reportTabs.onChange(item.key)} className="inline-flex items-center gap-1.5">
                    {item.Icon && <item.Icon size={15} aria-hidden="true" />}
                    {item.label}
                  </button>
                </Fragment>
              ))}
            </nav>

            {/* Says what the open tab shows and which period/filters feed it, so nothing reads as belonging to another tab. */}
            <p className="ws-caption -mt-2">
              <span className="font-medium text-[#22201d]">{activeTabItem.hint}</span>
              <span aria-hidden="true"> · </span>
              {periodLabel}{filterSummary ? ` · ${filterSummary}` : ''}
            </p>

            {/* Filters fall back to the page when the top bar is too narrow (.zk-filters-in-page). */}
            <div className="zk-filters-in-page">{renderFilters(false)}</div>

            {reportsError && (
              <div className="ws-notice ws-tone-negative flex flex-wrap items-center justify-between gap-2" role="alert">
                <span>{l.reportsLoadFailed}</span>
                <button type="button" onClick={() => setReportsVersion(version => version + 1)} className="ws-btn ws-btn-outline ws-btn-sm">{l.retry}</button>
              </div>
            )}
            {exportState === 'error' && (
              <div className="ws-notice ws-tone-negative flex flex-wrap items-center justify-between gap-2" role="alert">
                <span>{l.exportFailed}</span>
                <button type="button" onClick={exportCloseout} className="ws-btn ws-btn-outline ws-btn-sm">{l.retry}</button>
              </div>
            )}
            {canViewExpenses && expensesError && (
              <div className="ws-notice ws-tone-negative flex flex-wrap items-center justify-between gap-2" role="alert">
                <span>{l.expensesLoadFailed[expensesError] || l.expensesLoadFailed.expenses} {l.expensesUnknown}</span>
                <button type="button" onClick={() => setExpensesRetry(value => value + 1)} className="ws-btn ws-btn-outline ws-btn-sm">{l.retry}</button>
              </div>
            )}

            {reportsLoading && (
              <ReportsSkeleton canViewExpenses={canViewExpenses} lang={lang} overview={activeTab === 'overview'} />
            )}
            <RollingHold hold={reportsLoading}>
            <div hidden={reportsLoading || Boolean(reportsError)} className="space-y-5">
            {activeTab === 'overview' && (
              <div className="space-y-5">
                <ReportGroupTitle icon={TrendingUp} title={l.salesGroup} />
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <KpiCard icon={DollarSign}  label={l.totalRev}  value={formatCurrency(kpiRevenue)} sub={`${l.loyaltyIncome}: ${formatCurrency(kpiLoyaltyIncome)}`} />
                  <KpiCard icon={ShoppingBag} label={l.numOrders} value={kpiOrders} />
                  <KpiCard icon={BarChart2}   label={l.avgOrder}  value={formatCurrency(kpiAvg)} />
                </div>
                <ReportHighlights
                  highlights={reportHighlights}
                  menuItemMap={menuItemMap}
                  categories={state.categories}
                  lang={lang}
                  onOpenTab={setActiveTab}
                />
                <section className="ws-panel">
                  <div className="mb-4">
                    <h2 className="ws-heading">
                      {lang === 'uz' ? 'Menyu turi bo‘yicha savdo' : lang === 'ru' ? 'Продажи по типу меню' : 'Sales by menu type'}
                    </h2>
                    <p className="ws-caption mt-0.5">
                      {lang === 'uz' ? 'Oddiy va turist narxlari bo‘yicha daromad' : lang === 'ru' ? 'Доход по обычным и туристическим ценам' : 'Income split between regular and tourist pricing'}
                    </p>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {priceModeBreakdown.map(row => (
                      <div key={row.mode} className="rounded-xl bg-[#f6f5f3] p-4">
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-sm font-medium text-[#22201d]">{getPriceModeLabel(row.mode, lang)}</span>
                          <span className="ws-caption tabular-nums">{row.orders} {lang === 'uz' ? 'buyurtma' : lang === 'ru' ? 'заказов' : 'orders'}</span>
                        </div>
                        <p className="mt-2 text-xl font-semibold tracking-[-.02em] tabular-nums text-[#22201d]"><RollingValue value={formatCurrency(row.revenue)} /></p>
                      </div>
                    ))}
                  </div>
                </section>

                <ReportGroupTitle icon={Wallet} title={l.receivedGroup} />
                <section className="ws-panel">
                  <div className="mb-4 flex items-start justify-between gap-3">
                    <div>
                      <h2 className="ws-heading">{l.closeout}</h2>
                      <p className="ws-caption mt-0.5">
                        {closeout.dateFrom === closeout.dateTo
                          ? formatLongDate(closeout.dateTo, lang, closeout.dateTo)
                          : `${formatLongDate(closeout.dateFrom, lang, closeout.dateFrom)} — ${formatLongDate(closeout.dateTo, lang, closeout.dateTo)}`}
                      </p>
                    </div>
                    <ExcelButton state={exportState} onClick={exportCloseout} label={l.exportExcel} title={l.exportReportTitle} small />
                  </div>
                  <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
                    <SummaryRow roll icon={Banknote} label={l.cash} value={formatCurrency(closeout.totals.cash)} />
                    <SummaryRow roll icon={CreditCard} label={l.card} value={formatCurrency(closeout.totals.card)} />
                    <SummaryRow roll icon={Monitor} label={l.terminal} value={formatCurrency(closeout.totals.terminal)} />
                    {closeout.totals.salary > 0 && <SummaryRow roll icon={Users} label={expensePaymentMethodLabel('salary', lang)} value={formatCurrency(closeout.totals.salary)} />}
                    <SummaryRow roll icon={Gift} label={l.loyaltyIncome} value={formatCurrency(closeout.loyaltyIncome)} />
                    <SummaryRow roll icon={RotateCcw} label={l.cashbackIssued} value={formatCurrency(closeout.cashbackIssued)} />
                    <SummaryRow roll icon={XCircle} label={l.cancelled} value={closeout.cancelledCount} />
                    <SummaryRow roll icon={Scale} label={l.variance} value={closeout.variance == null ? (lang === 'ru' ? 'Не измерено' : lang === 'uz' ? 'O‘lchanmagan' : 'Not measured') : formatCurrency(closeout.variance)} />
                  </div>
                </section>

                {canViewExpenses && (
                  <>
                    <ReportGroupTitle icon={Scale} title={l.resultGroup} />
                    <div className={`grid grid-cols-1 gap-4 ${showOtherIncome ? 'sm:grid-cols-2 xl:grid-cols-4' : 'sm:grid-cols-3'}`}>
                      {showOtherIncome && <KpiCard icon={Wallet} label={l.otherIncome} value={formatCurrency(earnedIncome.total)} sub={earnedIncomeBreakdown(earnedIncome, lang, formatCurrency)} />}
                      <KpiCard icon={CreditCard} label={l.expenses} value={expensesError ? '—' : formatCurrency(expenseSummary.total)} sub={expensesError ? l.notLoaded : ''} />
                      <KpiCard icon={UtensilsCrossed} label={l.employeeMeals} value={expensesError ? '—' : formatCurrency(employeeMealTotal)} sub={l.employeeMealsSub} />
                      <KpiCard icon={DollarSign} iconCls={expensesError ? '' : netIncome >= 0 ? 'text-[#1d7a52]' : 'text-[#c4262c]'} label={l.netIncome} value={expensesError ? '—' : formatCurrency(netIncome)} />
                    </div>
                  </>
                )}
                {canViewExpenses && !expensesError && (
                  <div
                    role="button"
                    tabIndex={0}
                    aria-haspopup="dialog"
                    aria-expanded={expenseBreakdownOpen}
                    onClick={() => setExpenseBreakdownOpen(true)}
                    onKeyDown={event => {
                      if (event.key !== 'Enter' && event.key !== ' ') return
                      event.preventDefault()
                      setExpenseBreakdownOpen(true)
                    }}
                    className="ws-panel block w-full cursor-pointer touch-manipulation text-left transition-shadow hover:shadow-[0_4px_14px_rgb(34_32_29/8%)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ff5a00]/40"
                  >
                    <div className="mb-4 flex items-start justify-between gap-3">
                      <div>
                        <h2 className="ws-heading">{l.leftAfterExpenses}</h2>
                        <p className="ws-caption mt-0.5">
                          {closeout.dateFrom === closeout.dateTo
                            ? formatLongDate(closeout.dateTo, lang, closeout.dateTo)
                            : `${formatLongDate(closeout.dateFrom, lang, closeout.dateFrom)} — ${formatLongDate(closeout.dateTo, lang, closeout.dateTo)}`}
                        </p>
                      </div>
                      <span className="inline-flex flex-shrink-0 items-center gap-1 text-xs font-medium text-[#bf4300]">
                        {l.tapForDetails}<ChevronRight size={15} />
                      </span>
                    </div>
                    <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
                      <SummaryRow roll icon={Banknote} label={l.cash} value={formatCurrency(expenseCashflow.byMethod.cash.left)} />
                      <SummaryRow roll icon={CreditCard} label={l.card} value={formatCurrency(expenseCashflow.byMethod.card.left)} />
                      <SummaryRow roll icon={Monitor} label={l.terminal} value={formatCurrency(expenseCashflow.byMethod.terminal.left)} />
                      <SummaryRow roll icon={UtensilsCrossed} label={l.employeeMeals} value={formatCurrency(employeeMealTotal)} />
                      {showOtherIncome && <SummaryRow roll icon={DollarSign} label={l.otherIncome} value={formatCurrency(earnedIncome.total)} />}
                      <SummaryRow roll icon={Receipt} label={l.expenses} value={formatCurrency(expenseSummary.total)} />
                      <SummaryRow roll icon={Wallet} label={l.totalLeft} value={formatCurrency(cashflowLeft)} />
                      <div className="sm:col-span-2 lg:col-span-4"><CarryLines carry={carry} dateFrom={dateFrom} own={cashflowLeft} lang={lang} /></div>
                      <p className="ws-caption sm:col-span-2 lg:col-span-4">{lang === 'ru' ? 'Движение за выбранный период, без начального остатка. Питание сотрудников показано справочно: продукты для него уже куплены через базар и входят в расходы, поэтому оно не вычитается ещё раз.' : lang === 'uz' ? 'Tanlangan davr harakati, boshlang‘ich qoldiqsiz. Xodimlar ovqati ma’lumot uchun ko‘rsatilgan: uning mahsulotlari bozor orqali olingan va xarajatlarga kirgan, shuning uchun qayta ayirilmaydi.' : 'Movement for this period, excluding opening balances. Employee meals are shown for information: that food was bought through Bazaar and is already in expenses, so it is not subtracted again.'}</p>
                    </div>
                  </div>
                )}

              </div>
            )}

            {/* Detail tabs — SQL readers with the same date/table/waiter scope as Overview */}
            {activeTab === 'best_selling'       && (
              <BestSellingTab products={reportsState.items?.by_product || []} menuItemMap={menuItemMap} categories={state.categories} lang={lang} />
            )}
            {activeTab === 'dish_sales'         && (
              <DishSalesTab reportArgs={reportArgs} loadExportOrders={loadExportOrders} menuItems={state.menuItems} categories={state.categories} lang={lang} dateFrom={dateFrom} dateTo={dateTo} filterLabel={dishExportFilterLabel} />
            )}
            {activeTab === 'by_category'        && (
              <ByCategoryTab  categoryRows={reportsState.items?.by_category || []} categories={state.categories} lang={lang} />
            )}
            {activeTab === 'by_hour'            && (
              <ByHourTab      hourlyRows={overview.hourly || []} lang={lang} />
            )}
            {activeTab === 'payment_methods'    && (
              <PaymentMethodsTab paymentRows={overview.payment_methods || []} lang={lang} />
            )}
            {activeTab === 'order_types'        && (
              <OrderTypesTab typeRows={overview.order_types || []} lang={lang} />
            )}
            {activeTab === 'waiter_performance' && (
              <WaiterPerformanceTab waiterRows={overview.waiters || []} lang={lang} />
            )}
            {activeTab === 'order_history'      && (
              <OrderHistoryTab
                reportArgs={reportArgs}
                reloadKey={reportsVersion}
                menuItemMap={menuItemMap}
                lang={lang}
                navigate={navigate}
                selectedOrder={selectedOrder}
                onSelect={setSelectedOrder}
                serviceRateSettings={state.settings}
              />
            )}

            </div>
            </RollingHold>
          </div>
          </div>
        </div>

        {/* ── Right drawer ── */}
        {showDrawer && (
          <>
            <div className="lg:hidden fixed inset-0 bg-[#22201d]/40 z-30" onClick={() => setSelectedOrder(null)} />
            <div className="fixed top-0 right-0 h-full w-full sm:w-[400px] lg:w-[380px] bg-white border-l border-[#e4e1de] shadow-[0_24px_48px_-12px_rgb(34_32_29/25%)] z-40 flex flex-col overflow-hidden">
              <OrderDrawer
                order={selectedOrder}
                menuItemMap={menuItemMap}
                onClose={() => {
                  setSelectedOrder(null)
                  setPaymentMethodOrderId('')
                  setConfirmDeleteOrderId('')
                }}
                navigate={navigate}
                lang={lang}
                canOpenReceipt={canOpenReceipt}
                serviceRateSettings={state.settings}
                canDeleteOrder={canDeleteOrder(selectedOrder)}
                onDeleteOrder={deleteOrder}
                deletingOrderId={deletingOrderId}
                confirmDeleteOrderId={confirmDeleteOrderId}
                onCancelDeleteOrder={() => setConfirmDeleteOrderId('')}
                canChangePaymentMethod={canChangePaymentMethod}
                paymentMethodOrderId={paymentMethodOrderId}
                onPaymentSplitSaved={result => {
                  setReportsVersion(version => version + 1)
                  setSelectedOrder(current => applyPaymentSplit(current, result))
                  setPaymentMethodOrderId('')
                }}
                onPaymentSplitSaving={saving => setSavingPaymentOrderId(saving ? selectedOrder.id : '')}
                paymentMethodDraft={paymentMethodDraft}
                onStartPaymentMethodChange={startPaymentMethodChange}
                onPaymentMethodDraftChange={changePaymentMethodDraft}
                onSavePaymentMethod={saveCompletedOrderPaymentMethod}
                onCancelPaymentMethod={() => setPaymentMethodOrderId('')}
                savingPaymentOrderId={savingPaymentOrderId}
              />
            </div>
          </>
        )}

        {expenseBreakdownOpen && !expensesError && (
          <ExpenseBreakdownDialog
            rows={expenseBreakdownRows}
            expenseSummary={expenseSummary}
            expenseCashflow={expenseCashflow}
            otherIncome={earnedIncome.total}
            cashflowLeft={cashflowLeft}
            dateFrom={dateFrom}
            dateTo={dateTo}
            lang={lang}
            labels={l}
            onClose={() => setExpenseBreakdownOpen(false)}
          />
        )}
      </div>
    </AppShell>
  )
}
