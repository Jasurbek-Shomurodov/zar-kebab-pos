// Financial analysis › Overall › Month by month: what came in, what was paid
// and what was left in every month since opening, as one table that scrolls
// sideways. The math lives in buildPositionMonths (src/lib/financialPosition.js);
// this file only draws it.
import { useEffect, useRef } from 'react'
import { ArrowDownRight, CircleEllipsis, HandCoins, Home, Landmark, Scale, Users, Wallet, WalletCards, Zap } from 'lucide-react'
import { Shimmer } from '../PageShimmer'
import { formatCurrency } from '../../lib/formatCurrency'
import { formatMonthYear } from '../../lib/dateFormat'
import { IconChip } from './analysisPrimitives'

// A minus sign the report font draws, and "—" for a figure that did not load.
function signed(value) {
  if (value == null) return '—'
  return value < 0 ? `– ${formatCurrency(Math.abs(value))}` : formatCurrency(value)
}

// Month by month: one column per month since opening, oldest first, with the
// row names pinned on the left. It opens scrolled to the newest month. The
// figures come from buildPositionMonths; nothing is calculated here.
const MONTH_ROWS = [
  { key: 'income', label: 'posMonthsIncome', icon: WalletCards, chip: 'green' },
  { key: 'investor', label: 'posMonthsInvestor', icon: HandCoins, chip: 'purple' },
  { key: 'spent', label: 'posMonthsSpent', icon: ArrowDownRight, chip: 'orange', minus: true },
  { key: 'salaries', label: 'posMonthsSalaries', icon: Users, chip: 'blue', part: true, minus: true },
  { key: 'rent', label: 'posMonthsRent', icon: Home, chip: 'purple', part: true, minus: true },
  { key: 'utilities', label: 'posMonthsUtilities', icon: Zap, chip: 'amber', part: true, minus: true },
  { key: 'otherSpent', label: 'posMonthsOther', icon: CircleEllipsis, chip: 'gray', part: true, minus: true },
  { key: 'net', label: 'posMonthsNet', icon: Scale, chip: 'green', total: true, signed: true },
  { key: 'ownerSettled', label: 'posMonthsOwner', icon: Landmark, chip: 'gray', signed: true },
  { key: 'cashEnd', label: 'posMonthsCash', icon: Wallet, chip: 'green', signed: true, state: true },
  { key: 'salaryOwed', label: 'posMonthsSalaryOwed', icon: Users, chip: 'blue', owed: true, state: true },
]

function monthCell(row, value) {
  if (value == null) return { text: '—', tone: 'text-[#68655f]' }
  if (!value) return { text: '0', tone: 'text-[#68655f]' }
  if (row.signed) return { text: signed(value), tone: value < 0 ? 'text-[#c4262c]' : row.total && value > 0 ? 'text-[#1d7a52]' : 'text-[#22201d]' }
  if (row.owed) return { text: formatCurrency(value), tone: value > 0 ? 'text-[#9a5a00]' : 'text-[#22201d]' }
  return { text: row.minus ? signed(-value) : formatCurrency(value), tone: row.part ? 'text-[#68655f]' : 'text-[#22201d]' }
}

export function PositionMonthsCard({ data, loading, l, lang }) {
  const scroller = useRef(null)
  const count = data?.months.length || 0
  // The newest month is the one looked at first, so start at the right edge.
  useEffect(() => {
    if (scroller.current) scroller.current.scrollLeft = scroller.current.scrollWidth
  }, [count])
  const pinned = 'sticky left-0 z-10 w-[15rem] min-w-[11rem] max-w-[15rem]'
  return (
    <section aria-labelledby="analysis-position-months-heading" className="ws-panel">
      <h2 id="analysis-position-months-heading" className="ws-heading">{l.posMonthsTitle}</h2>
      <p className="ws-caption mt-0.5">{l.posMonthsSub}</p>
      <div className="mt-4">
        {loading ? (
          <div role="status" aria-busy="true" className="space-y-3">
            <span className="sr-only">{l.posMonthsLoading}</span>
            {[0, 1, 2, 3, 4, 5].map(index => (
              <div key={index} className="flex items-center gap-4">
                <Shimmer className="h-5 w-44 flex-shrink-0 rounded-md" />
                {[0, 1, 2, 3].map(cell => <Shimmer key={cell} className="h-5 min-w-0 flex-1 rounded-md" />)}
              </div>
            ))}
          </div>
        ) : !data ? <p className="ws-empty">{l.posMonthsEmpty}</p> : (
          <div ref={scroller} tabIndex={0} role="group" aria-label={l.posMonthsTitle} className="overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff5a00]/40">
            <table className="w-full border-separate border-spacing-0 text-left text-sm">
              <thead className="ws-table-head">
                <tr>
                  <th scope="col" className={`${pinned} bg-[#f6f5f3] px-3 py-2 font-medium`}>{l.posItem}</th>
                  {data.months.map(month => (
                    <th key={month.key} scope="col" className="min-w-[10.5rem] whitespace-nowrap px-3 py-2 text-right font-medium">
                      <span className={`block ${month.current ? 'text-[#bf4300]' : ''}`}>{formatMonthYear(month.monthStart, lang, month.monthStart)}</span>
                      {month.current && <span className="ws-caption block font-normal">{l.posMonthsSoFar}</span>}
                    </th>
                  ))}
                  <th scope="col" className="min-w-[10.5rem] whitespace-nowrap border-l border-[#e4e1de] px-3 py-2 text-right font-medium">{l.posMonthsTotal}</th>
                </tr>
              </thead>
              <tbody>
                {MONTH_ROWS.map(row => {
                  const totalCell = monthCell(row, data.totals[row.key])
                  const rowBg = row.total ? 'bg-[#f6f5f3]' : 'bg-white'
                  return (
                    <tr key={row.key}>
                      <th scope="row" className={`${pinned} ${rowBg} border-t border-[#efece9] px-3 py-2 font-normal`}>
                        <span className={`flex items-center gap-2.5 ${row.part ? 'pl-4' : ''}`}>
                          {!row.part && <IconChip icon={row.icon} tone={row.chip} small />}
                          <span className={`min-w-0 ${row.part ? 'text-[13px] text-[#68655f]' : row.total ? 'font-semibold text-[#22201d]' : 'font-medium text-[#22201d]'}`}>{l[row.label]}</span>
                        </span>
                      </th>
                      {data.months.map(month => {
                        const cell = monthCell(row, month[row.key])
                        return <td key={month.key} className={`${rowBg} whitespace-nowrap border-t border-[#efece9] px-3 py-2 text-right tabular-nums ${row.part ? 'text-[13px]' : row.total ? 'font-semibold' : 'font-medium'} ${cell.tone}`}>{cell.text}</td>
                      })}
                      <td className={`${rowBg} whitespace-nowrap border-l border-t border-[#e4e1de] px-3 py-2 text-right font-semibold tabular-nums ${totalCell.tone}`}>
                        {totalCell.text}
                        {row.state && <span className="ws-caption block font-normal">{l.posMonthsToday}</span>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  )
}
