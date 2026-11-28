// Financial analysis: sales, highlights, income sources and daily income and spending.
import { useMemo, useState } from 'react'
import { ShoppingCart, Receipt, Package, RefreshCw } from 'lucide-react'
import BarChart from '../charts/BarChart'
import {
  CHART,
  CHART_DASH,
  ChartDot,
  ChartGrid,
  ChartLegend,
  ChartTooltip,
  useElementWidth,
} from '../charts/ChartKit'
import { niceTicks, smoothPath } from '../../lib/chartScale'
import { Shimmer } from '../PageShimmer'
import {
  ANALYSIS_SERIES_COLORS,
  INCOME_METHODS,
  SPENDING_GROUPS,
  buildRunningAverageIncome,
  getPercentChange,
  SALARY_GROUP_CATEGORY,
} from '../../lib/accountingAnalysis'
import { expensePaymentMethodLabel } from '../../lib/expenses'
import { formatCompactCurrency, formatCurrency } from '../../lib/formatCurrency'
import { formatLongDate, formatMonthYear } from '../../lib/dateFormat'
import { weekdayName } from '../../lib/sheetKit'
import {
  GROUP_COLORS,
  formatPct,
  ChartCard,
  ChangeBadge,
  fillText,
  signedPct,
  StatCell,
} from './analysisPrimitives'

// Orders, average check and cost of sold items for the picked range, each
// against the previous period of the same length.
export function SalesRow({ sales, previous, l, lang }) {
  const tiles = [
    { key: 'orders', icon: ShoppingCart, label: l.ordersCount, value: sales ? String(sales.orderCount) : '—', sub: sales ? fillText(l.ordersCountSub, { n: sales.ordersPerDay }) : '', change: sales && previous ? getPercentChange(sales.orderCount, previous.orderCount) : null, goodWhenUp: true },
    { key: 'check', icon: Receipt, label: l.avgCheck, value: sales?.averageCheck != null ? formatCurrency(sales.averageCheck) : '—', sub: l.avgCheckSub, change: sales?.averageCheck != null && previous?.averageCheck != null ? getPercentChange(sales.averageCheck, previous.averageCheck) : null, goodWhenUp: true },
    { key: 'cost', icon: Package, label: l.costOfSold, value: sales ? formatCurrency(sales.costTotal) : '—', sub: sales?.costPct != null ? fillText(l.costOfSoldSub, { pct: formatPct(sales.costPct, lang) }) : '', change: sales && previous ? getPercentChange(sales.costTotal, previous.costTotal) : null, goodWhenUp: false },
  ]
  return (
    <div className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(14rem,1fr))] gap-3">
      {tiles.map(tile => (
        <div key={tile.key} className="ws-panel flex h-full flex-col">
          <div className="flex items-start justify-between gap-2">
            <span className="ws-caption">{tile.label}</span>
            <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-[#efece9] text-[#68655f]"><tile.icon size={15} aria-hidden="true" /></span>
          </div>
          {sales
            ? <p className="mt-1 whitespace-nowrap text-lg font-semibold leading-tight tracking-[-.01em] text-[#22201d] tabular-nums">{tile.value}</p>
            : <Shimmer className="mt-1 h-6 w-28 rounded-md" />}
          <p className="ws-caption mt-1 leading-snug">{sales ? tile.sub : ''}</p>
          {sales && <div className="mt-auto pt-2"><ChangeBadge lang={lang} change={tile.change} goodWhenUp={tile.goodWhenUp} label={l.vsPrevious} /></div>}
        </div>
      ))}
    </div>
  )
}

// The period at one look: when the most and least came in, the strongest
// weekday, the heaviest spending day, the biggest cost and payment, and how
// often a day's income covered its spending. Income cells shimmer until the
// per-day income arrives; a day opens its money flow.
export function PeriodHighlights({ highlights, l, lang, categoryName, onSelectDay, onOpenCategory }) {
  if (!highlights) return null
  const day = value => formatLongDate(value, lang, value, { includeYear: false })
  const pending = !highlights.incomeReady
  const cells = [
    { key: 'best', label: l.hlBestDay, income: true, value: highlights.bestDay && formatCurrency(highlights.bestDay.amount), sub: highlights.bestDay && `${day(highlights.bestDay.date)} · ${fillText(l.hlShareOfIncome, { pct: formatPct(highlights.bestDay.sharePct, lang) })}`, tone: 'text-[#1d7a52]', onClick: highlights.bestDay && (() => onSelectDay(highlights.bestDay.date)) },
    { key: 'weak', label: l.hlWeakestDay, income: true, value: highlights.weakestDay && formatCurrency(highlights.weakestDay.amount), sub: highlights.weakestDay && day(highlights.weakestDay.date), onClick: highlights.weakestDay && (() => onSelectDay(highlights.weakestDay.date)) },
    { key: 'weekday', label: l.hlBestWeekday, income: true, value: highlights.bestWeekday && weekdayName(highlights.bestWeekday.sample, lang), sub: highlights.bestWeekday && `${l.hlAvgShort} ${formatCompactCurrency(highlights.bestWeekday.average, lang)}`, capitalize: true },
    { key: 'momentum', label: l.hlMomentum, income: true, value: highlights.momentumPct == null ? null : signedPct(highlights.momentumPct, lang), sub: l.hlMomentumSub, tone: highlights.momentumPct == null ? '' : highlights.momentumPct >= 0 ? 'text-[#1d7a52]' : 'text-[#c4262c]' },
    { key: 'spendDay', label: l.hlSpendDay, value: highlights.biggestSpendDay && formatCurrency(highlights.biggestSpendDay.amount), sub: highlights.biggestSpendDay && day(highlights.biggestSpendDay.date), tone: 'text-[#c4262c]', onClick: highlights.biggestSpendDay && (() => onSelectDay(highlights.biggestSpendDay.date)) },
    { key: 'category', label: l.hlTopCategory, value: highlights.topCategory && categoryName(highlights.topCategory.key), sub: highlights.topCategory && `${formatCurrency(highlights.topCategory.amount)} · ${fillText(l.hlShareOfSpending, { pct: formatPct(highlights.topCategory.sharePct, lang) })}`, onClick: highlights.topCategory && !highlights.topCategory.key.startsWith('__') && highlights.topCategory.key !== SALARY_GROUP_CATEGORY ? () => onOpenCategory(highlights.topCategory.key) : null },
    { key: 'payment', label: l.hlLargestPayment, value: highlights.largestPayment && formatCurrency(highlights.largestPayment.amount), sub: highlights.largestPayment && [categoryName(highlights.largestPayment.category), highlights.largestPayment.vendor, day(highlights.largestPayment.date)].filter(Boolean).join(' · '), onClick: highlights.largestPayment && (() => onSelectDay(highlights.largestPayment.date)) },
    { key: 'covered', label: l.hlCovered, income: true, value: highlights.comparableDays ? `${highlights.coveredDays} / ${highlights.comparableDays}` : null, sub: '', tone: highlights.comparableDays && highlights.coveredDays * 2 < highlights.comparableDays ? 'text-[#c4262c]' : '' },
  ]
  return (
    <section aria-labelledby="analysis-highlights-heading" className="ws-panel">
      <div className="mb-4">
        <h3 id="analysis-highlights-heading" className="ws-heading">{l.highlightsTitle}</h3>
        <p className="ws-caption mt-0.5">{l.highlightsSub}</p>
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] gap-3">
        {cells.map(cell => {
          const body = (
            <>
              <span className="ws-caption block truncate">{cell.label}</span>
              {cell.income && pending
                ? <Shimmer className="mt-2 h-5 w-3/4 rounded-md" />
                : <span className={`mt-1 block truncate text-lg font-semibold leading-tight tracking-[-.01em] tabular-nums ${cell.capitalize ? 'first-letter:uppercase' : ''} ${cell.value ? cell.tone || 'text-[#22201d]' : 'text-[#22201d]'}`}>{cell.value || '—'}</span>}
              {!(cell.income && pending) && cell.value && cell.sub && <span className="ws-caption mt-1 block leading-snug tabular-nums">{cell.sub}</span>}
            </>
          )
          return cell.onClick ? (
            <button key={cell.key} type="button" onClick={cell.onClick} className="min-w-0 rounded-[10px] bg-[#f6f5f3] px-4 py-3 text-left transition-colors hover:bg-[#ebe8e5] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff5a00]">
              {body}
            </button>
          ) : (
            <div key={cell.key} className="min-w-0 rounded-[10px] bg-[#f6f5f3] px-4 py-3">{body}</div>
          )
        })}
      </div>
    </section>
  )
}

// Where the money goes, month after month: one stacked bar per month by the
// largest categories, then each category's monthly average, share and latest.
export function MonthlySpendingCard({ spending, status, l, lang, categoryName, onRetry }) {
  const label = key => (key === 'salaries' ? l.salaries : categoryName(key))
  let body
  if (status === 'loading') body = <div className="space-y-3"><Shimmer className="h-40 w-full rounded-xl" /><Shimmer className="h-24 w-full" /></div>
  else if (status === 'missing') body = <p className="ws-caption">{l.breakdownMigrationNeeded}</p>
  else if (status === 'error') {
    body = (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="ws-caption">{l.growthFailed}</p>
        <button type="button" onClick={onRetry} className="ws-btn ws-btn-outline ws-btn-sm">{l.retry}</button>
      </div>
    )
  } else if (!spending) body = <p className="ws-caption">{l.empty}</p>
  else {
    const max = Math.max(...spending.months.map(month => month.total), 1)
    const colorOf = Object.fromEntries(spending.categories.map(category => [category.key, category.color]))
    const top = spending.categories[0]
    const cell = 'py-2 px-3 text-right tabular-nums whitespace-nowrap'
    body = (
      <div className="space-y-5">
        <dl className="grid grid-cols-2 gap-4 md:grid-cols-3">
          <StatCell label={l.avgMonthlySpend} value={formatCompactCurrency(spending.averageMonthly, lang)} tone="text-[#bf4300]" sub={fillText(l.overCompleted, { n: spending.completedCount })} />
          {top && <StatCell label={l.biggestCost} value={label(top.key)} sub={`${formatPct(top.sharePct, lang)} · ${l.avgPerMonthShort}: ${formatCompactCurrency(top.averagePerMonth, lang)}`} />}
          <StatCell label={fillText(l.spentInMonths, { n: spending.months.length })} value={formatCompactCurrency(spending.total, lang)} />
        </dl>
        <div>
          <div className="overflow-x-auto"><div className="flex h-44 items-end gap-1.5 sm:gap-3" role="list">
            {spending.months.map(month => {
              const name = formatMonthYear(month.key, lang, month.key)
              return (
                <div key={month.key} role="listitem" className="relative flex h-full min-w-[60px] flex-1 flex-col items-center justify-end gap-1" title={`${name}: ${formatCurrency(month.total)}`}>
                  <span className="whitespace-nowrap text-xs font-semibold tabular-nums text-[#68655f]">{month.total > 0 ? formatCompactCurrency(month.total, lang) : ''}</span>
                  <div className="flex w-full max-w-[28px] flex-col-reverse overflow-hidden rounded-t-md" style={{ height: `${Math.max(month.total > 0 ? 4 : 0, (month.total / max) * 82)}%` }}>
                    {month.parts.map(part => <div key={part.key} style={{ height: `${(part.amount / month.total) * 100}%`, backgroundColor: colorOf[part.key] }} />)}
                  </div>
                  <span className="text-xs text-[#68655f]">{name.slice(0, 3)}</span>
                  <span className="sr-only">{month.parts.map(part => `${label(part.key)} ${formatCurrency(part.amount)}`).join(', ')}</span>
                </div>
              )
            })}
          </div></div>
          <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#68655f]">
            {spending.categories.map(category => (
              <li key={category.key} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: category.color }} />{label(category.key)}</li>
            ))}
          </ul>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] border-collapse text-[13px]">
            <thead>
              <tr className="border-b border-[#e4e1de] text-xs text-[#68655f]">
                <th scope="col" className="py-2 px-3 text-left font-semibold">{l.category}</th>
                <th scope="col" className="py-2 px-3 text-right font-semibold">{l.avgPerMonthShort}</th>
                <th scope="col" className="py-2 px-3 text-right font-semibold">{l.shareShort}</th>
                <th scope="col" className="py-2 px-3 text-right font-semibold">{l.thisMonthSoFar}</th>
                <th scope="col" className="py-2 px-3 text-right font-semibold">{l.lastMonthShort}</th>
                <th scope="col" className="py-2 px-3 text-right font-semibold">{l.total}</th>
              </tr>
            </thead>
            <tbody>
              {spending.categories.map(category => (
                <tr key={category.key} className="border-b border-[#efece9] text-[#22201d]">
                  <th scope="row" className="py-2 px-3 text-left font-semibold"><span className="mr-2 inline-block h-2.5 w-2.5 rounded-sm align-middle" style={{ backgroundColor: category.color }} />{label(category.key)}</th>
                  <td className={`${cell} font-semibold`}>{formatCompactCurrency(category.averagePerMonth, lang)}</td>
                  <td className={cell}>
                    <span className="inline-flex items-center justify-end gap-2">
                      <span className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-[#efece9] sm:inline-block"><span className="block h-full rounded-full" style={{ width: `${Math.min(100, category.sharePct || 0)}%`, backgroundColor: category.color }} /></span>
                      {formatPct(category.sharePct, lang)}
                    </span>
                  </td>
                  <td className={`${cell} ${category.current > category.averagePerMonth ? 'text-[#c4262c]' : ''}`}>{formatCompactCurrency(category.current, lang)}</td>
                  <td className={cell}>{category.previous == null ? '—' : formatCompactCurrency(category.previous, lang)}</td>
                  <td className={cell}>{formatCompactCurrency(category.total, lang)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    )
  }
  return <ChartCard title={l.spendingTitle} description={l.spendingSub} help="spending">{body}</ChartCard>
}

const INCOME_SOURCE_COLORS = {
  regular: '#1baf7a',
  tourist: '#eb6834',
  take_away: '#eda100',
  delivery: '#e87ba4',
  game_club: '#4a3aa7',
  other_income: '#008300',
  investor_support: '#2a78d6',
}

function incomeSourceLabel(key, l) {
  return {
    regular: l.srcRegular,
    tourist: l.srcTourist,
    take_away: l.srcTakeAway,
    delivery: l.srcDelivery,
    game_club: l.srcGameClub,
    other_income: l.otherIncome,
    investor_support: l.investorSupport,
  }[key] || key
}

function IncomeSourcesChart({ sources, hidden, l, lang }) {
  const [wrapRef, width] = useElementWidth()
  const [active, setActive] = useState(null)
  const height = CHART.height.compact + 20
  const shown = sources.series.filter(row => !hidden.has(row.key))
  const count = sources.months.length
  const scale = niceTicks(0, Math.max(1, ...shown.flatMap(row => sources.months.map(month => month.values[row.key]))), 4)
  const compact = value => formatCompactCurrency(value, lang)
  const pad = { top: 16, right: 16, bottom: 30, left: Math.max(44, Math.max(...scale.ticks.map(tick => compact(tick).length)) * 7 + 14) }
  const innerWidth = Math.max(0, width - pad.left - pad.right)
  const innerHeight = height - pad.top - pad.bottom
  const x = index => pad.left + (count > 1 ? (index / (count - 1)) * innerWidth : innerWidth / 2)
  const y = value => pad.top + innerHeight - ((value - scale.min) / (scale.max - scale.min || 1)) * innerHeight
  const indexAt = event => {
    const box = event.currentTarget.getBoundingClientRect()
    const index = count > 1 ? Math.round(((event.clientX - box.left - pad.left) / (innerWidth || 1)) * (count - 1)) : 0
    return index >= 0 && index < count ? index : null
  }
  const month = active == null ? null : sources.months[active]
  return (
    <div ref={wrapRef} className="ws-chart relative w-full">
      {width > 0 && (
        <svg
          width={width}
          height={height}
          className="block touch-pan-y"
          role="img"
          aria-label={l.incomeSourcesTitle}
          onPointerMove={event => setActive(indexAt(event))}
          onPointerDown={event => setActive(indexAt(event))}
          onPointerLeave={event => { if (event.pointerType === 'mouse') setActive(null) }}
        >
          <ChartGrid ticks={scale.ticks} y={y} left={pad.left} right={width - pad.right} format={compact} />
          {sources.months.map((item, index) => (
            <text key={item.key} x={x(index)} y={height - 10} textAnchor="middle" className={`ws-chart-tick ${active === index ? 'ws-chart-tick-active' : ''}`}>{formatMonthYear(item.key, lang, item.key).slice(0, 3)}</text>
          ))}
          {active != null && <line x1={x(active)} x2={x(active)} y1={pad.top} y2={pad.top + innerHeight} className="ws-chart-baseline" strokeDasharray={CHART.gridDash} />}
          <g className="ws-chart-fade">
            {shown.map(row => (
              <path
                key={row.key}
                d={smoothPath(sources.months.map((item, index) => ({ x: x(index), y: y(item.values[row.key]) })))}
                fill="none"
                style={{ stroke: INCOME_SOURCE_COLORS[row.key] }}
                strokeWidth={CHART.lineWidth}
                strokeDasharray={row.key === 'investor_support' ? CHART_DASH.average : undefined}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ))}
          </g>
          {active != null && shown.map(row => <ChartDot key={row.key} cx={x(active)} cy={y(month.values[row.key])} color={INCOME_SOURCE_COLORS[row.key]} />)}
        </svg>
      )}
      {month && (
        <ChartTooltip
          x={x(active)}
          width={width}
          title={formatMonthYear(month.key, lang, month.key)}
          rows={[...shown].sort((first, second) => month.values[second.key] - month.values[first.key]).map(row => ({
            key: row.key,
            label: incomeSourceLabel(row.key, l),
            color: INCOME_SOURCE_COLORS[row.key],
            kind: 'line',
            dash: row.key === 'investor_support' ? CHART_DASH.average : undefined,
            value: compact(month.values[row.key]),
          }))}
        />
      )}
      {!(width > 0) && <div style={{ height }} />}
    </div>
  )
}

// How money comes in month after month, one line per source: Regular dine-in,
// Tourist, take-away, delivery, game club, other income and investor support.
export function IncomeSourcesCard({ sources, status, l, lang, onRetry }) {
  const [hidden, setHidden] = useState(() => new Set())
  let body
  if (status === 'loading') body = <div className="space-y-3"><Shimmer className="h-[240px] w-full rounded-xl" /><Shimmer className="h-24 w-full" /></div>
  else if (status === 'missing') body = <p className="ws-caption">{l.breakdownMigrationNeeded}</p>
  else if (status === 'error') {
    body = (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="ws-caption">{l.growthFailed}</p>
        <button type="button" onClick={onRetry} className="ws-btn ws-btn-outline ws-btn-sm">{l.retry}</button>
      </div>
    )
  } else if (!sources) body = <p className="ws-caption">{l.empty}</p>
  else {
    const earnedSeries = sources.series.filter(row => row.key !== 'investor_support')
    const top = earnedSeries.reduce((best, row) => (!best || row.total > best.total ? row : best), null)
    const tourist = sources.series.find(row => row.key === 'tourist')
    const cell = 'py-2 px-3 text-right tabular-nums whitespace-nowrap'
    const toggle = key => setHidden(current => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
    body = (
      <div className="space-y-5">
        <dl className="grid grid-cols-2 gap-4 md:grid-cols-3">
          <StatCell label={l.avgIncomeMonth} value={formatCompactCurrency(sources.averageMonthly, lang)} tone="text-[#1d7a52]" sub={fillText(l.overCompleted, { n: sources.completedCount })} />
          {top && <StatCell label={l.biggestSource} value={incomeSourceLabel(top.key, l)} sub={`${formatPct(top.sharePct, lang)} · ${l.avgPerMonthShort}: ${formatCompactCurrency(top.averagePerMonth, lang)}`} />}
          <StatCell label={l.touristShare} value={formatPct(tourist?.sharePct ?? 0, lang)} sub={tourist?.averageCheck != null ? `${l.avgCheck}: ${formatCompactCurrency(tourist.averageCheck, lang)}` : ''} />
        </dl>
        <div>
          <ChartLegend
            label={l.chartLegend}
            items={sources.series.map(row => ({ key: row.key, label: incomeSourceLabel(row.key, l), color: INCOME_SOURCE_COLORS[row.key], kind: 'line', dash: row.key === 'investor_support' ? CHART_DASH.average : undefined }))}
            hidden={hidden}
            onToggle={toggle}
          />
          <IncomeSourcesChart sources={sources} hidden={hidden} l={l} lang={lang} />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-[13px]">
            <thead>
              <tr className="border-b border-[#e4e1de] text-xs text-[#68655f]">
                {[l.sourceLabel, l.avgPerMonthShort, l.shareShort, l.orders, l.avgCheck, l.thisMonthSoFar, l.lastMonthShort, l.total].map((label, index) => (
                  <th key={label} scope="col" className={`py-2 px-3 font-semibold ${index === 0 ? 'text-left' : 'text-right'}`}>{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sources.series.map(row => (
                <tr key={row.key} className="border-b border-[#efece9] text-[#22201d]">
                  <th scope="row" className="py-2 px-3 text-left font-semibold whitespace-nowrap"><span className="mr-2 inline-block h-2.5 w-2.5 rounded-sm align-middle" style={{ backgroundColor: INCOME_SOURCE_COLORS[row.key] }} />{incomeSourceLabel(row.key, l)}</th>
                  <td className={`${cell} font-semibold`}>{formatCompactCurrency(row.averagePerMonth, lang)}</td>
                  <td className={cell}>{row.sharePct == null ? '—' : formatPct(row.sharePct, lang)}</td>
                  <td className={cell}>{row.orders > 0 ? formatCompactCurrency(row.orders, lang) : '—'}</td>
                  <td className={cell}>{row.averageCheck == null ? '—' : formatCompactCurrency(row.averageCheck, lang)}</td>
                  <td className={cell}>{formatCompactCurrency(row.current, lang)}</td>
                  <td className={cell}>{row.previous == null ? '—' : formatCompactCurrency(row.previous, lang)}</td>
                  <td className={cell}>{formatCompactCurrency(row.total, lang)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    )
  }
  return <ChartCard title={l.incomeSourcesTitle} description={l.incomeSourcesSub} help="incomeSources">{body}</ChartCard>
}

export function DailySpendingChart({ days, averageIncome, incomeByDate, l, lang, onSelectDay }) {
  const runningAverage = useMemo(() => (incomeByDate ? buildRunningAverageIncome(days, incomeByDate) : null), [days, incomeByDate])
  if (!days.length || days.every(day => day.total === 0)) return <p className="py-10 text-center text-sm font-medium text-[#68655f]">{l.empty}</p>

  const groupLabels = { salaries: l.salaries, bazaar: l.bazaar, meals: l.meals, other: l.otherSpend }
  // The running average of daily income, or the period's flat average when only that is known.
  const averageLine = runningAverage || (averageIncome > 0 ? days.map(() => averageIncome) : null)
  const compact = value => formatCompactCurrency(value, lang)

  return (
    <div>
      <ChartLegend
        label={l.dailyTitle}
        items={[
          ...SPENDING_GROUPS.map(group => ({ key: group, label: groupLabels[group], color: GROUP_COLORS[group] })),
          ...(averageLine ? [{ key: 'avg', label: l.avgIncome, color: AVERAGE_LINE_COLOR, kind: 'line', dash: CHART_DASH.average }] : []),
        ]}
      />
      <BarChart
        rows={days}
        rowKey={day => day.date}
        series={SPENDING_GROUPS.map(group => ({ key: group, color: GROUP_COLORS[group] }))}
        stacked
        lang={lang}
        minSlot={10}
        lines={averageLine ? [{ key: 'avg', color: AVERAGE_LINE_COLOR, values: averageLine, dash: CHART_DASH.average }] : []}
        xLabel={day => Number(day.date.slice(8))}
        onSelect={day => onSelectDay(day.date)}
        selectable={day => day.total > 0}
        rowLabel={day => `${formatLongDate(day.date, lang, day.date)} · ${formatCurrency(day.total)}`}
        ariaLabel={l.dailyTitle}
        tooltip={(day, index) => ({
          title: formatLongDate(day.date, lang, day.date),
          rows: SPENDING_GROUPS.filter(group => day[group] > 0).map(group => ({ key: group, label: groupLabels[group], color: GROUP_COLORS[group], value: compact(day[group]) })),
          footer: [
            { key: 'total', label: l.total, value: formatCurrency(day.total), strong: true },
            ...(runningAverage ? [{ key: 'avg', label: l.avgIncome, value: compact(runningAverage[index]) }] : []),
          ],
        })}
      />
    </div>
  )
}

const INCOME_METHOD_COLORS = { cash: ANALYSIS_SERIES_COLORS[2], card: ANALYSIS_SERIES_COLORS[0], terminal: ANALYSIS_SERIES_COLORS[6], salary: ANALYSIS_SERIES_COLORS[3], other: '#9CA3AF' }

const AVERAGE_LINE_COLOR = 'var(--ws-foreground)'

// Daily income: each day's cafe income stacked by payment method, with the
// running average daily income as a dashed line. Same layout as Daily spending.
export function DailyIncomeChart({ days, status, l, lang, onSelectDay, onRetry }) {
  const runningAverage = useMemo(() => (days ? buildRunningAverageIncome(days, Object.fromEntries(days.map(day => [day.date, day.total]))) : []), [days])
  if (status === 'error') {
    return (
      <div role="alert" className="flex flex-col items-center gap-3 py-10 text-sm font-medium text-[#68655f]">
        <p>{l.dailyIncomeFailed}</p>
        <button type="button" className="ws-btn ws-btn-outline" onClick={onRetry}><RefreshCw size={14} aria-hidden="true" />{l.retry}</button>
      </div>
    )
  }
  if (!days) return <Shimmer className="h-[260px] w-full rounded-xl" />
  if (!days.length || days.every(day => day.total === 0)) return <p className="py-10 text-center text-sm font-medium text-[#68655f]">{l.empty}</p>

  const methodLabels = { cash: l.incCash, card: l.incCard, terminal: l.incTerminal, salary: l.incSalary, other: l.incOther }
  const shownMethods = INCOME_METHODS.filter(method => days.some(day => day[method] > 0))
  // Before migration 286 there is no split: the one bar is plain cafe income.
  if (shownMethods.length === 1 && shownMethods[0] === 'other') methodLabels.other = l.cafeIncome
  const compact = value => formatCompactCurrency(value, lang)

  return (
    <div>
      <ChartLegend
        label={l.dailyIncomeTitle}
        items={[
          ...shownMethods.map(method => ({ key: method, label: methodLabels[method], color: INCOME_METHOD_COLORS[method] })),
          { key: 'avg', label: l.avgIncome, color: AVERAGE_LINE_COLOR, kind: 'line', dash: CHART_DASH.average },
        ]}
      />
      <BarChart
        rows={days}
        rowKey={day => day.date}
        series={INCOME_METHODS.map(method => ({ key: method, color: INCOME_METHOD_COLORS[method] }))}
        stacked
        lang={lang}
        minSlot={10}
        lines={[{ key: 'avg', color: AVERAGE_LINE_COLOR, values: runningAverage, dash: CHART_DASH.average }]}
        xLabel={day => Number(day.date.slice(8))}
        onSelect={day => onSelectDay(day.date)}
        selectable={day => day.total > 0}
        rowLabel={day => `${formatLongDate(day.date, lang, day.date)} · ${formatCurrency(day.total)}`}
        ariaLabel={l.dailyIncomeTitle}
        tooltip={(day, index) => ({
          title: formatLongDate(day.date, lang, day.date),
          rows: INCOME_METHODS.filter(method => day[method] > 0).map(method => ({ key: method, label: methodLabels[method], color: INCOME_METHOD_COLORS[method], value: compact(day[method]) })),
          footer: [
            { key: 'total', label: l.total, value: formatCurrency(day.total), strong: true },
            { key: 'avg', label: l.avgIncome, value: compact(runningAverage[index]) },
          ],
        })}
      />
    </div>
  )
}

export function PaymentMethodFlow({ rows, lang, l }) {
  const visible = rows.filter(row => row.method !== 'loyalty_card' && (row.income > 0 || row.expenses > 0))
  if (!visible.length) return <p className="py-10 text-center text-sm font-medium text-[#68655f]">{l.empty}</p>
  const max = Math.max(...visible.map(row => Math.max(row.income, row.expenses)), 1)
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(13rem,1fr))] gap-4">
      {visible.map(row => (
        <div key={row.method} className="rounded-xl bg-[#f6f5f3] p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-sm font-semibold text-[#22201d]">{expensePaymentMethodLabel(row.method, lang)}</span>
            <span className={`whitespace-nowrap text-sm font-semibold tabular-nums ${row.left >= 0 ? 'text-[#1d7a52]' : 'text-[#c4262c]'}`}>{formatCompactCurrency(row.left, lang)}</span>
          </div>
          {[[l.moneyIn, row.income, 'bg-[#1d7a52]'], [l.spent, row.expenses, 'bg-[#ff5a00]']].map(([label, amount, barClass]) => (
            <div key={label} className="mb-1.5" title={`${label}: ${formatCurrency(amount)}`}>
              <div className="mb-0.5 flex justify-between gap-2 text-xs font-medium text-[#68655f]"><span>{label}</span><span className="whitespace-nowrap tabular-nums">{formatCompactCurrency(amount, lang)}</span></div>
              <div className="h-2 overflow-hidden rounded-full bg-[#e4e1de]">
                <div className={`h-full rounded-full ${barClass}`} style={{ width: `${(amount / max) * 100}%` }} />
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}
