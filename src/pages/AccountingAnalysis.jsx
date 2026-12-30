import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  BadgeDollarSign,
  CalendarDays,
  Flame,
  HandCoins,
  Hourglass,
  Loader2,
  ReceiptText,
  PiggyBank,
  RefreshCw,
  ShoppingBasket,
  Users,
  WalletCards,
} from 'lucide-react'
import AppShell from '../components/AppShell'
import { Kpi, KpiExplanationDialog, toKpiDetail } from '../components/AccountingKpi'
import CalendarPicker from '../components/CalendarPicker'
import { OperationalLoading } from '../components/OperationalState'
import MonthlyIncomeChart from '../components/MonthlyIncomeChart'
import WeeklyIncomeChart from '../components/WeeklyIncomeChart'
import { supabase } from '../lib/supabase'
import { useApp } from '../store/AppContext'
import { normalizeAccountingPaidOrderSummary } from '../lib/accounting'
import {
  isMissingAccountingMonthlyCashflowRpc,
  isMissingAccountingMonthlyBreakdownRpc,
  loadAccountingAllTimeBalance,
  loadAccountingMonthlyCashflow,
  loadAccountingMonthlyBreakdown,
  dailyCafeIncomeByDate,
  loadAccountingDailyIncome,
  loadAccountingPaidOrderSummary,
  loadFinancialAnalysisBundle,
} from '../lib/accountingSummary'
import {
  DASHBOARD_DAILY_BREAK_EVEN_INCOME,
  loadDashboardMonthlyAverageIncome,
  normalizeDashboardMonthlyIncomeRows,
} from '../lib/monthlyIncome'
import { loadDashboardWeeklyIncome, normalizeDashboardWeeklyIncomeRows } from '../lib/weeklyIncome'
import { breakEvenTargetForPeriod, lastDayOfMonth, loadBreakEvenTargetHistory } from '../lib/breakEvenTarget'
import {
  assignCategoryColors,
  buildAccountingIndicators,
  buildAccountingPeriodEntries,
  buildAccountingProfitAndLoss,
  buildAccountingSankey,
  buildAccountingTrend,
  buildBreakEvenSummary,
  buildCategoryComparison,
  buildDailyIncome,
  buildDailySpending,
  buildGrowthOverview,
  buildInvestorOverview,
  buildLargestPayments,
  buildMonthlyProfitRows,
  buildMonthlyIncomeSources,
  buildMonthlySpending,
  buildPaybackSummary,
  buildPeriodTotals,
  buildSalesIndicators,
  buildTrendBuckets,
  composeSalaryProfiles,
  getAccountingAnalysisSummary,
  getAnalysisMonthPeriod,
  getPreviousAnalysisMonthPeriod,
  getPercentChange,
  getTopExpenseCategories,
  getTrendIntervals,
  groupSalaryCategories,
  SALARY_GROUP_CATEGORY,
} from '../lib/accountingAnalysis'
import {
  BANK_FEE_CATEGORY,
  buildPaymentFeeEntries,
  isMissingPaymentFeesRpc,
  loadPaymentFees,
} from '../lib/paymentFees'
import { isMissingCostAnomaliesRpc, loadCostAnomalies } from '../lib/costAnomalies'
import { CostAnomaliesNotice, PaymentFeeRatesPanel } from '../components/AnalysisChecks'
import { expenseCategoryLabel, todayExpenseDate } from '../lib/expenses'
import { formatCurrency, formatCurrencyWithPercentage } from '../lib/formatCurrency'
import { formatLongDate } from '../lib/dateFormat'
import { collectPagedRows } from '../lib/orderHistory'
import { useCarryMonths } from '../lib/monthCarry'
import CarryLines from '../components/CarryLines'
import { buildOwnerProfitOverview, loadOwnerProfitData } from '../lib/ownerProfit'
import { buildPeriodHighlights } from '../lib/dashboardInsights'
import { L, HELP } from '../components/analysis/analysisText'
import {
  HelpContext,
  HelpDialog,
  Money,
  formatPct,
  SectionHeading,
  ChartCard,
  TotalTile,
  Indicator,
  DonutChart,
  CategoryComparison,
} from '../components/analysis/analysisPrimitives'
import { InvestorSupportPanel, OwnerProfitCard, GrowthSection } from '../components/analysis/AnalysisGrowth'
import {
  SalesRow,
  PeriodHighlights,
  MonthlySpendingCard,
  IncomeSourcesCard,
  DailySpendingChart,
  DailyIncomeChart,
  PaymentMethodFlow,
} from '../components/analysis/AnalysisIncome'
import { MoneyFlowCard, LargestPayments, DayFlowDialog } from '../components/analysis/AnalysisMoneyFlow'
import { PlanVsActualCard } from '../components/analysis/AnalysisPlan'
import { InvestorSupportAllTimeDialog, InvestorSupportDialog } from '../components/analysis/AnalysisPlanDetail'
import { PositionCard } from '../components/analysis/AnalysisPosition'
import { PositionMonthsCard } from '../components/analysis/AnalysisPositionMonths'
import { buildFinancialPosition, buildPositionMonths } from '../lib/financialPosition'
import {
  closeBusinessDebt,
  debtMatchesSaved,
  isMissingBusinessDebtsRpc,
  loadBusinessDebts,
  normalizeBusinessDebts,
  saveBusinessDebt,
} from '../lib/businessDebts'
import { profitAfterStockWriteOffs, stockWriteOffsByMonth } from '../lib/stockWriteOffs'
import { loadStockWriteOffTotals } from '../lib/stockWriteOffsData'
import {
  buildExpensePlan,
  buildInvestorSupport,
  isMissingExpensePlansRpc,
  loadExpensePlanMonth,
  loadExpensePlans,
  planMonthStart,
  saveExpensePlan,
} from '../lib/expensePlan'

const EXPENSE_COLUMNS = 'id, entry_type, expense_date, category, payment_method, amount, vendor, description, created_by_name, created_at'
const MEAL_COLUMNS = 'business_date, average_daily_amount, present_employee_count, total_amount, source_type, finalized_at, created_at'
// Runs at most `limit` loads at once so a month of daily buckets does not flood the API.
function mapWithLimit(items, limit, load) {
  const results = new Array(items.length)
  let next = 0
  const worker = () => {
    if (next >= items.length) return Promise.resolve()
    const index = next
    next += 1
    return load(items[index]).then(result => { results[index] = result }).then(worker)
  }
  return Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker)).then(() => results)
}

function pageRows(loadPage) {
  return collectPagedRows(loadPage)
    .then(data => ({ data, error: null }))
    .catch(error => ({ data: [], error }))
}

function loadPeriodRows(dateFrom, dateTo, fallbackMenuItemMap) {
  return Promise.all([
    pageRows((from, to) => supabase.from('expenses').select(EXPENSE_COLUMNS)
      .gte('expense_date', dateFrom).lte('expense_date', dateTo).order('id').range(from, to)),
    pageRows((from, to) => supabase.from('employee_daily_meal_expenses').select(MEAL_COLUMNS)
      .gte('business_date', dateFrom).lte('business_date', dateTo).order('business_date').range(from, to)),
    loadAccountingPaidOrderSummary(dateFrom, dateTo, { fallbackMenuItemMap })
      .then(data => ({ data, error: null }))
      .catch(error => ({ data: {}, error })),
  ]).then(([expenses, meals, orders]) => ({
    expenses: expenses.data || [],
    employeeMealSnapshots: meals.data || [],
    paidOrderSummary: orders.data || {},
    error: expenses.error || meals.error || orders.error || null,
  }))
}

const OVERALL_TAB = 'overall'

export default function AccountingAnalysis() {
  const { state } = useApp()
  const navigate = useNavigate()
  const lang = state.lang || 'ru'
  const l = L[lang] || L.en
  // "?" buttons open one shared dialog; its text is read at render, so a
  // language switch only changes the words.
  const [helpTopic, setHelpTopic] = useState(null)
  const closeHelp = useCallback(() => setHelpTopic(null), [])
  const helpApi = useMemo(() => ({ open: (topic, title) => setHelpTopic({ topic, title }), label: L[lang]?.helpLabel || L.en.helpLabel }), [lang])
  // Monthly (the picked period) first; Overall is the 12-month growth view.
  const [searchParams, setSearchParams] = useSearchParams()
  const tab = searchParams.get('tab') === OVERALL_TAB ? OVERALL_TAB : 'monthly'
  const overall = tab === OVERALL_TAB
  const tabs = {
    label: l.title,
    value: tab,
    items: [{ key: 'monthly', label: l.tabMonthly }, { key: OVERALL_TAB, label: l.tabOverall }],
    onChange: key => setSearchParams(key === OVERALL_TAB ? { tab: OVERALL_TAB } : {}, { replace: true }),
  }
  // The period is always one calendar month: a finished month in full, the
  // current month up to today.
  const [month, setMonth] = useState(() => todayExpenseDate().slice(0, 7))
  const today = todayExpenseDate()
  const { dateFrom, dateTo } = useMemo(() => (
    getAnalysisMonthPeriod(month, today) || getAnalysisMonthPeriod(today, today)
  ), [month, today])
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [selectedKpi, setSelectedKpi] = useState(null)
  const [investorOpen, setInvestorOpen] = useState(false)
  const [investorAllTimeOpen, setInvestorAllTimeOpen] = useState(false)
  const [selectedDay, setSelectedDay] = useState(null)
  const requestRef = useRef(0)
  const previousPeriod = useMemo(() => getPreviousAnalysisMonthPeriod(dateFrom, dateTo), [dateFrom, dateTo])
  const [growth, setGrowth] = useState({ status: 'loading', months: [], tenDay: [], cashflow: null, cashflowStatus: 'loading' })
  const [flowMode, setFlowMode] = useState('breakdown')
  const [flowView, setFlowView] = useState('sankey')
  const [pnlBreakdown, setPnlBreakdown] = useState('category')
  const [trendStyle, setTrendStyle] = useState('totals')
  const [chosenInterval, setChosenInterval] = useState(null)
  const [trendRetry, setTrendRetry] = useState(0)
  const [trend, setTrend] = useState({ key: '', status: 'idle', cafeIncomeByBucket: {} })
  const [targetHistory, setTargetHistory] = useState([])
  const [dailyIncome, setDailyIncome] = useState({ key: '', status: 'loading', rows: null })
  const [dailyIncomeRetry, setDailyIncomeRetry] = useState(0)
  const trendRequestRef = useRef('')
  // Trends stop at today: future days have no income yet and would read as a collapse.
  const trendTo = useMemo(() => (dateTo > todayExpenseDate() ? todayExpenseDate() : dateTo), [dateTo])
  const trendIntervals = useMemo(() => getTrendIntervals(dateFrom, trendTo), [dateFrom, trendTo])
  const trendInterval = trendIntervals.available.includes(chosenInterval) ? chosenInterval : trendIntervals.preferred
  const trendBuckets = useMemo(() => buildTrendBuckets(dateFrom, trendTo, trendInterval), [dateFrom, trendTo, trendInterval])
  const trendKey = `${dateFrom}|${trendTo}|${trendInterval}|${reloadKey}|${trendRetry}`

  // One round trip (migration 231) for both periods, salary rows, the all-time
  // balance and, when not loaded yet for this refresh, the growth band. Growth
  // does not depend on the selected period, so date changes skip it.
  const growthLoadedForRef = useRef(null)
  useEffect(() => {
    const requestId = requestRef.current + 1
    requestRef.current = requestId
    const includeGrowth = growthLoadedForRef.current !== reloadKey
    const today = todayExpenseDate()
    setLoading(true)
    setLoadFailed(false)
    if (includeGrowth) setGrowth(current => ({ ...current, status: 'loading', cashflowStatus: 'loading' }))

    function applyPageData({ current, previous, salary, allTimeBalance }) {
      const salaryProfiles = salary.error ? [] : composeSalaryProfiles(
        salary.profiles, [], salary.payments, salary.bonuses, [], [], salary.team,
      )
      setData({ current, previous, salaryProfiles, allTimeBalance })
      setLoadFailed(Boolean(current.error || salary.error))
      setLoading(false)
    }

    loadFinancialAnalysisBundle({
      dateFrom,
      dateTo,
      previousFrom: previousPeriod.dateFrom,
      previousTo: previousPeriod.dateTo,
      includeGrowth,
    }).then(bundle => {
      if (requestId !== requestRef.current) return
      if (!bundle) {
        loadSeparately(requestId, includeGrowth, today)
        return
      }
      applyPageData(bundle)
      if (bundle.growth) {
        growthLoadedForRef.current = reloadKey
        setGrowth({
          status: bundle.growth.monthlyIncome ? 'ready' : 'error',
          months: normalizeDashboardMonthlyIncomeRows(bundle.growth.monthlyIncome || []),
          tenDay: normalizeDashboardWeeklyIncomeRows(bundle.growth.tenDayIncome || []),
          cashflow: bundle.growth.cashflow,
          cashflowStatus: bundle.growth.cashflow ? 'ready' : 'error',
          today,
        })
      }
    }).catch(() => {
      if (requestId !== requestRef.current) return
      setLoadFailed(true)
      setLoading(false)
      if (includeGrowth) setGrowth(current => ({ ...current, status: 'error', cashflowStatus: 'error' }))
    })

    // Before migration 231: the same data as separate requests.
    function loadSeparately(id, withGrowth, day) {
      const fallbackMenuItemMap = Object.fromEntries(state.menuItems.map(item => [item.id, item]))
      // Only salary payments and bonuses become cash rows here, and only inside the
      // two compared periods; rates, fines and absences are payroll-page data.
      const salaryFrom = previousPeriod.dateFrom
      Promise.all([
        loadPeriodRows(dateFrom, dateTo, fallbackMenuItemMap),
        loadPeriodRows(previousPeriod.dateFrom, previousPeriod.dateTo, fallbackMenuItemMap),
        Promise.all([
          pageRows((from, to) => supabase.from('employee_salary_profiles').select('*').order('id').range(from, to)),
          pageRows((from, to) => supabase.from('employee_salary_payments').select('*').gte('paid_date', salaryFrom).lte('paid_date', dateTo).order('id').range(from, to)),
          pageRows((from, to) => supabase.from('employee_salary_bonuses').select('*').gte('bonus_date', salaryFrom).lte('bonus_date', dateTo).order('id').range(from, to)),
          pageRows((from, to) => supabase.from('profiles').select('id, full_name, email, role, status').order('id').range(from, to)),
        ]),
        loadAccountingAllTimeBalance().catch(() => null),
      ]).then(([current, previous, [profiles, payments, bonuses, team], allTimeBalance]) => {
        if (id !== requestRef.current) return
        applyPageData({
          current,
          previous,
          salary: { profiles: profiles.data, payments: payments.data, bonuses: bonuses.data, team: team.data, error: profiles.error || payments.error || bonuses.error },
          allTimeBalance,
        })
      })
      if (!withGrowth) return
      Promise.allSettled([
        loadDashboardMonthlyAverageIncome({ monthCount: 13 }),
        loadDashboardWeeklyIncome(`${day.slice(0, 8)}01`),
        loadAccountingMonthlyCashflow(13),
      ]).then(([months, tenDay, cashflow]) => {
        if (id !== requestRef.current) return
        growthLoadedForRef.current = reloadKey
        setGrowth({
          status: months.status === 'fulfilled' ? 'ready' : 'error',
          months: months.status === 'fulfilled' ? months.value : [],
          tenDay: tenDay.status === 'fulfilled' ? tenDay.value : [],
          cashflow: cashflow.status === 'fulfilled' ? cashflow.value : null,
          cashflowStatus: cashflow.status === 'fulfilled' ? 'ready' : isMissingAccountingMonthlyCashflowRpc(cashflow.reason) ? 'missing' : 'error',
          today: day,
        })
      })
    }

    return () => { requestRef.current += 1 }
  }, [dateFrom, dateTo, previousPeriod, reloadKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const growthOverview = useMemo(() => buildGrowthOverview(growth.months, growth.tenDay), [growth.months, growth.tenDay])
  // Stock written off per month (314) for the Overall rows; unknown = rows without write-offs.
  const growthFirstMonth = growth.cashflow?.months?.[0]?.monthStart || ''
  const [growthWriteOffs, setGrowthWriteOffs] = useState({ key: '', months: null })
  const growthWriteOffKey = growthFirstMonth && growth.today ? `${growthFirstMonth}|${growth.today}` : ''
  useEffect(() => {
    if (!growthWriteOffKey) return undefined
    let active = true
    const key = growthWriteOffKey
    loadStockWriteOffTotals(growthFirstMonth, growth.today).then(totals => {
      if (active) setGrowthWriteOffs({ key, months: totals ? stockWriteOffsByMonth(totals.byDate) : null })
    })
    return () => { active = false }
  }, [growthWriteOffKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const monthWriteOffs = growthWriteOffs.key === growthWriteOffKey ? growthWriteOffs.months : null
  const profitRows = useMemo(() => buildMonthlyProfitRows(growth.cashflow?.months, growth.today, monthWriteOffs), [growth.cashflow, growth.today, monthWriteOffs])
  const payback = useMemo(() => (growth.cashflow ? buildPaybackSummary(growth.cashflow.totals, profitRows) : null), [growth.cashflow, profitRows])
  // Overall shows a year: the cash flow loads 13 months so payback has a full pace window.
  const yearProfitRows = useMemo(() => profitRows.slice(-12), [profitRows])
  const investorOverview = useMemo(() => (growth.cashflow ? buildInvestorOverview(growth.cashflow.totals, yearProfitRows) : null), [growth.cashflow, yearProfitRows])
  const periodTotals = useMemo(() => buildPeriodTotals(yearProfitRows), [yearProfitRows])
  const breakEvenTarget = state.settings?.averageDailyBreakEvenIncomeUzs ?? DASHBOARD_DAILY_BREAK_EVEN_INCOME
  // Each day's calculated target applies to that day; a period uses the average of its days.
  // Refetched when the setting changes; a failed read falls back to the current target.
  useEffect(() => {
    const controller = new AbortController()
    loadBreakEvenTargetHistory({ signal: controller.signal })
      .then(setTargetHistory)
      .catch(() => { if (!controller.signal.aborted) setTargetHistory([]) })
    return () => controller.abort()
  }, [breakEvenTarget, reloadKey])
  const targetForPeriod = useCallback(
    (dateFrom, dateTo) => breakEvenTargetForPeriod(targetHistory, dateFrom, dateTo, todayExpenseDate(), breakEvenTarget),
    [targetHistory, breakEvenTarget],
  )
  const breakEven = useMemo(
    () => buildBreakEvenSummary(growthOverview, breakEvenTarget, monthStart => targetForPeriod(monthStart, lastDayOfMonth(monthStart))),
    [growthOverview, breakEvenTarget, targetForPeriod],
  )

  // Income by source and spending by category per month (migration 261) and
  // closed owner-profit months (257) load only when Overall is open.
  const [breakdown, setBreakdown] = useState({ key: null, status: 'idle', data: null })
  const [ownerProfit, setOwnerProfit] = useState({ key: null, status: 'idle', data: null })
  useEffect(() => {
    if (!overall || breakdown.key === reloadKey) return
    const key = reloadKey
    setBreakdown({ key, status: 'loading', data: null })
    setOwnerProfit({ key, status: 'loading', data: null })
    loadAccountingMonthlyBreakdown(12)
      .then(data => setBreakdown(current => (current.key === key ? { key, status: 'ready', data } : current)))
      .catch(error => setBreakdown(current => (current.key === key ? { key, status: isMissingAccountingMonthlyBreakdownRpc(error) ? 'missing' : 'error', data: null } : current)))
    loadOwnerProfitData()
      .then(data => setOwnerProfit(current => (current.key === key ? { key, status: 'ready', data } : current)))
      .catch(() => setOwnerProfit(current => (current.key === key ? { key, status: 'error', data: null } : current)))
  }, [overall, reloadKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const breakdownStatus = breakdown.status === 'idle' ? 'loading' : breakdown.status
  const monthlySpending = useMemo(() => (
    breakdown.data ? buildMonthlySpending(breakdown.data.spending, yearProfitRows.map(row => row.dateFrom)) : null
  ), [breakdown.data, yearProfitRows])
  const incomeSources = useMemo(() => (
    breakdown.data ? buildMonthlyIncomeSources(breakdown.data.income, yearProfitRows) : null
  ), [breakdown.data, yearProfitRows])
  const ownerProfitOverview = useMemo(() => buildOwnerProfitOverview(ownerProfit.data, todayExpenseDate()), [ownerProfit.data])

  // Cafe income is only stored as period totals, so Trends asks the same summary RPC once per bucket.
  // Loaded on first use of Trends; switching back and forth keeps the result for the same range.
  useEffect(() => {
    if (flowMode !== 'trends' || trendRequestRef.current === trendKey) return
    trendRequestRef.current = trendKey
    const key = trendKey
    const fallbackMenuItemMap = Object.fromEntries(state.menuItems.map(item => [item.id, item]))
    setTrend({ key, status: 'loading', cafeIncomeByBucket: {} })
    mapWithLimit(trendBuckets, 4, bucket => loadAccountingPaidOrderSummary(bucket.dateFrom, bucket.dateTo, { fallbackMenuItemMap })
      .then(summary => {
        const normalized = normalizeAccountingPaidOrderSummary(summary, bucket.dateFrom, bucket.dateTo)
        return [bucket.key, { cafeIncome: normalized.cafeIncome, orderCount: normalized.orderCount, costTotal: normalized.costTotal }]
      }))
      .then(pairs => setTrend(current => (current.key === key ? { key, status: 'ready', cafeIncomeByBucket: Object.fromEntries(pairs) } : current)))
      .catch(() => {
        if (trendRequestRef.current === key) trendRequestRef.current = ''
        setTrend(current => (current.key === key ? { key, status: 'error', cafeIncomeByBucket: {} } : current))
      })
  }, [flowMode, trendKey]) // eslint-disable-line react-hooks/exhaustive-deps

  // Per-day cafe income (migration 265, split by method since 286) for Daily
  // income and the running average on Daily spending. Optional for spending:
  // until it arrives (or on error) that chart keeps the flat line.
  const dailyIncomeKey = `${dateFrom}|${trendTo}|${reloadKey}|${dailyIncomeRetry}`
  useEffect(() => {
    const key = dailyIncomeKey
    if (dateFrom > trendTo) {
      setDailyIncome({ key, status: 'ready', rows: [] })
      return undefined
    }
    let active = true
    setDailyIncome({ key, status: 'loading', rows: null })
    loadAccountingDailyIncome(dateFrom, trendTo)
      .then(rows => { if (active) setDailyIncome({ key, status: 'ready', rows }) })
      .catch(() => { if (active) setDailyIncome({ key, status: 'error', rows: null }) })
    return () => { active = false }
  }, [dailyIncomeKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const dailyIncomeReady = dailyIncome.key === dailyIncomeKey && dailyIncome.status === 'ready'
  const dailyIncomeStatus = dailyIncome.key === dailyIncomeKey ? dailyIncome.status : 'loading'
  const dailyIncomeByDate = useMemo(() => (dailyIncomeReady ? dailyCafeIncomeByDate(dailyIncome.rows) : null), [dailyIncomeReady, dailyIncome.rows])
  const dailyIncomeDays = useMemo(() => (dailyIncomeReady ? buildDailyIncome(dailyIncome.rows, dateFrom, trendTo) : null), [dailyIncomeReady, dailyIncome.rows, dateFrom, trendTo])

  // Bank fee estimates for both compared periods and the sold-item cost check
  // (migration 278), Monthly tab only. Without the migration both stay hidden
  // and the analysis keeps its earlier totals.
  const [feeVersion, setFeeVersion] = useState(0)
  const checksKey = `${dateFrom}|${dateTo}|${reloadKey}|${feeVersion}`
  const [fees, setFees] = useState({ key: '', status: 'idle', current: null, previous: null })
  const [costChecks, setCostChecks] = useState({ key: '', status: 'idle', data: null })
  useEffect(() => {
    if (overall) return undefined
    let active = true
    const key = checksKey
    setFees(current => (current.key === key ? current : { key, status: 'loading', current: null, previous: null }))
    Promise.all([
      loadPaymentFees(dateFrom, dateTo),
      loadPaymentFees(previousPeriod.dateFrom, previousPeriod.dateTo),
    ])
      .then(([current, previous]) => { if (active) setFees({ key, status: 'ready', current, previous }) })
      .catch(error => { if (active) setFees({ key, status: isMissingPaymentFeesRpc(error) ? 'missing' : 'error', current: null, previous: null }) })
    return () => { active = false }
  }, [overall, checksKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const costKey = `${dateFrom}|${dateTo}|${reloadKey}`
  useEffect(() => {
    if (overall) return undefined
    let active = true
    loadCostAnomalies(dateFrom, dateTo)
      .then(data => { if (active) setCostChecks({ key: costKey, status: 'ready', data }) })
      .catch(error => { if (active) setCostChecks({ key: costKey, status: isMissingCostAnomaliesRpc(error) ? 'missing' : 'error', data: null }) })
    return () => { active = false }
  }, [overall, costKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const feesForPeriod = fees.key === checksKey ? fees : { status: 'loading', current: null, previous: null }
  // A saved fee rate changes earlier months too, so it reloads the carry.
  const carry = useCarryMonths(todayExpenseDate(), { enabled: !overall, withFees: true, reloadKey: `${reloadKey}|${feeVersion}` })
  const feesSettled = feesForPeriod.status !== 'loading' && feesForPeriod.status !== 'idle'
  const costAnomalies = costChecks.key === costKey && costChecks.status === 'ready' ? costChecks.data : null

  // Plan and actual covers the whole calendar month the period ends in: the
  // month's expense rows and salary ledger (migration 233) plus the owner's
  // category plans (migration 300; without it only payroll and Settings plans show).
  const planMonth = useMemo(() => planMonthStart(dateTo), [dateTo])
  const planKey = `${planMonth}|${reloadKey}`
  const [planView, setPlanView] = useState('table')
  const [planMonthData, setPlanMonthData] = useState({ key: '', status: 'loading', data: null })
  const [planTargets, setPlanTargets] = useState({ key: '', status: 'loading', data: null })
  useEffect(() => {
    if (overall) return undefined
    let active = true
    const key = planKey
    setPlanMonthData(current => (current.key === key ? current : { key, status: 'loading', data: null }))
    setPlanTargets(current => (current.key === key ? current : { key, status: 'loading', data: null }))
    loadExpensePlanMonth(planMonth)
      .then(loaded => { if (active) setPlanMonthData({ key, status: 'ready', data: loaded }) })
      .catch(() => { if (active) setPlanMonthData({ key, status: 'error', data: null }) })
    loadExpensePlans(planMonth)
      .then(loaded => { if (active) setPlanTargets({ key, status: 'ready', data: loaded }) })
      .catch(error => { if (active) setPlanTargets({ key, status: isMissingExpensePlansRpc(error) ? 'missing' : 'error', data: null }) })
    return () => { active = false }
  }, [overall, planKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const planReady = planMonthData.key === planKey && planMonthData.status === 'ready'
  const planTargetsNow = planTargets.key === planKey ? planTargets : { status: 'loading', data: null }
  const expensePlan = useMemo(() => (planReady ? buildExpensePlan({
    monthStart: planMonth,
    today: todayExpenseDate(),
    salaryProfiles: planMonthData.data.salaryProfiles,
    expenses: planMonthData.data.expenses,
    monthlyRentUzs: state.settings?.monthlyRentUzs || 0,
    monthlyUtilitiesUzs: state.settings?.monthlyUtilitiesUzs || 0,
    plans: planTargetsNow.data,
  }) : null), [planReady, planMonth, planMonthData.data, planTargetsNow.data, state.settings?.monthlyRentUzs, state.settings?.monthlyUtilitiesUzs])
  // Where we stand today belongs to the Overall tab: it is about the cafe as a
  // whole today, not the picked period, so it reads the current month itself
  // and loads nothing while the Monthly tab is open.
  const todayDate = todayExpenseDate()
  const currentMonth = planMonthStart(todayDate)
  const positionKey = `${currentMonth}|${reloadKey}`
  const [positionMonth, setPositionMonth] = useState({ key: '', status: 'loading', data: null, plans: null })
  useEffect(() => {
    if (!overall) return undefined
    let active = true
    const key = positionKey
    setPositionMonth(current => (current.key === key ? current : { key, status: 'loading', data: null, plans: null }))
    Promise.all([loadExpensePlanMonth(currentMonth), loadExpensePlans(currentMonth).catch(() => null)])
      .then(([loaded, plans]) => { if (active) setPositionMonth({ key, status: 'ready', data: loaded, plans }) })
      .catch(() => { if (active) setPositionMonth({ key, status: 'error', data: null, plans: null }) })
    return () => { active = false }
  }, [overall, positionKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const positionMonthNow = positionMonth.key === positionKey ? positionMonth : { status: 'loading', data: null, plans: null }
  const currentPlan = useMemo(() => (positionMonthNow.data ? buildExpensePlan({
    monthStart: currentMonth,
    today: todayDate,
    salaryProfiles: positionMonthNow.data.salaryProfiles,
    expenses: positionMonthNow.data.expenses,
    monthlyRentUzs: state.settings?.monthlyRentUzs || 0,
    monthlyUtilitiesUzs: state.settings?.monthlyUtilitiesUzs || 0,
    plans: positionMonthNow.plans,
  }) : null), [positionMonthNow.data, positionMonthNow.plans, currentMonth, todayDate, state.settings?.monthlyRentUzs, state.settings?.monthlyUtilitiesUzs])
  // Other debts (migration 301). Before it is applied there is no list, so the
  // position counts none; a failed read leaves them unknown instead.
  const [debts, setDebts] = useState({ key: -1, status: 'loading', data: null })
  useEffect(() => {
    if (!overall) return undefined
    let active = true
    setDebts(current => (current.key === reloadKey ? current : { key: reloadKey, status: 'loading', data: null }))
    loadBusinessDebts()
      .then(loaded => { if (active) setDebts({ key: reloadKey, status: 'ready', data: loaded }) })
      .catch(error => { if (active) setDebts({ key: reloadKey, status: isMissingBusinessDebtsRpc(error) ? 'missing' : 'error', data: null }) })
    return () => { active = false }
  }, [overall, reloadKey])
  const debtsNow = debts.key === reloadKey ? debts : { status: 'loading', data: null }
  const debtsForPosition = useMemo(() => (
    debtsNow.status === 'ready' ? debtsNow.data : debtsNow.status === 'missing' ? normalizeBusinessDebts({}) : null
  ), [debtsNow.status, debtsNow.data])
  // A failed or timed-out save is an unknown outcome: read the debts back and
  // treat it as saved only when the stored debt is the one that was sent.
  const saveDebt = useCallback(async debt => {
    let saved
    try {
      saved = await saveBusinessDebt(debt)
    } catch (error) {
      saved = await loadBusinessDebts().catch(() => null)
      if (!saved || !debtMatchesSaved(saved, debt)) throw error
    }
    setDebts(current => ({ ...current, status: 'ready', data: saved }))
  }, [])
  const closeDebt = useCallback(async id => {
    let saved
    try {
      saved = await closeBusinessDebt(id)
    } catch (error) {
      saved = await loadBusinessDebts().catch(() => null)
      if (!saved || saved.debts.some(row => row.id === id)) throw error
    }
    setDebts(current => ({ ...current, status: 'ready', data: saved }))
  }, [])
  const positionLoading = loading || positionMonthNow.status === 'loading' || growth.cashflowStatus === 'loading' || debtsNow.status === 'loading'
  // Month by month under the ladder: the months the cash flow already loaded,
  // the per-category payments of the breakdown and the payroll ledger.
  const positionMonths = useMemo(() => (positionLoading ? null : buildPositionMonths({
    profitRows,
    spendingRows: breakdown.data ? breakdown.data.spending : null,
    salaryProfiles: positionMonthNow.data ? positionMonthNow.data.salaryProfiles : null,
    closes: ownerProfit.data ? ownerProfit.data.closes : null,
    allTimeBalance: data?.allTimeBalance ?? null,
    today: todayDate,
  })), [positionLoading, profitRows, breakdown.data, ownerProfit.data, positionMonthNow.data, data?.allTimeBalance, todayDate])
  const financialPosition = useMemo(() => (positionLoading ? null : buildFinancialPosition({
    today: todayDate,
    salaryProfiles: positionMonthNow.data ? positionMonthNow.data.salaryProfiles : null,
    currentPlan,
    allTimeBalance: data?.allTimeBalance ?? null,
    payback: growth.cashflow ? payback : undefined,
    otherDebts: debtsForPosition,
  })), [debtsForPosition, positionLoading, todayDate, positionMonthNow.data, currentPlan, data?.allTimeBalance, growth.cashflow, payback])
  // A failed or timed-out save is an unknown outcome: read the plans back and
  // treat it as saved only when the stored amount is the one that was sent.
  const savePlan = useCallback(async (category, amount) => {
    const key = planKey
    let saved
    try {
      saved = await saveExpensePlan(planMonth, category, amount)
    } catch (error) {
      saved = await loadExpensePlans(planMonth).catch(() => null)
      if (!saved || (saved.byCategory[category] || 0) !== amount) throw error
    }
    setPlanTargets(current => (current.key === key ? { key, status: 'ready', data: saved } : current))
  }, [planKey, planMonth])

  // Stock written off in the picked period (314). null = not known (not set up
  // yet or the read failed): gross profit then shows without write-offs.
  const writeOffKey = `${dateFrom}|${dateTo}|${reloadKey}`
  const [periodWriteOffs, setPeriodWriteOffs] = useState({ key: '', totals: null })
  useEffect(() => {
    let active = true
    const key = writeOffKey
    loadStockWriteOffTotals(dateFrom, dateTo).then(totals => { if (active) setPeriodWriteOffs({ key, totals }) })
    return () => { active = false }
  }, [writeOffKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const stockWriteOffTotal = periodWriteOffs.key === writeOffKey ? (periodWriteOffs.totals?.total || 0) : 0

  const analysis = useMemo(() => {
    if (!data) return null
    const currentEntries = [
      ...buildAccountingPeriodEntries({ ...data.current, salaryProfiles: data.salaryProfiles }, dateFrom, dateTo),
      ...buildPaymentFeeEntries(feesForPeriod.current),
    ]
    const previousEntries = [
      ...buildAccountingPeriodEntries({ ...data.previous, salaryProfiles: data.salaryProfiles }, previousPeriod.dateFrom, previousPeriod.dateTo),
      ...buildPaymentFeeEntries(feesForPeriod.previous),
    ]
    const summary = getAccountingAnalysisSummary(data.current.paidOrderSummary, currentEntries, dateFrom, dateTo)
    const previousSummary = getAccountingAnalysisSummary(data.previous.paidOrderSummary, previousEntries, previousPeriod.dateFrom, previousPeriod.dateTo)
    const dayCount = summary.cafeIncomeSummary.dayCount
    const indicators = buildAccountingIndicators(summary, { dayCount, allTimeBalance: data.allTimeBalance })
    const previousIndicators = buildAccountingIndicators(previousSummary, { dayCount: previousSummary.cafeIncomeSummary.dayCount })
    // Salary categories show as one slice; the P&L keeps every category.
    const categories = getTopExpenseCategories(groupSalaryCategories(summary.expenseSummary.byCategory))
    return {
      summary,
      sales: buildSalesIndicators(data.current.paidOrderSummary, dateFrom, dateTo),
      previousSales: buildSalesIndicators(data.previous.paidOrderSummary, previousPeriod.dateFrom, previousPeriod.dateTo),
      entries: currentEntries,
      pnl: buildAccountingProfitAndLoss({
        cafeIncome: summary.cafeIncome,
        salesCost: summary.cafeIncome - summary.netProfit,
        stockWriteOffs: stockWriteOffTotal,
        incomeByCategory: summary.incomeSummary.byCategory,
        expenseByCategory: summary.expenseSummary.byCategory,
      }),
      indicators,
      previousIndicators,
      categories,
      colors: assignCategoryColors(categories),
      sankey: buildAccountingSankey({
        cafeIncome: summary.cafeIncome,
        investorSupport: summary.investorSupportTotal,
        otherIncome: summary.otherIncomeTotal,
        categories,
      }),
      daily: buildDailySpending(currentEntries, dateFrom, summary.cafeIncomeSummary.effectiveTo < dateTo ? summary.cafeIncomeSummary.effectiveTo : dateTo),
      largest: buildLargestPayments(currentEntries, dateFrom, dateTo),
      comparison: buildCategoryComparison(groupSalaryCategories(summary.expenseSummary.byCategory), groupSalaryCategories(previousSummary.expenseSummary.byCategory)),
    }
  }, [data, dateFrom, dateTo, previousPeriod, feesForPeriod.current, feesForPeriod.previous, stockWriteOffTotal])

  function openCategoryHistory(category) {
    openHistory(category, 'expense')
  }

  function openIncomeHistory(category) {
    openHistory(category, 'income')
  }

  function openHistory(category, type, from = dateFrom, to = dateTo) {
    if (!category || category.startsWith('__')) return
    const params = new URLSearchParams({ type, category, from, to })
    navigate(`/admin/accounting/history?${params.toString()}`)
  }

  function categoryName(key) {
    if (key === '__other__') return l.other
    if (key === '__left__') return l.left
    if (key === SALARY_GROUP_CATEGORY) return l.salaries
    if (key === BANK_FEE_CATEGORY) return l.bankFees
    return expenseCategoryLabel(key, lang)
  }

  const showData = !loading && analysis && feesSettled
  const highlights = useMemo(() => (analysis ? buildPeriodHighlights({
    incomeDays: dailyIncomeDays,
    spendingDays: analysis.daily,
    categories: analysis.categories,
    largest: analysis.largest,
    today: todayExpenseDate(),
  }) : null), [analysis, dailyIncomeDays])
  const indicators = analysis?.indicators
  const previousIndicators = analysis?.previousIndicators
  const accountingSummary = analysis?.summary
  // Behind the Investor support tile: the period's entries, with who gave each.
  // A period inside the plan's month reads that month's rows, which also carry
  // who recorded each entry; a longer period has the entries without that name.
  const rangeInvestorSupport = useMemo(() => {
    if (!analysis) return null
    const monthRows = planReady && dateFrom >= planMonth && dateTo <= planMonthData.data.monthEnd ? planMonthData.data.expenses : null
    return buildInvestorSupport({ dateFrom, dateTo, expenses: monthRows || analysis.entries })
  }, [analysis, dateFrom, dateTo, planReady, planMonth, planMonthData.data])
  const cafeIncome = accountingSummary?.cafeIncome || 0
  const loyaltyIncome = accountingSummary?.loyaltyIncome || 0
  // Gross profit: cafe income minus the cost of what was sold, minus stock written off.
  const netProfit = profitAfterStockWriteOffs(accountingSummary?.netProfit || 0, stockWriteOffTotal)
  const profitMarginPct = stockWriteOffTotal > 0
    ? (accountingSummary?.cafeIncome > 0 ? Math.round((netProfit / accountingSummary.cafeIncome) * 1000) / 10 : null)
    : accountingSummary?.profitMarginPct ?? null
  const selectedRangeCafeIncome = accountingSummary?.cafeIncomeSummary || { total: 0, loyaltyTotal: 0, averageDaily: 0, dayCount: 0 }
  const investorSupportTotal = accountingSummary?.investorSupportTotal || 0
  const otherIncomeTotal = accountingSummary?.otherIncomeTotal || 0
  const paidOrderSummary = data?.current?.paidOrderSummary || {}
  const costTotal = Math.max(0, Number(paidOrderSummary.costTotal ?? paidOrderSummary.cost_total) || 0)
  const periodLabel = `${formatLongDate(dateFrom, lang, dateFrom)} — ${formatLongDate(dateTo, lang, dateTo)}`
  const kpiDetails = useMemo(() => {
    const profitFormula = `${formatCurrency(cafeIncome)} − ${formatCurrency(costTotal)}${stockWriteOffTotal > 0 ? ` − ${formatCurrency(stockWriteOffTotal)}` : ''} = ${formatCurrency(netProfit)}`
    const text = {
      uz: {
        cafeIncome: ['Tanlangan davrdagi to‘langan buyurtmalardan olingan haqiqiy tushum.', ['Naqd, karta va terminal orqali olingan to‘lovlar', `Loyallik mablag‘i (${formatCurrency(loyaltyIncome)}) alohida ko‘rsatiladi va sarflanadigan tushumga qo‘shilmaydi`]],
        netProfit: [profitFormula, ['Kafe daromadi', 'Sotilgan mahsulotlarning buyurtma vaqtida saqlangan tannarxi', ...(stockWriteOffTotal > 0 ? ['Hisobdan chiqarilgan mahsulotlar qiymati'] : []), `Foiz: yalpi foyda ÷ kafe daromadi = ${formatPct(profitMarginPct, 'uz')}`]],
        average: [`${formatCurrency(selectedRangeCafeIncome.total)} ÷ ${selectedRangeCafeIncome.dayCount} kun = ${formatCurrency(selectedRangeCafeIncome.averageDaily)}`, ['Tanlangan davrning barcha kalendar kunlari (savdo bo‘lmagan kunlar ham)', 'Faqat kafe daromadi; loyallik mablag‘i kiritilmaydi']],
        investor: ['Tanlangan davrdagi “Investor yordami” turidagi daromad yozuvlari yig‘indisi.', ['Investor yordami yozuvlari', `Boshqa daromad (${formatCurrency(otherIncomeTotal)}) alohida hisoblanadi va bu kartaga qo‘shilmaydi`]],
      },
      ru: {
        cafeIncome: ['Фактически полученные деньги по оплаченным заказам за выбранный период.', ['Оплаты наличными, картой и терминалом', `Оплата лояльностью (${formatCurrency(loyaltyIncome)}) показана отдельно и не входит в доступную выручку`]],
        netProfit: [profitFormula, ['Доход кафе', 'Историческая себестоимость проданных позиций, сохранённая в заказах', ...(stockWriteOffTotal > 0 ? ['Стоимость списанных товаров'] : []), `Процент: валовая прибыль ÷ доход кафе = ${formatPct(profitMarginPct, 'ru')}`]],
        average: [`${formatCurrency(selectedRangeCafeIncome.total)} ÷ ${selectedRangeCafeIncome.dayCount} дн. = ${formatCurrency(selectedRangeCafeIncome.averageDaily)}`, ['Все календарные дни выбранного периода, включая дни без продаж', 'Только доход кафе; оплата лояльностью не включена']],
        investor: ['Сумма записей дохода с категорией «Поддержка инвестора» за выбранный период.', ['Внесённая поддержка инвестора', `Другой доход (${formatCurrency(otherIncomeTotal)}) считается отдельно и в эту карточку не входит`]],
      },
      en: {
        cafeIncome: ['Money actually received from paid orders in the selected period.', ['Cash, card, and terminal payments', `Loyalty value (${formatCurrency(loyaltyIncome)}) is shown separately and is not spendable revenue`]],
        netProfit: [profitFormula, ['Cafe income', 'Historical cost of sold items saved with the orders', ...(stockWriteOffTotal > 0 ? ['Value of stock written off'] : []), `Percentage: gross profit ÷ cafe income = ${formatPct(profitMarginPct, 'en')}`]],
        average: [`${formatCurrency(selectedRangeCafeIncome.total)} ÷ ${selectedRangeCafeIncome.dayCount} days = ${formatCurrency(selectedRangeCafeIncome.averageDaily)}`, ['Every calendar day in the selected period, including days with no sales', 'Cafe income only; loyalty value is excluded']],
        investor: ['Total income entries categorized as Investor support in the selected period.', ['Recorded investor support', `Other income (${formatCurrency(otherIncomeTotal)}) is separate and excluded from this card`]],
      },
    }[lang] || null
    if (!text) return {}
    return {
      cafeIncome: { title: l.cafeIncome, value: formatCurrency(cafeIncome), ...toKpiDetail(text.cafeIncome) },
      netProfit: { title: l.netProfit, value: formatCurrencyWithPercentage(netProfit, profitMarginPct, lang), ...toKpiDetail(text.netProfit) },
      average: { title: l.avgDailyCafeIncome, value: formatCurrency(selectedRangeCafeIncome.averageDaily), ...toKpiDetail(text.average) },
      investor: { title: l.investorSupport, value: formatCurrency(investorSupportTotal), ...toKpiDetail(text.investor) },
    }
  }, [lang, l, cafeIncome, loyaltyIncome, costTotal, netProfit, profitMarginPct, selectedRangeCafeIncome, otherIncomeTotal, investorSupportTotal, stockWriteOffTotal])

  // The earliest month with sales or investor money; before it there is nothing to show.
  const firstMonth = [growth.cashflow?.totals?.firstOrderMonth, growth.cashflow?.totals?.firstInvestmentMonth].filter(Boolean).sort()[0] || ''
  const periodPicker = className => (
    <CalendarPicker
      mode="month"
      lang={lang}
      label={l.period}
      value={dateFrom.slice(0, 7)}
      onChange={value => { if (value) setMonth(value) }}
      min={firstMonth || undefined}
      max={today.slice(0, 7)}
      className={className}
    />
  )

  return (
    <HelpContext.Provider value={helpApi}>
    <AppShell
      title={l.title}
      tabs={tabs}
      titleAccessory={overall ? null : (
        <div className="zk-period-in-header w-[clamp(180px,22cqi,240px)]">
          {periodPicker('ws-input w-full')}
        </div>
      )}
      headerActions={(
        <nav aria-label={l.title} className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('/admin/financial-analysis/estimate')}
            aria-label={l.estimate}
            title={l.estimate}
            className="ws-btn ws-btn-outline !px-2.5 xl:!px-3.5"
          >
            <ReceiptText size={16} />
            <span className="hidden xl:inline">{l.estimate}</span>
          </button>
          <span aria-hidden="true" className="mx-1 hidden h-6 w-px bg-[#e4e1de] sm:block" />
          <button
          type="button"
          onClick={() => setReloadKey(key => key + 1)}
          disabled={loading}
          aria-label={l.refresh}
          title={l.refresh}
          className="ws-btn ws-btn-outline ws-btn-icon"
        >
          {loading ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
          </button>
        </nav>
      )}
    >
      <div className="min-h-full bg-[#f6f5f3]">
        <div className="ws-page">
          {!overall && (
          <section className="ws-panel zk-period-in-page" aria-labelledby="analysis-period-heading">
            <div className="min-w-0">
              <h2 id="analysis-period-heading" className="ws-heading">{l.period}</h2>
              <p className="ws-caption mt-0.5">
                {l.comparedWith}: {formatLongDate(previousPeriod.dateFrom, lang, previousPeriod.dateFrom)} — {formatLongDate(previousPeriod.dateTo, lang, previousPeriod.dateTo)}
              </p>
            </div>
            <div className="mt-4">{periodPicker('ws-input w-full sm:w-72')}</div>
          </section>
          )}

          {loadFailed && !loading && (
            <div role="alert" className="ws-notice ws-tone-negative flex flex-wrap items-center justify-between gap-3">
              <span>{l.loadFailed}</span>
              <button type="button" onClick={() => setReloadKey(key => key + 1)} className="ws-btn ws-btn-outline ws-btn-sm">{l.refresh}</button>
            </div>
          )}

          {!overall && (
            <PlanVsActualCard
              plan={expensePlan}
              status={planMonthData.key === planKey ? planMonthData.status : 'loading'}
              plans={planTargetsNow.data}
              plansStatus={planTargetsNow.status}
              monthStart={planMonth}
              view={planView}
              onView={setPlanView}
              l={l}
              lang={lang}
              categoryName={categoryName}
              onSave={savePlan}
              onRetry={() => setReloadKey(key => key + 1)}
              onOpenSettings={() => navigate('/admin/settings?tab=planned-expenses')}
              today={today}
              salaryProfiles={planReady ? planMonthData.data.salaryProfiles : null}
              expenses={planReady ? planMonthData.data.expenses : null}
              onOpenHistory={openCategoryHistory}
              onOpenInvestorHistory={() => openHistory('investor_support', 'income')}
            />
          )}

          {overall ? (
          <>
          <PositionCard
            position={financialPosition}
            loading={positionLoading}
            l={l}
            lang={lang}
            debts={debtsNow.data}
            debtsStatus={debtsNow.status}
            onSaveDebt={saveDebt}
            onCloseDebt={closeDebt}
            onRetryDebts={() => setReloadKey(key => key + 1)}
            onOpenInvestor={() => setInvestorAllTimeOpen(true)}
          />
          <PositionMonthsCard data={positionMonths} loading={positionLoading || breakdownStatus === 'loading' || ownerProfit.status === 'loading' || ownerProfit.status === 'idle'} l={l} lang={lang} />
          {investorAllTimeOpen && (
            <InvestorSupportAllTimeDialog
              today={todayDate}
              l={l}
              lang={lang}
              onOpenHistory={() => openHistory('investor_support', 'income')}
              onClose={() => setInvestorAllTimeOpen(false)}
            />
          )}
          <section aria-labelledby="analysis-growth-heading">
            <SectionHeading id="analysis-growth-heading" title={l.growthTitle} description={l.growthSub} />
            <div className="mb-5">
              <InvestorSupportPanel investor={investorOverview} payback={payback} status={growth.cashflowStatus} l={l} lang={lang} />
            </div>
            <div className="mb-5">
              <OwnerProfitCard overview={ownerProfitOverview} status={ownerProfit.status === 'idle' ? 'loading' : ownerProfit.status} l={l} lang={lang} onOpen={() => navigate('/admin/financial-analysis/owner-profit')} />
            </div>
            <GrowthSection
              growth={growth}
              overview={growthOverview}
              profitRows={yearProfitRows}
              periodTotals={periodTotals}
              breakEven={breakEven}
              l={l}
              lang={lang}
              onRetry={() => setReloadKey(key => key + 1)}
            />
            <div className="mt-5">
              <IncomeSourcesCard sources={incomeSources} status={breakdownStatus} l={l} lang={lang} onRetry={() => setBreakdown(current => ({ ...current, key: null }))} />
            </div>
            <div className="mt-5">
              <MonthlySpendingCard spending={monthlySpending} status={breakdownStatus} l={l} lang={lang} categoryName={categoryName} onRetry={() => setBreakdown(current => ({ ...current, key: null }))} />
            </div>
            <div className="mt-5 space-y-5">
              <MonthlyIncomeChart
                rows={growth.months}
                status={growth.status}
                onRetry={() => setReloadKey(key => key + 1)}
                lang={lang}
                targetForPeriod={targetForPeriod}
              />
              <WeeklyIncomeChart lang={lang} targetForPeriod={targetForPeriod} />
            </div>
          </section>
          </>
          ) : (
          <>

          <section aria-labelledby="analysis-income-heading">
            <SectionHeading id="analysis-income-heading" title={l.incomeTitle} description={`${l.incomeHelp} · ${periodLabel}`} />
            <div className="grid grid-cols-[repeat(auto-fit,minmax(17rem,1fr))] gap-3">
              <Kpi loading={loading} icon={WalletCards} label={l.cafeIncome} value={loading ? '—' : formatCurrency(cafeIncome)} sub={loading ? '' : <>{l.loyaltyIncome}: <Money value={loyaltyIncome} /></>} tone="green" detailHint={l.tapForDetails} onClick={loading ? null : () => setSelectedKpi(kpiDetails.cafeIncome)} />
              <Kpi loading={loading}
                icon={BadgeDollarSign}
                label={l.netProfit}
                value={loading ? '—' : formatCurrencyWithPercentage(netProfit, profitMarginPct, lang)}
                sub={stockWriteOffTotal > 0 ? <>{l.netProfitSub} · {l.stockWriteOffs}: <Money value={stockWriteOffTotal} /></> : l.netProfitSub}
                tone={netProfit >= 0 ? 'green' : 'red'}
                emphasizeValue
                detailHint={l.tapForDetails}
                onClick={loading ? null : () => setSelectedKpi(kpiDetails.netProfit)}
              />
              <Kpi loading={loading}
                icon={CalendarDays}
                label={l.avgDailyCafeIncome}
                value={loading ? '—' : formatCurrency(selectedRangeCafeIncome.averageDaily)}
                sub={loading ? '' : <>{l.periodCafeIncome}: <Money value={selectedRangeCafeIncome.total} /> · {l.loyaltyIncome}: <Money value={selectedRangeCafeIncome.loyaltyTotal} /></>}
                tone="blue"
                detailHint={l.tapForDetails}
                onClick={loading ? null : () => setSelectedKpi(kpiDetails.average)}
              />
              <Kpi loading={loading}
                icon={HandCoins}
                label={l.investorSupport}
                value={loading ? '—' : formatCurrency(investorSupportTotal)}
                sub={loading ? '' : otherIncomeTotal > 0 ? <>{l.otherIncomeSub}: <Money value={otherIncomeTotal} /></> : l.investorSupportSub}
                tone="purple"
                detailHint={l.tapForDetails}
                onClick={loading ? null : () => setInvestorOpen(true)}
              />
            </div>
            <SalesRow lang={lang} sales={loading ? null : analysis?.sales} previous={analysis?.previousSales} l={l} />
            {costAnomalies && <div className="mt-3"><CostAnomaliesNotice anomalies={costAnomalies} lang={lang} /></div>}
          </section>

          {investorOpen && rangeInvestorSupport && (
            <InvestorSupportDialog
              support={rangeInvestorSupport}
              period={periodLabel}
              l={l}
              lang={lang}
              onOpenHistory={() => openHistory('investor_support', 'income')}
              onClose={() => setInvestorOpen(false)}
            />
          )}

          {selectedKpi && (
            <KpiExplanationDialog
              detail={selectedKpi}
              period={periodLabel}
              labels={l}
              onClose={() => setSelectedKpi(null)}
            />
          )}

          {!showData ? (
            <div className="ws-panel ws-panel-flush">
              <OperationalLoading layout="dashboard" title={l.loading} description="" />
            </div>
          ) : (
            <section aria-labelledby="analysis-flow-heading" className="space-y-5">
              <SectionHeading id="analysis-flow-heading" title={l.analysisTitle} description={l.analysisHelp} />
              <PeriodHighlights highlights={highlights} l={l} lang={lang} categoryName={categoryName} onSelectDay={setSelectedDay} onOpenCategory={openCategoryHistory} />

              <div className="grid grid-cols-[repeat(auto-fit,minmax(15rem,1fr))] gap-3">
                <TotalTile lang={lang} help="moneyIn" label={l.moneyIn} value={indicators.moneyIn} change={getPercentChange(indicators.moneyIn, previousIndicators.moneyIn)} goodWhenUp vsLabel={l.vsPrevious} tone="green" />
                <TotalTile lang={lang} help="spent" label={l.spent} value={indicators.spent} change={getPercentChange(indicators.spent, previousIndicators.spent)} goodWhenUp={false} vsLabel={l.vsPrevious} tone="orange" />
                <TotalTile lang={lang} help="left" label={l.left} value={indicators.left} change={getPercentChange(indicators.left, previousIndicators.left)} goodWhenUp vsLabel={l.vsPrevious} tone={indicators.left >= 0 ? 'blue' : 'red'}>
                  <CarryLines carry={carry} dateFrom={dateFrom} own={indicators.left} withInvestor lang={lang} />
                </TotalTile>
              </div>

              <div className="grid grid-cols-[repeat(auto-fit,minmax(12rem,1fr))] gap-3">
                <Indicator icon={PiggyBank} help="savingsRate" label={l.savingsRate} value={formatPct(indicators.savingsRatePct, lang)} sub={l.savingsRateSub} meter={indicators.savingsRatePct} tone={indicators.savingsRatePct != null && indicators.savingsRatePct < 0 ? 'red' : 'green'} />
                <Indicator icon={Flame} help="burnRate" label={l.burnRate} value={formatCurrency(indicators.avgDailySpend)} sub={l.burnRateSub} tone="orange" />
                <Indicator icon={Hourglass} help="runway" label={l.runway} value={indicators.runwayDays == null ? '—' : `${indicators.runwayDays} ${l.days}`} sub={l.runwaySub} tone="blue" />
                <Indicator icon={ShoppingBasket} help="foodCost" label={l.foodCost} value={formatPct(indicators.foodCostPct, lang)} sub={l.foodCostSub} meter={indicators.foodCostPct} tone="teal" />
                <Indicator icon={Users} help="payrollShare" label={l.payrollShare} value={formatPct(indicators.payrollSharePct, lang)} sub={l.payrollShareSub} meter={indicators.payrollSharePct} tone="purple" />
              </div>

              <MoneyFlowCard
                l={l}
                lang={lang}
                analysis={analysis}
                categoryName={categoryName}
                onOpenHistory={openCategoryHistory}
                onOpenIncomeHistory={openIncomeHistory}
                mode={flowMode}
                onMode={setFlowMode}
                view={flowView}
                onView={setFlowView}
                pnlBreakdown={pnlBreakdown}
                onPnlBreakdown={setPnlBreakdown}
                trendStyle={trendStyle}
                onTrendStyle={setTrendStyle}
                intervals={trendIntervals.available}
                interval={trendInterval}
                onInterval={setChosenInterval}
                trendRows={trend.key === trendKey && trend.status === 'ready' ? buildAccountingTrend(trendBuckets, trend.cafeIncomeByBucket, analysis.entries) : null}
                trendStatus={trend.key === trendKey ? trend.status : 'loading'}
                onTrendRetry={() => setTrendRetry(value => value + 1)}
                breakEvenFor={targetForPeriod}
              />

              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <ChartCard title={l.categoriesTitle} help="categories" description={l.categoriesSub}>
                  <DonutChart
                    lang={lang}
                    categories={analysis.categories}
                    colors={analysis.colors}
                    total={analysis.summary.expenseSummary.total}
                    totalLabel={l.spent}
                    emptyLabel={l.empty}
                    labelFor={categoryName}
                    onSelect={openCategoryHistory}
                  />
                </ChartCard>
                <ChartCard title={l.compareTitle} help="compare" description={l.compareSub}>
                  <CategoryComparison lang={lang} rows={analysis.comparison} labelFor={categoryName} l={l} />
                </ChartCard>
              </div>

              <ChartCard title={l.largestTitle} help="largest" description={l.largestSub}>
                <LargestPayments rows={analysis.largest} l={l} lang={lang} categoryName={categoryName} onOpen={openCategoryHistory} />
              </ChartCard>

              <ChartCard title={l.dailyIncomeTitle} help="dailyIncome" description={l.dailyIncomeSub}>
                <DailyIncomeChart
                  days={dailyIncomeDays}
                  status={dailyIncomeStatus}
                  l={l}
                  lang={lang}
                  onSelectDay={setSelectedDay}
                  onRetry={() => setDailyIncomeRetry(value => value + 1)}
                />
              </ChartCard>

              <ChartCard title={l.dailyTitle} help="daily" description={l.dailySub}>
                <DailySpendingChart
                  days={analysis.daily}
                  averageIncome={analysis.summary.cafeIncomeSummary.averageDaily}
                  incomeByDate={dailyIncomeByDate}
                  l={l}
                  lang={lang}
                  onSelectDay={setSelectedDay}
                />
              </ChartCard>

              {selectedDay && (
                <DayFlowDialog
                  date={selectedDay}
                  entries={analysis.entries}
                  menuItems={state.menuItems}
                  l={l}
                  lang={lang}
                  categoryName={categoryName}
                  onOpenHistory={category => openHistory(category, 'expense', selectedDay, selectedDay)}
                  onClose={() => setSelectedDay(null)}
                />
              )}

              <ChartCard title={l.methodsTitle} help="methods" description={l.methodsSub}>
                <PaymentMethodFlow rows={analysis.summary.cashflow.rows} lang={lang} l={l} />
                <PaymentFeeRatesPanel
                  fees={feesForPeriod.current}
                  status={feesForPeriod.status}
                  periodStart={dateFrom}
                  today={todayExpenseDate()}
                  lang={lang}
                  onSaved={() => setFeeVersion(value => value + 1)}
                  onRetry={() => setFeeVersion(value => value + 1)}
                />
              </ChartCard>
            </section>
          )}
          </>
          )}
        </div>
      </div>
    </AppShell>
    {helpTopic && (
      <HelpDialog
        title={helpTopic.title}
        text={(HELP[lang] || HELP.en)[helpTopic.topic] || HELP.en[helpTopic.topic]}
        closeLabel={l.close}
        onClose={closeHelp}
      />
    )}
    </HelpContext.Provider>
  )
}
