// Financial analysis › Plan and actual: the popup behind a row. Salaries opens
// into employees (planned, paid, left, with a paid bar each); every other row
// opens into the month's payments. The math lives in src/lib/expensePlan.js.
import { useMemo, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import WorkspaceDialog from '../WorkspaceDialog'
import { SALARY_GROUP_CATEGORY } from '../../lib/accountingAnalysis'
import { buildPlanCategoryPayments, buildSalaryPlanPeople } from '../../lib/expensePlan'
import { expenseDescriptionLabel, expensePaymentMethodLabel } from '../../lib/expenses'
import { formatCurrency } from '../../lib/formatCurrency'
import { formatLongDate, formatMonthYear } from '../../lib/dateFormat'
import { Segmented, fillText, formatPct } from './analysisPrimitives'

const STATUS_TONE = { paid: 'text-[#1d7a52]', partial: 'text-[#9a5a00]', unpaid: 'text-[#c4262c]' }
const STATUS_LABEL = { paid: 'planDetailStatusPaid', partial: 'planDetailStatusPartial', unpaid: 'planDetailStatusUnpaid' }
const BAR_TONE = { paid: 'bg-[#1d7a52]', partial: 'bg-[#c98a1b]', unpaid: 'bg-[#c4262c]' }

function Tiles({ row, l }) {
  const tiles = [
    [l.planPlanned, row.planned == null ? '—' : formatCurrency(row.planned), 'text-[#22201d]'],
    [l.planPaid, formatCurrency(row.actual), 'text-[#22201d]'],
    row.overBy > 0
      ? [l.planOver, formatCurrency(row.overBy), 'text-[#c4262c]']
      : [l.planLeft, row.planned == null ? '—' : formatCurrency(row.remaining), row.remaining > 0 ? 'text-[#9a5a00]' : 'text-[#1d7a52]'],
  ]
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-2 sm:gap-3">
      {tiles.map(([label, value, tone]) => (
        <div key={label} className="min-w-0 rounded-[10px] bg-[#f6f5f3] px-4 py-3">
          <span className="ws-caption block truncate">{label}</span>
          <span className={`mt-1 block whitespace-nowrap text-base font-semibold tabular-nums sm:text-lg ${tone}`}>{value}</span>
        </div>
      ))}
    </div>
  )
}

function PaidBar({ pct, status, label }) {
  return (
    <div className="flex min-w-[7rem] items-center gap-2">
      <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-[#efece9]" aria-hidden="true">
        <div className={`h-full rounded-full ${BAR_TONE[status]}`} style={{ width: `${Math.max(0, Math.min(100, pct || 0))}%` }} />
      </div>
      <span className="w-12 whitespace-nowrap text-right text-xs font-semibold tabular-nums text-[#22201d]">{label}</span>
    </div>
  )
}

function SalaryPeople({ detail, l, lang }) {
  const [filter, setFilter] = useState('all')
  const people = detail.people.filter(person => (
    filter === 'all' || (filter === 'paid' ? person.status === 'paid' : person.status !== 'paid')
  ))
  if (!detail.people.length) return <p className="py-6 text-center text-sm font-medium text-[#68655f]">{l.planDetailNoPeople}</p>
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="ws-caption tabular-nums">{fillText(l.planDetailCounts, detail.counts)}</p>
        <Segmented
          label={l.planDetailEmployee}
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: l.planDetailAll },
            { value: 'unpaid', label: l.planDetailNotPaid },
            { value: 'paid', label: l.planDetailPaidFull },
          ]}
        />
      </div>
      {!people.length ? (
        <p className="py-6 text-center text-sm font-medium text-[#68655f]">{l.planDetailNoneInFilter}</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="ws-table-head">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">{l.planDetailEmployee}</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">{l.planPlanned}</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">{l.planPaid}</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">{l.planLeft}</th>
                <th scope="col" className="px-3 py-2 font-medium">{l.planDetailPaidPct}</th>
              </tr>
            </thead>
            <tbody>
              {people.map(person => (
                <tr key={person.id} className="ws-row">
                  <th scope="row" className="px-3 py-2.5 font-normal">
                    <span className="block font-semibold text-[#22201d]">{person.name || '—'}</span>
                    <span className={`block text-xs font-medium ${STATUS_TONE[person.status]}`}>{l[STATUS_LABEL[person.status]]}</span>
                  </th>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-[#22201d]">{formatCurrency(person.planned)}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums text-[#22201d]">{formatCurrency(person.paid)}</td>
                  <td className={`whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums ${person.remaining > 0 ? 'text-[#9a5a00]' : 'text-[#1d7a52]'}`}>{formatCurrency(person.remaining)}</td>
                  <td className="px-3 py-2.5"><PaidBar pct={person.paidPct} status={person.status} label={formatPct(person.paidPct, lang)} /></td>
                </tr>
              ))}
            </tbody>
            {filter === 'all' && (
              <tfoot>
                <tr className="border-t border-[#e4e1de]">
                  <th scope="row" className="px-3 py-3 font-semibold text-[#22201d]">{l.planTotal}</th>
                  <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums text-[#22201d]">{formatCurrency(detail.totals.planned)}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums text-[#22201d]">{formatCurrency(detail.totals.paid)}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums text-[#22201d]">{formatCurrency(detail.totals.remaining)}</td>
                  <td className="px-3 py-3" />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
    </div>
  )
}

function Payments({ payments, heading, emptyText, lang }) {
  const max = Math.max(...payments.map(row => row.amount), 1)
  return (
    <div>
      <h3 className="text-sm font-semibold text-[#22201d]">{heading}</h3>
      {!payments.length ? (
        <p className="py-6 text-center text-sm font-medium text-[#68655f]">{emptyText}</p>
      ) : (
        <ol className="mt-2 divide-y divide-[#efece9]">
          {payments.map(row => {
            const details = [row.vendor, expenseDescriptionLabel(row.description, lang)].filter(Boolean).join(' · ')
            return (
              <li key={row.id} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-2 py-2.5">
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-semibold text-[#22201d]">{formatLongDate(row.date, lang, row.date)}</span>
                  <span className="block truncate text-xs text-[#68655f]">{[details, expensePaymentMethodLabel(row.method, lang)].filter(Boolean).join(' · ')}</span>
                </span>
                <span className="whitespace-nowrap text-right text-[13px] font-semibold tabular-nums text-[#22201d]">{formatCurrency(row.amount)}</span>
                <span className="col-span-2 h-1 overflow-hidden rounded-full bg-[#efece9]" aria-hidden="true"><span className="block h-full rounded-full bg-[#1d7a52]" style={{ width: `${(row.amount / max) * 100}%` }} /></span>
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}

export function PlanRowDialog({ row, monthStart, today, salaryProfiles, expenses, l, lang, categoryName, onOpenHistory, onClose }) {
  const isSalary = row.key === SALARY_GROUP_CATEGORY
  const salary = useMemo(() => (isSalary ? buildSalaryPlanPeople({ monthStart, today, salaryProfiles, expenses }) : null), [isSalary, monthStart, today, salaryProfiles, expenses])
  const payments = useMemo(() => buildPlanCategoryPayments({ monthStart, today, expenses, category: row.key }), [monthStart, today, expenses, row.key])
  const month = formatMonthYear(monthStart, lang, monthStart)

  return (
    <WorkspaceDialog
      title={categoryName(row.key)}
      description={fillText(l.planDetailSub, { month })}
      onClose={onClose}
      closeLabel={l.close}
      size="xl"
      bodyClassName="space-y-5"
      footer={!isSalary && onOpenHistory ? (
        <button type="button" onClick={() => onOpenHistory(row.key)} className="ws-btn ws-btn-outline">
          <ExternalLink size={14} aria-hidden="true" />{l.planDetailOpenHistory}
        </button>
      ) : null}
    >
      <Tiles row={row} l={l} />
      {isSalary && <SalaryPeople detail={salary} l={l} lang={lang} />}
      {isSalary && salary.recordedSalary > 0 && (
        <p className="ws-caption">{fillText(l.planDetailRecorded, { amount: formatCurrency(salary.recordedSalary) })}</p>
      )}
      {(!isSalary || payments.length > 0) && (
        <Payments payments={payments} heading={l.planDetailPayments} emptyText={l.planDetailNoPayments} lang={lang} />
      )}
    </WorkspaceDialog>
  )
}
