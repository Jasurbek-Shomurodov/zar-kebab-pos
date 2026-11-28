// Financial analysis: growth, records, investor support, break-even and unit economics.
import { HandCoins } from 'lucide-react'
import { Shimmer } from '../PageShimmer'
import { formatCompactCurrency, formatCurrency } from '../../lib/formatCurrency'
import { formatLongDate, formatMonthYear } from '../../lib/dateFormat'
import { RollingText } from '../RollingNumber'
import {
  HelpButton,
  formatPct,
  ChartCard,
  fillText,
  trendTone,
  signedPct,
  GrowthTile,
  StatCell,
} from './analysisPrimitives'
import { TrendChart } from './AnalysisMoneyFlow'

function RecordsCard({ overview, l, lang }) {
  const { best, bestTenDay, latest, latestOfBestPct } = overview
  return (
    <ChartCard title={l.recordsTitle} help="records" description={l.recordsSub}>
      <dl className="space-y-3">
        {best && (
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-sm font-semibold text-[#22201d]">{l.bestMonth}<span className="block text-xs font-normal text-[#68655f]">{formatMonthYear(best.monthStart, lang, best.monthStart)}</span></dt>
            <dd className="text-right text-sm font-semibold tabular-nums text-[#22201d]">{formatCompactCurrency(best.averageDailyIncome, lang)}<span className="block text-xs font-normal text-[#68655f]">{l.avgPerDay}</span></dd>
          </div>
        )}
        {bestTenDay && (
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-sm font-semibold text-[#22201d]">{l.bestTenDay}<span className="block text-xs font-normal text-[#68655f]">{formatLongDate(bestTenDay.weekStart, lang, bestTenDay.weekStart, { includeYear: false })} — {formatLongDate(bestTenDay.weekEnd, lang, bestTenDay.weekEnd)}</span></dt>
            <dd className="text-right text-sm font-semibold tabular-nums text-[#22201d]">{formatCompactCurrency(bestTenDay.averageDailyIncome, lang)}<span className="block text-xs font-normal text-[#68655f]">{l.avgPerDay}</span></dd>
          </div>
        )}
        {latest && latestOfBestPct != null && best && latest.monthStart !== best.monthStart && (
          <div>
            <div className="mb-1 flex justify-between text-xs font-semibold text-[#68655f]">
              <span>{formatMonthYear(latest.monthStart, lang, latest.monthStart)}</span>
              <span className="tabular-nums">{fillText(l.ofRecord, { pct: formatPct(latestOfBestPct, lang) })}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-[#efece9]"><div className="h-full rounded-full bg-[#1d7a52]" style={{ width: `${Math.min(100, latestOfBestPct)}%` }} /></div>
          </div>
        )}
        {latest && best && latest.monthStart === best.monthStart && <p className="ws-badge ws-tone-positive">{l.newRecord}</p>}
      </dl>
    </ChartCard>
  )
}

function InvestorSupportBars({ months, l, lang }) {
  const max = Math.max(...months.map(row => row.amount), 0)
  return (
    <div className="min-w-0">
      <p className="ws-caption mb-2">{l.supportByMonth}</p>
      <div className="overflow-x-auto"><div className="flex h-32 items-end gap-1" role="list">
        {months.map(row => {
          const name = formatMonthYear(row.key, lang, row.key)
          return (
            <div key={row.key} role="listitem" className="relative flex h-full min-w-[60px] flex-1 flex-col items-center justify-end gap-1" title={`${name}: ${formatCurrency(row.amount)}`}>
              {row.amount > 0 && <span className="whitespace-nowrap text-xs font-semibold tabular-nums text-[#2a78d6]">{formatCompactCurrency(row.amount, lang)}</span>}
              <div className={`w-full max-w-[28px] rounded-t-md ${row.amount > 0 ? 'bg-[#2a78d6]' : 'bg-[#efece9]'}`} style={{ height: row.amount > 0 && max > 0 ? `${Math.max(6, (row.amount / max) * 80)}%` : '3px' }} />
              <span className="text-xs text-[#68655f]">{name.slice(0, 3)}</span>
              <span className="sr-only">{formatCurrency(row.amount)}</span>
            </div>
          )
        })}
      </div></div>
    </div>
  )
}

// Investor support first on Overall: what was put in, how much the cafe has
// paid back, when the money came and how much of the spending it carried.
export function InvestorSupportPanel({ investor, payback, status, l, lang }) {
  let body
  if (status === 'loading') {
    body = (
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="space-y-3"><Shimmer className="h-4 w-40" /><Shimmer className="h-9 w-64" /><Shimmer className="h-2.5 w-full" /><Shimmer className="h-10 w-full" /></div>
        <Shimmer className="h-32 w-full rounded-xl" />
      </div>
    )
  } else if (status === 'missing') body = <p className="ws-caption">{l.migrationNeeded}</p>
  else if (status === 'error') body = <p className="ws-caption">{l.growthFailed}</p>
  else if (!investor) body = <p className="ws-caption">{l.noInvestment}</p>
  else {
    const note = !payback ? '' : payback.monthsLeft === 0 ? l.paidOff
      : payback.monthsLeft == null ? l.noPace
        : fillText(l.monthsLeft, { n: payback.monthsLeft })
    const n = investor.monthCount
    body = (
      <>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <div className="min-w-0 space-y-3">
            <div>
              <p className="ws-caption">{investor.firstMonth ? fillText(l.investedSince, { month: formatMonthYear(investor.firstMonth, lang, investor.firstMonth) }) : l.investedTotal}</p>
              <p className="mt-1 whitespace-nowrap text-[clamp(24px,2.6vw,38px)] font-semibold leading-tight tracking-[-.02em] tabular-nums text-[#2a78d6]"><RollingText text={formatCurrency(investor.invested)} /></p>
            </div>
            {payback && (
              <>
                <div>
                  <div className="mb-1 flex justify-between gap-2 text-xs font-semibold text-[#68655f]">
                    <span>{formatPct(payback.paidBackPct, lang)} {l.paidBack}</span>
                    <span className="tabular-nums">{l.stillToRecover}: {formatCompactCurrency(payback.remaining, lang)}</span>
                  </div>
                  <div className="h-2.5 overflow-hidden rounded-full bg-[#efece9]"><div className="h-full rounded-full bg-[#1d7a52]" style={{ width: `${payback.paidBackPct}%` }} /></div>
                </div>
                <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <StatCell help="generated" label={l.generated} value={formatCompactCurrency(payback.generated, lang)} tone={payback.generated < 0 ? 'text-[#c4262c]' : 'text-[#1d7a52]'} />
                  <StatCell label={l.stillToRecover} value={formatCompactCurrency(payback.remaining, lang)} />
                  {payback.monthlyPace != null && <StatCell help="pace" label={l.pace} value={formatCompactCurrency(payback.monthlyPace, lang)} tone={payback.monthlyPace < 0 ? 'text-[#c4262c]' : 'text-[#1d7a52]'} />}
                </dl>
                <p className="ws-caption">{note}</p>
              </>
            )}
          </div>
          <InvestorSupportBars months={investor.months} l={l} lang={lang} />
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-[#efece9] pt-4 md:grid-cols-3 xl:grid-cols-6">
          <StatCell label={l.thisMonthSupport} value={investor.thisMonth > 0 ? formatCompactCurrency(investor.thisMonth, lang) : l.noneLabel} />
          <StatCell label={fillText(l.recentSupport, { n })} value={formatCompactCurrency(investor.recentTotal, lang)} sub={`${l.supportedMonths}: ${investor.supportedMonthCount} ${fillText(l.ofMonths, { n })}`} />
          <StatCell label={l.lastSupport} value={investor.last ? formatCompactCurrency(investor.last.amount, lang) : '—'} sub={investor.last ? formatMonthYear(investor.last.key, lang, investor.last.key) : ''} />
          <StatCell label={l.averagePerMonth} value={investor.averagePerSupportedMonth == null ? '—' : formatCompactCurrency(investor.averagePerSupportedMonth, lang)} sub={investor.largest ? `${l.largestSupport}: ${formatMonthYear(investor.largest.key, lang, investor.largest.key)}` : ''} />
          <StatCell help="shareOfSpending" label={l.shareOfSpending} value={formatPct(investor.shareOfSpendingPct, lang)} sub={fillText(l.shareOfSpendingSub, { n })} />
          <StatCell
            label={l.shortfallTitle}
            help="shortfall"
            value={formatCompactCurrency(investor.shortfall, lang)}
            tone={investor.shortfall > 0 ? 'text-[#c4262c]' : 'text-[#1d7a52]'}
            sub={investor.shortfall > 0 ? fillText(l.shortfallCovered, { pct: formatPct(investor.shortfallCoveredPct, lang) }) : l.noShortfall}
          />
        </dl>
      </>
    )
  }
  return (
    <section aria-labelledby="analysis-investor-heading" className="ws-panel border-l-4 border-l-[#2a78d6]">
      <div className="mb-4 flex items-start gap-3">
        <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-[#e8f0fb] text-[#2a78d6]"><HandCoins size={17} aria-hidden="true" /></span>
        <div>
          <h3 id="analysis-investor-heading" className="ws-heading flex items-center gap-1">{l.investorTitle}<HelpButton topic="investor" title={l.investorTitle} /></h3>
          <p className="ws-caption mt-0.5">{l.investorSub}</p>
        </div>
      </div>
      {body}
    </section>
  )
}

function PeriodTotalsCard({ totals, l, lang }) {
  const n = totals.monthCount
  const month = row => formatMonthYear(row.key, lang, row.key)
  return (
    <ChartCard title={fillText(l.totalsTitle, { n })} help="totals" description={l.totalsSub}>
      <dl className="grid grid-cols-2 gap-4 md:grid-cols-3">
        <StatCell label={l.cafeIncome} value={formatCompactCurrency(totals.cafeIncome, lang)} sub={`${l.orders}: ${formatCompactCurrency(totals.orderCount, lang)} · ${l.avgCheck}: ${totals.averageCheck == null ? '—' : formatCompactCurrency(totals.averageCheck, lang)}`} />
        <StatCell label={l.grossProfit} value={formatCompactCurrency(totals.grossProfit, lang)} sub={fillText(l.marginOf, { pct: formatPct(totals.grossMarginPct, lang) })} />
        <StatCell label={l.spent} value={formatCompactCurrency(totals.spent, lang)} tone="text-[#bf4300]" sub={`${l.avgMonthlySpend}: ${formatCompactCurrency(totals.averageMonthlySpent, lang)}`} />
        <StatCell label={l.resultLabel} value={formatCompactCurrency(totals.left, lang)} tone={trendTone(totals.left)} sub={fillText(l.marginOf, { pct: formatPct(totals.leftMarginPct, lang) })} />
        <StatCell label={l.salaries} value={formatCompactCurrency(totals.salaries, lang)} sub={`${l.salaryShare}: ${formatPct(totals.salaryShareOfSpendingPct, lang)}`} />
        <StatCell
          label={l.profitableMonths}
          value={`${totals.profitableMonths} / ${totals.completedMonths}`}
          sub={totals.bestMonth && totals.worstMonth ? `${l.bestResult}: ${month(totals.bestMonth)} · ${l.worstResult}: ${month(totals.worstMonth)}` : ''}
        />
      </dl>
    </ChartCard>
  )
}

function BreakEvenCard({ summary, l, lang }) {
  if (!summary) return <ChartCard title={l.breakEven} description={l.breakEvenSub} help="breakEven"><p className="ws-caption">{l.noTarget}</p></ChartCard>
  const reached = summary.dailyGap <= 0
  return (
    <ChartCard title={l.breakEven} description={l.breakEvenSub} help="breakEven">
      <div className="space-y-3">
        <p className={`text-[clamp(20px,1.7vw,24px)] font-semibold leading-tight tracking-[-.02em] tabular-nums ${reached ? 'text-[#1d7a52]' : 'text-[#c4262c]'}`}>{fillText(l.ofTarget, { pct: formatPct(summary.coveragePct, lang) })}</p>
        <div className="h-2.5 overflow-hidden rounded-full bg-[#efece9]"><div className={`h-full rounded-full ${reached ? 'bg-[#1d7a52]' : 'bg-[#ff5a00]'}`} style={{ width: `${Math.min(100, summary.coveragePct || 0)}%` }} /></div>
        <dl className="grid grid-cols-3 gap-3">
          <StatCell label={l.avgPerDay} value={formatCompactCurrency(summary.latestDaily, lang)} sub={formatMonthYear(summary.latestMonth, lang, summary.latestMonth)} />
          <StatCell label={l.targetPerDay} value={formatCompactCurrency(summary.target, lang)} />
          <StatCell label={l.monthsAboveTarget} value={`${summary.monthsAbove} / ${summary.completedMonths}`} />
        </dl>
        <p className="ws-caption">{fillText(reached ? l.abovePerDay : l.shortPerDay, { amount: formatCompactCurrency(Math.abs(summary.dailyGap), lang) })}</p>
      </div>
    </ChartCard>
  )
}

// Every month as one statement line, newest first, with a total row. Investor
// support sits in its own column so it never reads as income.
function MonthlyStatementTable({ rows, totals, l, lang }) {
  const ordered = [...rows].reverse()
  const cell = 'py-2 px-3 text-right tabular-nums whitespace-nowrap'
  const columns = [l.cafeIncome, l.otherIncome, l.costOfSold, l.grossProfit, l.spent, l.salaries, l.resultLabel, l.grossMargin, l.investorSupport]
  const line = row => [
    [formatCompactCurrency(row.cafeIncome, lang)],
    [formatCompactCurrency(row.otherIncome, lang)],
    [formatCompactCurrency(row.salesCost, lang)],
    [formatCompactCurrency(row.grossProfit, lang)],
    [formatCompactCurrency(row.spent, lang), 'text-[#bf4300]'],
    [formatCompactCurrency(row.salaries, lang)],
    [formatCompactCurrency(row.left, lang), `font-semibold ${trendTone(row.left)}`],
    [formatPct(row.grossMarginPct, lang)],
    [row.investorSupport > 0 ? formatCompactCurrency(row.investorSupport, lang) : '—', row.investorSupport > 0 ? 'font-semibold text-[#2a78d6]' : 'text-[#68655f]'],
  ]
  return (
    <ChartCard title={l.statementTitle} help="statement" description={l.statementSub}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] border-collapse text-[13px]">
          <thead>
            <tr className="border-b border-[#e4e1de] text-xs text-[#68655f]">
              <th scope="col" className="py-2 px-3 text-left font-semibold">{l.trendPeriod}</th>
              {columns.map(label => <th key={label} scope="col" className="py-2 px-3 text-right font-semibold">{label}</th>)}
            </tr>
          </thead>
          <tbody>
            {ordered.map(row => (
              <tr key={row.key} className="border-b border-[#efece9] text-[#22201d]">
                <th scope="row" className="py-2 px-3 text-left font-semibold whitespace-nowrap">
                  {formatMonthYear(row.key, lang, row.key)}
                  {row.days < daysInMonth(row.dateFrom) && <span className="ml-1 text-xs font-normal text-[#68655f]">({l.soFar})</span>}
                </th>
                {line(row).map(([value, tone], column) => <td key={column} className={`${cell} ${tone || ''}`}>{value}</td>)}
              </tr>
            ))}
          </tbody>
          {totals && (
            <tfoot>
              <tr className="border-t-2 border-[#e4e1de] font-semibold text-[#22201d]">
                <th scope="row" className="py-2 px-3 text-left">{l.total}</th>
                {line(totals).map(([value, tone], column) => <td key={column} className={`${cell} ${tone || ''}`}>{value}</td>)}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </ChartCard>
  )
}

// Actual owner profit from closed months (frozen at close), with finished
// months still waiting to be closed listed so nothing reads as final early.
export function OwnerProfitCard({ overview, status, l, lang, onOpen }) {
  const open = <button type="button" onClick={onOpen} className="ws-btn ws-btn-outline ws-btn-sm">{l.openOwnerProfit}</button>
  let body
  if (status === 'loading') body = <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]"><div className="space-y-3"><Shimmer className="h-4 w-32" /><Shimmer className="h-8 w-48" /><Shimmer className="h-10 w-full" /></div><Shimmer className="h-28 w-full rounded-xl" /></div>
  else if (status === 'error') body = <p className="ws-caption">{l.ownerProfitFailed}</p>
  else if (!overview || !overview.count) {
    body = (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="ws-caption">{overview?.pending?.length ? fillText(l.ownerProfitNoneClosed, { n: overview.pending.length }) : l.empty}</p>
        {open}
      </div>
    )
  } else {
    const max = Math.max(...overview.months.map(row => Math.abs(row.ownerProfit)), 1)
    body = (
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <div className="min-w-0 space-y-3">
          <div>
            <p className="ws-caption">{fillText(l.ownerProfitTotal, { n: overview.count })}</p>
            <p className={`mt-1 whitespace-nowrap text-[clamp(26px,2.4vw,34px)] font-semibold leading-tight tracking-[-.02em] tabular-nums ${trendTone(overview.total)}`}><RollingText text={formatCurrency(overview.total)} /></p>
          </div>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <StatCell label={l.avgPerMonthShort} value={formatCompactCurrency(overview.average, lang)} tone={trendTone(overview.average)} sub={fillText(l.marginOf, { pct: formatPct(overview.marginPct, lang) })} />
            <StatCell label={l.profitableMonths} value={`${overview.profitableCount} / ${overview.count}`} />
            {overview.best && <StatCell label={l.bestResult} value={formatCompactCurrency(overview.best.ownerProfit, lang)} sub={formatMonthYear(overview.best.monthStart, lang, overview.best.monthStart)} />}
          </dl>
          {overview.pending.length > 0 && <p className="ws-notice text-xs">{fillText(l.ownerProfitPending, { months: overview.pending.map(month => formatMonthYear(month, lang, month)).join(', ') })}</p>}
          {open}
        </div>
        <div>
          <p className="ws-caption mb-2">{l.ownerProfitByMonth}</p>
          <ul className="space-y-2">
            {[...overview.months].reverse().map(row => (
              <li key={row.key} className="grid grid-cols-[96px_minmax(0,1fr)_72px] items-center gap-3 text-xs">
                <span className="truncate font-semibold text-[#22201d]">{formatMonthYear(row.monthStart, lang, row.monthStart)}</span>
                <span className="h-2.5 overflow-hidden rounded-full bg-[#efece9]"><span className={`block h-full rounded-full ${row.ownerProfit >= 0 ? 'bg-[#1d7a52]' : 'bg-[#c4262c]'}`} style={{ width: `${Math.max(2, (Math.abs(row.ownerProfit) / max) * 100)}%` }} /></span>
                <span className={`text-right font-semibold tabular-nums ${trendTone(row.ownerProfit)}`}>{formatCompactCurrency(row.ownerProfit, lang)}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    )
  }
  return <ChartCard title={l.ownerProfitTitle} description={l.ownerProfitSub} help="ownerProfit">{body}</ChartCard>
}

function daysInMonth(monthStart) {
  const [year, month] = monthStart.split('-').map(Number)
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

function UnitEconomicsTable({ months, profitRows, l, lang }) {
  const marginByMonth = Object.fromEntries((profitRows || []).map(row => [row.dateFrom, row.grossMarginPct]))
  const rows = [...months].reverse()
  const cell = 'whitespace-nowrap py-2 px-3 text-right tabular-nums'
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[420px] border-collapse text-[13px]">
        <thead>
          <tr className="border-b border-[#e4e1de] text-xs text-[#68655f]">
            <th scope="col" className="py-2 px-3 text-left font-semibold">{l.trendPeriod}</th>
            <th scope="col" className="py-2 px-3 text-right font-semibold">{l.ordersPerDay}</th>
            <th scope="col" className="py-2 px-3 text-right font-semibold">{l.avgCheck}</th>
            {profitRows && <th scope="col" className="py-2 px-3 text-right font-semibold">{l.grossMargin}</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => {
            const before = rows[index + 1]
            const direction = (now, then) => (now == null || then == null ? 0 : Math.sign(now - then))
            const arrow = value => (value > 0 ? ' ↑' : value < 0 ? ' ↓' : '')
            const ordersMove = direction(row.ordersPerDay, before?.ordersPerDay)
            const checkMove = direction(row.averageCheck, before?.averageCheck)
            const margin = marginByMonth[row.monthStart] ?? null
            const marginMove = direction(margin, before ? marginByMonth[before.monthStart] ?? null : null)
            return (
              <tr key={row.monthStart} className="border-b border-[#efece9] text-[#22201d]">
                <th scope="row" className="py-2 px-3 text-left font-semibold">{formatMonthYear(row.monthStart, lang, row.monthStart)}</th>
                <td className={`${cell} ${trendTone(ordersMove)}`}>{row.ordersPerDay}{arrow(ordersMove)}</td>
                <td className={`${cell} ${trendTone(checkMove)}`}>{row.averageCheck == null ? '—' : formatCompactCurrency(row.averageCheck, lang)}{arrow(checkMove)}</td>
                {profitRows && <td className={`${cell} ${trendTone(marginMove)}`}>{formatPct(margin, lang)}{arrow(marginMove)}</td>}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

// The investor band: headline growth, 12 months of sales per day, records,
// payback, profit by month and what drives growth. Sales come from immutable
// monthly snapshots; cash rows come from migration 229.
export function GrowthSection({ growth, overview, profitRows, periodTotals, breakEven, l, lang, onRetry }) {
  if (growth.status === 'loading' && !overview) {
    return (
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" role="status" aria-label={l.loading}>
        {[0, 1, 2, 3].map(index => <div key={index} className="ws-panel space-y-3"><Shimmer className="h-3 w-24" /><Shimmer className="h-7 w-40" /><Shimmer className="h-8 w-full" /></div>)}
      </div>
    )
  }
  if (growth.status === 'error' || !overview) {
    return (
      <div className="ws-notice flex flex-wrap items-center justify-between gap-3">
        <span>{growth.status === 'error' ? l.growthFailed : l.empty}</span>
        {growth.status === 'error' && <button type="button" onClick={onRetry} className="ws-btn ws-btn-outline ws-btn-sm">{l.retry}</button>}
      </div>
    )
  }
  const { latest, previous, threeAgo, months } = overview
  const latestName = latest ? formatMonthYear(latest.monthStart, lang, latest.monthStart) : ''
  const averages = months.map(row => row.averageDailyIncome)
  const cashflowStatus = growth.cashflowStatus
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <GrowthTile
          lang={lang}
          label={l.avgSalesPerDay}
          help="avgSalesPerDay"
          value={latest ? formatCurrency(latest.averageDailyIncome) : '—'}
          valueTone={trendTone(overview.vsPreviousPct)}
          change={overview.vsPreviousPct}
          changeLabel={previous ? fillText(l.vsMonth, { month: formatMonthYear(previous.monthStart, lang, previous.monthStart) }) : l.vsPrevious}
          sub={overview.latestIsCurrent ? `${latestName} · ${latest.dayCount} ${l.days}` : latestName}
          spark={averages}
          sparkTone={overview.vsPreviousPct < 0 ? 'negative' : 'positive'}
        />
        <GrowthTile
          lang={lang}
          label={l.threeMonthGrowth}
          help="threeMonthGrowth"
          value={signedPct(overview.vsThreeAgoPct, lang)}
          valueTone={trendTone(overview.vsThreeAgoPct)}
          sub={threeAgo ? fillText(l.vsMonth, { month: formatMonthYear(threeAgo.monthStart, lang, threeAgo.monthStart) }) : ''}
          spark={averages.slice(-4)}
          sparkTone={overview.vsThreeAgoPct < 0 ? 'negative' : 'positive'}
        />
        <GrowthTile
          lang={lang}
          label={l.monthlyGrowth}
          help="monthlyGrowth"
          value={overview.monthlyGrowthPct == null ? '—' : `${signedPct(overview.monthlyGrowthPct, lang)} ${l.perMonth}`}
          valueTone={trendTone(overview.monthlyGrowthPct)}
          sub={overview.monthlyGrowthPct == null ? '' : fillText(l.overMonths, { n: overview.monthlyGrowthSpan })}
          spark={months.filter(row => row.isFinalized).map(row => row.averageDailyIncome)}
          sparkTone={overview.monthlyGrowthPct < 0 ? 'negative' : 'positive'}
        />
        <GrowthTile
          lang={lang}
          label={l.ordersPerDay}
          help="ordersPerDay"
          value={latest ? String(latest.ordersPerDay) : '—'}
          valueTone={trendTone(overview.ordersPerDayChangePct)}
          change={overview.ordersPerDayChangePct}
          changeLabel={previous ? fillText(l.vsMonth, { month: formatMonthYear(previous.monthStart, lang, previous.monthStart) }) : l.vsPrevious}
          sub={latest?.averageCheck != null ? (
            <>{l.avgCheck}: {formatCompactCurrency(latest.averageCheck, lang)} <span className={`font-semibold ${trendTone(overview.averageCheckChangePct)}`}>({signedPct(overview.averageCheckChangePct, lang)})</span></>
          ) : ''}
          spark={months.map(row => row.ordersPerDay)}
          sparkTone={overview.ordersPerDayChangePct < 0 ? 'negative' : 'positive'}
        />
      </div>

      {cashflowStatus === 'ready' && periodTotals && <PeriodTotalsCard totals={periodTotals} l={l} lang={lang} />}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <RecordsCard overview={overview} l={l} lang={lang} />
        <BreakEvenCard summary={breakEven} l={l} lang={lang} />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <ChartCard title={l.profitTitle} help="profit" description={l.profitSub}>
          {cashflowStatus === 'ready'
            ? <TrendChart rows={profitRows} styleKey="totals" interval="month" breakEvenFor={null} l={l} lang={lang} />
            : cashflowStatus === 'loading'
              ? <Shimmer className="h-40 w-full rounded-xl" />
              : <p className="ws-caption py-6">{cashflowStatus === 'missing' ? l.migrationNeeded : l.growthFailed}</p>}
        </ChartCard>
        <ChartCard title={l.unitTitle} help="unit" description={l.unitSub}>
          <UnitEconomicsTable months={months} profitRows={cashflowStatus === 'ready' ? profitRows : null} l={l} lang={lang} />
        </ChartCard>
      </div>

      {cashflowStatus === 'ready' && profitRows.length > 0 && <MonthlyStatementTable rows={profitRows} totals={periodTotals} l={l} lang={lang} />}
    </div>
  )
}
