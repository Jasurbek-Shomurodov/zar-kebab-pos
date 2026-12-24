// Financial analysis: money flow, profit and loss, trends, largest payments and a day's flow.
import { useEffect, useMemo, useState } from 'react'
import { ChevronDown, RefreshCw } from 'lucide-react'
import WorkspaceDialog from '../WorkspaceDialog'
import SankeyChart from '../SankeyChart'
import BarChart from '../charts/BarChart'
import { CHART, CHART_DASH, ChartLegend } from '../charts/ChartKit'
import { Shimmer } from '../PageShimmer'
import { loadAccountingPaidOrderSummary } from '../../lib/accountingSummary'
import { SPENDING_GROUPS, buildDayMoneyFlow } from '../../lib/accountingAnalysis'
import {
  expenseCategoryLabel,
  expenseDescriptionLabel,
  expensePaymentMethodLabel,
} from '../../lib/expenses'
import { formatCompactCurrency, formatCurrency } from '../../lib/formatCurrency'
import { formatLongDate, formatMonthYear } from '../../lib/dateFormat'
import { GROUP_COLORS, HelpButton, formatPct, Segmented, TrendShimmer } from './analysisPrimitives'

// Money flow in the personal-finance Reports layout: Breakdown (Sankey or a
// profit and loss table) and Trends (income and spending per day, week or month).
export function MoneyFlowCard({
  l, lang, analysis, categoryName, onOpenHistory, onOpenIncomeHistory,
  mode, onMode, view, onView, pnlBreakdown, onPnlBreakdown,
  trendStyle, onTrendStyle, intervals, interval, onInterval, trendRows, trendStatus, onTrendRetry, breakEvenFor,
}) {
  const intervalLabels = { day: l.intervalDay, week: l.intervalWeek, decade: l.intervalDecade, month: l.intervalMonth }
  return (
    <section className="ws-panel">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="ws-heading flex items-center gap-1">{l.flowTitle}<HelpButton topic="flow" title={l.flowTitle} /></h3>
          <p className="ws-caption mt-0.5">{l.flowSub}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Segmented label={l.flowView} value={mode} onChange={onMode} options={[{ value: 'breakdown', label: l.flowBreakdown }, { value: 'trends', label: l.flowTrends }]} />
          {mode === 'breakdown' ? (
            <>
              <Segmented label={l.chartType} value={view} onChange={onView} options={[{ value: 'sankey', label: l.flowSankey }, { value: 'pnl', label: l.flowPnl }]} />
              {view === 'pnl' && (
                <Segmented label={l.flowPnl} value={pnlBreakdown} onChange={onPnlBreakdown} options={[{ value: 'category', label: l.pnlCategories }, { value: 'group', label: l.pnlGroups }, { value: 'both', label: l.pnlBoth }]} />
              )}
            </>
          ) : (
            <>
              <Segmented label={l.chartType} value={trendStyle} onChange={onTrendStyle} options={[{ value: 'totals', label: l.trendTotals }, { value: 'groups', label: l.trendGroups }, { value: 'table', label: l.trendTable }]} />
              {intervals.length > 1 && (
                <Segmented label={l.interval} value={interval} onChange={onInterval} options={intervals.map(value => ({ value, label: intervalLabels[value] }))} />
              )}
            </>
          )}
        </div>
      </div>
      <div className="mt-4">
        {mode === 'trends' ? (
          trendStatus === 'error' ? (
            <div role="alert" className="flex flex-col items-center gap-3 py-10 text-sm font-medium text-[#68655f]">
              <p>{l.trendsFailed}</p>
              <button type="button" className="ws-btn ws-btn-outline" onClick={onTrendRetry}><RefreshCw size={14} aria-hidden="true" />{l.retry}</button>
            </div>
          ) : !trendRows ? (
            <TrendShimmer label={l.loading} />
          ) : (
            trendStyle === 'table'
              ? <TrendTable rows={trendRows} interval={interval} breakEvenFor={breakEvenFor} l={l} lang={lang} />
              : <TrendChart rows={trendRows} styleKey={trendStyle} interval={interval} breakEvenFor={breakEvenFor} l={l} lang={lang} />
          )
        ) : view === 'pnl' ? (
          <ProfitLossTable pnl={analysis.pnl} breakdown={pnlBreakdown} l={l} lang={lang} categoryName={categoryName} onOpenHistory={onOpenHistory} onOpenIncomeHistory={onOpenIncomeHistory} />
        ) : (
          <SankeyChart
            lang={lang}
            sankey={analysis.sankey}
            colors={analysis.colors}
            hubLabel={l.hub}
            emptyLabel={l.empty}
            sourceLabel={key => l[key] || key}
            targetLabel={categoryName}
            onTargetClick={onOpenHistory}
          />
        )}
      </div>
    </section>
  )
}

const PNL_ROW = {
  total: 'bg-[#f6f5f3] font-semibold text-[#22201d]',
  subtotal: 'font-semibold text-[#22201d]',
  line: 'text-[#68655f]',
}

// Profit and loss: total income and its lines, total expenses by category,
// by spending group, or both, and what was left. A section's chevron folds it;
// a category line opens its history.
function ProfitLossTable({ pnl, breakdown, l, lang, categoryName, onOpenHistory, onOpenIncomeHistory }) {
  const [closed, setClosed] = useState([])
  if (!pnl.incomeTotal && !pnl.expenseTotal) return <p className="py-10 text-center text-sm font-medium text-[#68655f]">{l.empty}</p>

  const groupLabels = { salaries: l.salaries, bazaar: l.bazaar, meals: l.meals, other: l.otherSpend }
  const toggle = key => setClosed(list => (list.includes(key) ? list.filter(item => item !== key) : [...list, key]))
  const incomeName = key => (key === '__cafe__' ? l.cafeIncome : expenseCategoryLabel(key, lang))

  function row({ key, label, amount, level, kind = 'line', section = false, tone, onOpen }) {
    const isClosed = closed.includes(key)
    return (
      <tr key={key} className={`border-b border-[#efece9] ${PNL_ROW[kind]}`}>
        <th scope="row" className="py-2.5 pr-3 text-left text-[13px] font-[inherit]" style={{ paddingLeft: 12 + level * 20 }}>
          <span className="inline-flex items-center gap-1.5">
            {section && (
              <button type="button" className="-ml-1 rounded p-0.5 text-[#68655f] hover:bg-[#efece9]" aria-expanded={!isClosed} aria-label={`${isClosed ? l.showSection : l.hideSection}: ${label}`} onClick={() => toggle(key)}>
                <ChevronDown size={15} className={`transition-transform ${isClosed ? '-rotate-90' : ''}`} aria-hidden="true" />
              </button>
            )}
            {onOpen ? (
              <button type="button" className="text-left hover:underline" title={l.openHistory} onClick={onOpen}>{label}</button>
            ) : label}
          </span>
        </th>
        <td className={`whitespace-nowrap py-2.5 pr-3 text-right text-[13px] tabular-nums ${tone === 'negative' ? 'text-[#c4262c]' : tone === 'positive' ? 'text-[#1d7a52]' : ''}`}>
          {tone === 'negative' && amount > 0 ? `−${formatCurrency(amount)}` : formatCurrency(amount)}
        </td>
      </tr>
    )
  }

  const categoryRows = (lines, level, prefix) => lines.map(line => row({
    key: `${prefix}:${line.key}`, label: categoryName(line.key), amount: line.amount, level, onOpen: () => onOpenHistory(line.key),
  }))
  const expenseRows = breakdown === 'category'
    ? categoryRows(pnl.expenseLines, 1, 'e')
    : pnl.groups.flatMap(group => {
      const key = `g:${group.key}`
      const both = breakdown === 'both'
      return [
        row({ key, label: groupLabels[group.key], amount: group.amount, level: 1, kind: both ? 'subtotal' : 'line', section: both }),
        ...(both && !closed.includes(key) ? categoryRows(group.lines, 2, key) : []),
      ]
    })

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[420px] border-collapse">
        <thead>
          <tr className="border-b border-[#e4e1de] text-xs text-[#68655f]">
            <th scope="col" className="py-2 pl-3 text-left font-semibold">{l.lineItem}</th>
            <th scope="col" className="py-2 pr-3 text-right font-semibold">{l.amount}</th>
          </tr>
        </thead>
        <tbody>
          {pnl.gross && (
            <>
              {row({ key: 'gross', label: `${l.grossProfit}${pnl.gross.marginPct == null ? '' : ` · ${formatPct(pnl.gross.marginPct, lang)}`}`, amount: Math.abs(pnl.gross.profit), level: 0, kind: 'total', section: true, tone: pnl.gross.profit < 0 ? 'negative' : undefined })}
              {!closed.includes('gross') && (
                <>
                  {row({ key: 'gross:sales', label: l.cafeIncome, amount: pnl.gross.sales, level: 1 })}
                  {row({ key: 'gross:cost', label: l.costOfSold, amount: pnl.gross.cost, level: 1, tone: 'negative' })}
                  {pnl.gross.writeOffs > 0 && row({ key: 'gross:writeOffs', label: l.stockWriteOffs, amount: pnl.gross.writeOffs, level: 1, tone: 'negative' })}
                </>
              )}
              <tr aria-hidden="true"><td colSpan={2} className="h-4" /></tr>
            </>
          )}
          {row({ key: 'income', label: l.totalIncome, amount: pnl.incomeTotal, level: 0, kind: 'total', section: true })}
          {!closed.includes('income') && pnl.incomeLines.map(line => row({
            key: `i:${line.key}`, label: incomeName(line.key), amount: line.amount, level: 1,
            onOpen: line.key === '__cafe__' ? undefined : () => onOpenIncomeHistory(line.key),
          }))}
          {row({ key: 'expenses', label: l.totalExpenses, amount: pnl.expenseTotal, level: 0, kind: 'total', section: true })}
          {!closed.includes('expenses') && expenseRows}
          {row({ key: 'net', label: l.left, amount: Math.abs(pnl.net), level: 0, kind: 'total', tone: pnl.net < 0 ? 'negative' : 'positive' })}
        </tbody>
      </table>
      {pnl.gross?.writeOffs > 0 && (
        <p className="ws-caption px-3 pt-3">{l.stockWriteOffsCashNote} <span className="whitespace-nowrap font-semibold tabular-nums text-[#22201d]">{formatCurrency(pnl.gross.writeOffs)}</span></p>
      )}
    </div>
  )
}

const TREND_TOTAL_SERIES = [
  { key: 'income', color: '#16a34a' },
  { key: 'spent', color: '#eb6834' },
  { key: 'left', color: '#2a78d6' },
]

function trendAxisLabel(row, interval, lang) {
  if (interval === 'day') return String(Number(row.dateFrom.slice(8)))
  if (interval === 'month') return formatMonthYear(row.key, lang, row.key).slice(0, 3)
  if (interval === 'decade') return `${Number(row.dateFrom.slice(8))}–${Number(row.dateTo.slice(8))} ${formatMonthYear(row.dateFrom.slice(0, 7), lang, '').slice(0, 3)}`
  return formatLongDate(row.dateFrom, lang, row.dateFrom, { includeYear: false })
}

function trendRangeLabel(row, interval, lang) {
  if (interval === 'day') return formatLongDate(row.dateFrom, lang, row.dateFrom)
  if (interval === 'month') {
    const [year, month] = row.key.split('-').map(Number)
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
    if (row.dateFrom === `${row.key}-01` && row.dateTo === `${row.key}-${lastDay}`) return formatMonthYear(row.key, lang, row.key)
  }
  return `${formatLongDate(row.dateFrom, lang, row.dateFrom, { includeYear: false })} — ${formatLongDate(row.dateTo, lang, row.dateTo)}`
}

// Bars over time, like the personal-finance Trends view: income, spending and
// what was left side by side, or spending stacked by group with income as a
// dashed line. Clicking a legend entry hides or shows its series.
export function TrendChart({ rows, styleKey, interval, breakEvenFor, l, lang }) {
  const [hidden, setHidden] = useState([])
  if (!rows.length || rows.every(row => !row.income && !row.spent)) return <p className="py-10 text-center text-sm font-medium text-[#68655f]">{l.empty}</p>

  const stacked = styleKey === 'groups'
  const seriesLabels = { income: l.moneyIn, spent: l.spent, left: l.left, salaries: l.salaries, bazaar: l.bazaar, meals: l.meals, other: l.otherSpend, breakEven: l.breakEven }
  const series = stacked
    ? [...SPENDING_GROUPS.map(key => ({ key, color: GROUP_COLORS[key] })), { key: 'income', color: '#16a34a', line: true }]
    : [...TREND_TOTAL_SERIES, ...(breakEvenFor && rows.some(row => breakEvenFor(row.dateFrom, row.dateTo) > 0) ? [{ key: 'breakEven', color: '#e34948', marker: true }] : [])]
  // The average daily break-even target of each bucket's days, scaled to its length, as a mark over its bars.
  const breakEvenOf = row => (breakEvenFor ? breakEvenFor(row.dateFrom, row.dateTo) * row.days : 0)
  const visible = series.filter(item => !hidden.includes(item.key))
  const bars = visible.filter(item => !item.line && !item.marker)
  const incomeLine = visible.find(item => item.line)
  const breakEvenMark = visible.find(item => item.marker)
  const toggle = key => setHidden(list => (list.includes(key) ? list.filter(item => item !== key) : [...list, key]))
  const kindOf = item => (item.line || item.marker ? 'line' : 'bar')
  const dashOf = item => (item.marker ? CHART_DASH.target : item.line ? CHART_DASH.average : undefined)
  const compact = value => formatCompactCurrency(value, lang)

  return (
    <div>
      <ChartLegend
        label={l.chartLegend}
        items={series.map(item => ({ key: item.key, label: seriesLabels[item.key], color: item.color, kind: kindOf(item), dash: dashOf(item) }))}
        hidden={hidden}
        onToggle={toggle}
      />
      <BarChart
        rows={rows}
        rowKey={row => row.key}
        series={bars}
        stacked={stacked}
        lang={lang}
        height={CHART.height.tall}
        minSlot={28}
        labelGap={64}
        lines={incomeLine ? [{ key: 'income', color: incomeLine.color, values: rows.map(row => row.income), dash: CHART_DASH.average, dots: true }] : []}
        markers={breakEvenMark ? [{ key: 'breakEven', color: breakEvenMark.color, values: rows.map(breakEvenOf) }] : []}
        xLabel={row => trendAxisLabel(row, interval, lang)}
        ariaLabel={l.flowTrends}
        tooltip={row => ({
          title: trendRangeLabel(row, interval, lang),
          rows: series.map(item => {
            const value = item.marker ? breakEvenOf(row) : row[item.key]
            return { key: item.key, label: seriesLabels[item.key], color: item.color, kind: kindOf(item), dash: dashOf(item), value: compact(value), tone: value < 0 ? 'negative' : undefined }
          }),
          footer: [
            { key: 'avg', label: l.avgPerDay, value: compact(row.averageDaily) },
            ...(stacked ? [{ key: 'spent', label: l.spent, value: formatCurrency(row.spent), strong: true }] : []),
          ],
        })}
      />
    </div>
  )
}

// The owner's sales sheet as a table: per period sales, days, average per day
// and its change and growth against the previous period, orders, average
// check, spending and what was left. Average per day is red below break-even.
function TrendTable({ rows, interval, breakEvenFor, l, lang }) {
  if (!rows.length) return <p className="py-10 text-center text-sm font-medium text-[#68655f]">{l.empty}</p>
  const totals = rows.reduce((sum, row) => ({
    days: sum.days + row.days, cafeIncome: sum.cafeIncome + row.cafeIncome, orderCount: sum.orderCount + row.orderCount, spent: sum.spent + row.spent, left: sum.left + row.left,
  }), { days: 0, cafeIncome: 0, orderCount: 0, spent: 0, left: 0 })
  const signed = value => (value == null ? '—' : `${value > 0 ? '+' : value < 0 ? '−' : ''}${formatCompactCurrency(Math.abs(value), lang)}`)
  const tone = value => (value == null || value === 0 ? 'text-[#68655f]' : value > 0 ? 'text-[#1d7a52]' : 'text-[#c4262c]')
  // Each row uses the average target of its days; the total row uses their day-weighted average.
  const targetOf = row => (breakEvenFor ? breakEvenFor(row.dateFrom, row.dateTo) : 0)
  const totalTarget = totals.days ? rows.reduce((sum, row) => sum + targetOf(row) * row.days, 0) / totals.days : 0
  const belowBreakEven = (value, target) => target > 0 && value < target
  const cell = 'whitespace-nowrap py-2.5 px-3 text-right tabular-nums'
  const columns = [l.trendPeriod, l.cafeIncome, l.trendDays, l.avgPerDay, l.avgChange, l.growth, l.orders, l.avgCheck, l.spent, l.left]
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[860px] border-collapse text-[13px]">
        <thead>
          <tr className="border-b border-[#e4e1de] text-xs text-[#68655f]">
            {columns.map((column, index) => <th key={column} scope="col" className={`py-2 px-3 font-semibold ${index === 0 ? 'text-left' : 'text-right'}`}>{column}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map(row => (
            <tr key={row.key} className="border-b border-[#efece9] text-[#22201d]">
              <th scope="row" className="py-2.5 px-3 text-left font-semibold">{trendRangeLabel(row, interval, lang)}</th>
              <td className={cell}>{formatCompactCurrency(row.cafeIncome, lang)}</td>
              <td className={`${cell} text-[#68655f]`}>{row.days}</td>
              <td className={`${cell} font-semibold ${belowBreakEven(row.averageDaily, targetOf(row)) ? 'text-[#c4262c]' : ''}`} title={targetOf(row) > 0 ? `${l.breakEven}: ${formatCurrency(targetOf(row))}` : undefined}>{formatCompactCurrency(row.averageDaily, lang)}</td>
              <td className={`${cell} ${tone(row.averageDailyChange)}`}>{signed(row.averageDailyChange)}</td>
              <td className={`${cell} ${tone(row.growthPct)}`}>{row.growthPct == null ? '—' : `${row.growthPct > 0 ? '+' : ''}${formatPct(row.growthPct, lang)}`}</td>
              <td className={`${cell} text-[#68655f]`}>{row.orderCount}</td>
              <td className={cell}>{row.averageCheck == null ? '—' : formatCompactCurrency(row.averageCheck, lang)}</td>
              <td className={cell}>{formatCompactCurrency(row.spent, lang)}</td>
              <td className={`${cell} ${row.left < 0 ? 'text-[#c4262c]' : 'text-[#1d7a52]'}`}>{signed(row.left)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="bg-[#f6f5f3] font-semibold text-[#22201d]">
            <th scope="row" className="py-2.5 px-3 text-left">{l.total}</th>
            <td className={cell}>{formatCompactCurrency(totals.cafeIncome, lang)}</td>
            <td className={cell}>{totals.days}</td>
            <td className={`${cell} ${belowBreakEven(totals.days ? totals.cafeIncome / totals.days : 0, totalTarget) ? 'text-[#c4262c]' : ''}`}>{formatCompactCurrency(totals.days ? totals.cafeIncome / totals.days : 0, lang)}</td>
            <td className={cell} colSpan={2}>{totalTarget > 0 ? <span className="text-xs font-bold text-[#68655f]">{l.breakEven}: {formatCompactCurrency(totalTarget, lang)}</span> : null}</td>
            <td className={cell}>{totals.orderCount}</td>
            <td className={cell}>{totals.orderCount ? formatCompactCurrency(totals.cafeIncome / totals.orderCount, lang) : '—'}</td>
            <td className={cell}>{formatCompactCurrency(totals.spent, lang)}</td>
            <td className={`${cell} ${totals.left < 0 ? 'text-[#c4262c]' : 'text-[#1d7a52]'}`}>{signed(totals.left)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

export function LargestPayments({ rows, l, lang, categoryName, onOpen }) {
  if (!rows.length) return <p className="py-10 text-center text-sm font-medium text-[#68655f]">{l.empty}</p>
  const max = rows[0].amount || 1
  return (
    <ol className="divide-y divide-[#efece9]">
      {rows.map(row => {
        const details = [row.vendor, expenseDescriptionLabel(row.description, lang)].filter(Boolean).join(' · ')
        return (
          <li key={row.id}>
            <button type="button" onClick={() => onOpen(row.category)} title={l.openHistory} className="grid w-full grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 rounded-lg px-2 py-2.5 text-left hover:bg-[#f6f5f3]">
              <span className="min-w-0">
                <span className="block truncate text-[13px] font-semibold text-[#22201d]">{categoryName(row.category)}{details ? <span className="font-normal text-[#68655f]"> · {details}</span> : null}</span>
                <span className="block text-xs text-[#68655f]">{formatLongDate(row.date, lang, row.date)} · {expensePaymentMethodLabel(row.method, lang)}</span>
              </span>
              <span className="whitespace-nowrap text-right text-[13px] font-semibold tabular-nums text-[#22201d]">{formatCurrency(row.amount)}</span>
              <span className="col-span-2 h-1 overflow-hidden rounded-full bg-[#efece9]"><span className="block h-full rounded-full bg-[#eb6834]" style={{ width: `${(row.amount / max) * 100}%` }} /></span>
            </button>
          </li>
        )
      })}
    </ol>
  )
}

// Tapping a day in Daily spending: that day's money flow (income -> spending
// categories) and every payment of the day. Cafe income is stored only as
// period totals, so the day's paid-order summary is loaded on open.
export function DayFlowDialog({ date, entries, menuItems, l, lang, categoryName, onOpenHistory, onClose }) {
  const [order, setOrder] = useState({ status: 'loading', summary: null })
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    let active = true
    const fallbackMenuItemMap = Object.fromEntries((menuItems || []).map(item => [item.id, item]))
    setOrder({ status: 'loading', summary: null })
    loadAccountingPaidOrderSummary(date, date, { fallbackMenuItemMap })
      .then(summary => { if (active) setOrder({ status: 'ready', summary }) })
      .catch(() => { if (active) setOrder({ status: 'error', summary: null }) })
    return () => { active = false }
  }, [date, retry]) // eslint-disable-line react-hooks/exhaustive-deps

  const flow = useMemo(() => buildDayMoneyFlow(order.summary || {}, entries, date), [order.summary, entries, date])
  const groupLabels = { salaries: l.salaries, bazaar: l.bazaar, meals: l.meals, other: l.otherSpend }
  const moneyIn = flow.sankey.incomeTotal
  const spent = flow.sankey.spendTotal
  const ready = order.status === 'ready'
  const max = flow.payments[0]?.amount || 1

  return (
    <WorkspaceDialog
      title={formatLongDate(date, lang, date)}
      description={l.dayFlowTitle}
      onClose={onClose}
      closeLabel={l.close}
      variant="sheet"
      size="xl"
      bodyClassName="space-y-5"
    >
          <div className="grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-2 sm:gap-3">
            {[[l.moneyIn, moneyIn, 'text-[#22201d]', !ready], [l.spent, spent, 'text-[#22201d]', false], [l.left, moneyIn - spent, moneyIn - spent >= 0 ? 'text-[#1d7a52]' : 'text-[#c4262c]', !ready]].map(([label, amount, tone, pending]) => (
              <div key={label} className="rounded-xl bg-[#f6f5f3] p-3 sm:p-4">
                <p className="ws-caption">{label}</p>
                {pending
                  ? <Shimmer className="mt-1.5 h-6 w-24" />
                  : <p className={`mt-1 whitespace-nowrap text-base font-semibold tabular-nums sm:text-xl ${tone}`}>{formatCurrency(amount)}</p>}
              </div>
            ))}
          </div>

          {order.status === 'error' ? (
            <div role="alert" className="flex flex-col items-center gap-3 rounded-xl bg-[#f6f5f3] py-10 text-sm font-medium text-[#68655f]">
              <p>{l.dayLoadFailed}</p>
              <button type="button" className="ws-btn ws-btn-outline" onClick={() => setRetry(value => value + 1)}><RefreshCw size={14} aria-hidden="true" />{l.retry}</button>
            </div>
          ) : !ready ? (
            <Shimmer className="h-[300px] w-full rounded-xl" />
          ) : (
            <SankeyChart
              lang={lang}
              sankey={flow.sankey}
              colors={flow.colors}
              hubLabel={l.hub}
              emptyLabel={l.empty}
              sourceLabel={key => l[key] || key}
              targetLabel={categoryName}
              onTargetClick={onOpenHistory}
            />
          )}

          <div>
            <h3 className="text-sm font-semibold text-[#22201d]">{l.dayPayments}</h3>
            {!flow.payments.length ? (
              <p className="py-6 text-center text-sm font-medium text-[#68655f]">{l.dayNoPayments}</p>
            ) : (
              <ol className="mt-2 divide-y divide-[#efece9]">
                {flow.payments.map(row => {
                  const details = [row.vendor, expenseDescriptionLabel(row.description, lang)].filter(Boolean).join(' · ')
                  return (
                    <li key={row.id}>
                      <button type="button" onClick={() => onOpenHistory(row.category)} title={l.openHistory} className="grid w-full grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 rounded-lg px-2 py-2.5 text-left hover:bg-[#f6f5f3]">
                        <span className="min-w-0">
                          <span className="block truncate text-[13px] font-semibold text-[#22201d]">{categoryName(row.category)}{details ? <span className="font-normal text-[#68655f]"> · {details}</span> : null}</span>
                          <span className="inline-flex items-center gap-1.5 text-xs text-[#68655f]"><span className="h-2 w-2 rounded-sm" style={{ backgroundColor: GROUP_COLORS[row.group] }} />{groupLabels[row.group]} · {expensePaymentMethodLabel(row.method, lang)}</span>
                        </span>
                        <span className="whitespace-nowrap text-right text-[13px] font-semibold tabular-nums text-[#22201d]">{formatCurrency(row.amount)}</span>
                        <span className="col-span-2 h-1 overflow-hidden rounded-full bg-[#efece9]"><span className="block h-full rounded-full" style={{ width: `${(row.amount / max) * 100}%`, backgroundColor: GROUP_COLORS[row.group] }} /></span>
                      </button>
                    </li>
                  )
                })}
              </ol>
            )}
          </div>
    </WorkspaceDialog>
  )
}
