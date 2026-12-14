// Financial analysis › Plan and actual: the popup behind a row. Salaries opens
// into employees (planned, paid, left, with a paid bar each); every other row
// opens into the month's payments. The math lives in src/lib/expensePlan.js.
import { Fragment, useId, useMemo, useState } from 'react'
import { ExternalLink, HelpCircle } from 'lucide-react'
import WorkspaceDialog from '../WorkspaceDialog'
import { SALARY_GROUP_CATEGORY } from '../../lib/accountingAnalysis'
import { buildPlanCategoryPayments, buildPlanInvestorSupport, buildSalaryPlanPeople } from '../../lib/expensePlan'
import { expenseDescriptionLabel, expensePaymentMethodLabel } from '../../lib/expenses'
import { formatCurrency } from '../../lib/formatCurrency'
import { formatLongDate, formatMonthYear } from '../../lib/dateFormat'
import { Segmented, fillText, formatPct } from './analysisPrimitives'

const STATUS_TONE = { paid: 'text-[#1d7a52]', partial: 'text-[#9a5a00]', unpaid: 'text-[#c4262c]', none: 'text-[#68655f]' }
const STATUS_LABEL = { paid: 'planDetailStatusPaid', partial: 'planDetailStatusPartial', unpaid: 'planDetailStatusUnpaid', none: 'planDetailStatusNone' }
const BAR_TONE = { paid: 'bg-[#1d7a52]', partial: 'bg-[#c98a1b]', unpaid: 'bg-[#c4262c]', none: 'bg-[#efece9]' }
// A balance: owed is amber, settled is green, paid ahead (below zero) is muted.
const balanceTone = amount => (amount > 0 ? 'text-[#9a5a00]' : amount < 0 ? 'text-[#68655f]' : 'text-[#1d7a52]')

function Tiles({ row, l, salary = null }) {
  const tiles = [
    [l.planPlanned, row.planned == null ? '—' : formatCurrency(row.planned), 'text-[#22201d]'],
    [l.planPaid, formatCurrency(row.actual), 'text-[#22201d]'],
    row.overBy > 0
      ? [l.planOver, formatCurrency(row.overBy), 'text-[#c4262c]']
      : [salary ? l.planMonthLeft : l.planLeft, row.planned == null ? '—' : formatCurrency(row.remaining), row.remaining > 0 ? 'text-[#9a5a00]' : 'text-[#1d7a52]'],
    // Salaries only: everything owed to staff at the period's end, earlier months included.
    salary && [l.planStaffDebt, formatCurrency(salary.totals.debt), balanceTone(salary.totals.debt)],
  ].filter(Boolean)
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

// A column heading with a question mark: hovering, focusing or tapping the
// mark shows what the column means. The text is always in the page for screen readers.
function HeadCell({ label, help, align = 'left', edge = false }) {
  const id = useId()
  return (
    <th scope="col" className={`whitespace-nowrap px-3 py-2 font-medium ${align === 'right' ? 'text-right' : ''}`}>
      <span className={`group relative inline-flex items-center gap-1 ${align === 'right' ? 'justify-end' : ''}`}>
        {label}
        <button
          type="button"
          aria-label={label}
          aria-describedby={id}
          className="relative inline-flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full text-[#68655f] after:absolute after:-inset-2 after:content-[''] hover:text-[#22201d] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#cc4a00]"
        >
          <HelpCircle size={14} aria-hidden="true" />
        </button>
        <span
          id={id}
          role="tooltip"
          className={`pointer-events-none invisible absolute top-full z-20 mt-1.5 w-64 whitespace-normal rounded-[10px] bg-[#22201d] px-3 py-2 text-left text-xs font-medium leading-snug text-white opacity-0 shadow-lg transition-opacity duration-150 group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100 ${edge || align === 'right' ? 'right-0' : 'left-0'}`}
        >
          {help}
        </span>
      </span>
    </th>
  )
}

function PaidBar({ pct, status, label }) {
  return (
    <div className="flex min-w-[7rem] items-center gap-2">
      <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-[#efece9]" aria-hidden="true">
        <div className={`h-full rounded-full ${BAR_TONE[status]}`} style={{ width: `${Math.max(0, Math.min(100, pct || 0))}%` }} />
      </div>
      <span className="w-11 whitespace-nowrap text-right text-xs font-semibold tabular-nums text-[#22201d]">{label}</span>
    </div>
  )
}

// Why "to pay" differs from the monthly salary: absent days, bonuses, fines.
function changes(person, l) {
  return [
    person.absenceCut > 0 && fillText(l.planDetailAbsent, { days: person.absentDays, amount: formatCurrency(person.absenceCut) }),
    person.bonuses > 0 && fillText(l.planDetailBonus, { amount: formatCurrency(person.bonuses) }),
    person.fines > 0 && fillText(l.planDetailFine, { amount: formatCurrency(person.fines) }),
    person.extraOlder > 0 && fillText(l.planDetailExtraOlder, { amount: formatCurrency(person.extraOlder) }),
    person.extraAhead > 0 && fillText(l.planDetailExtraAhead, { amount: formatCurrency(person.extraAhead) }),
  ].filter(Boolean).join(' · ')
}

function SalaryPeople({ detail, l, lang }) {
  const [filter, setFilter] = useState('all')
  const people = detail.people.filter(person => (
    filter === 'all' || (filter === 'paid' ? person.status === 'paid' : person.status !== 'paid')
  ))
  if (!detail.people.length) return <p className="py-6 text-center text-sm font-medium text-[#68655f]">{l.planDetailNoPeople}</p>
  return (
    <div>
      <p className="ws-caption">{l.planDetailFormula} {l.planDetailPaidRule} {l.planDetailBalanceRule}</p>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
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
        <div className="mt-3 overflow-x-auto xl:overflow-visible">
          <table className="w-full min-w-[1040px] text-left text-sm">
            {/* Pinned while the list scrolls (from xl up, where the table needs no sideways scroll). */}
            <thead className="ws-table-head xl:sticky xl:top-[-16px] xl:z-10">
              <tr>
                <HeadCell label={l.planDetailEmployee} help={l.planHelpEmployee} />
                <HeadCell label={l.planDetailSalary} help={l.planHelpSalary} align="right" />
                <HeadCell label={l.planDetailEarlier} help={l.planHelpEarlier} align="right" />
                <HeadCell label={l.planDetailToPay} help={l.planHelpToPay} align="right" />
                <HeadCell label={l.planPaid} help={l.planHelpPaid} align="right" />
                <HeadCell label={l.planMonthLeft} help={l.planHelpMonthLeft} align="right" />
                <HeadCell label={l.planDetailBalance} help={l.planHelpBalance} align="right" />
                <HeadCell label={l.planDetailPaidPct} help={l.planHelpPaidPct} edge />
              </tr>
            </thead>
            <tbody>
              {people.map(person => {
                const why = changes(person, l)
                return (
                  <Fragment key={person.id}>
                    <tr className={why ? '' : 'ws-row'}>
                      <th scope="row" className={`px-3 pt-2.5 font-normal ${why ? 'pb-0.5' : 'pb-2.5'}`}>
                        <span className="block whitespace-nowrap font-semibold text-[#22201d]">{person.name || '—'}</span>
                        <span className={`block whitespace-nowrap text-xs font-medium ${STATUS_TONE[person.status]}`}>{l[STATUS_LABEL[person.status]]}</span>
                      </th>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-[#68655f]">{formatCurrency(person.salary)}</td>
                      <td className={`whitespace-nowrap px-3 py-2.5 text-right tabular-nums ${person.balanceBefore > 0 ? 'text-[#22201d]' : 'text-[#68655f]'}`}>{formatCurrency(person.balanceBefore)}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums text-[#22201d]">{formatCurrency(person.planned)}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums text-[#22201d]">{formatCurrency(person.paid)}</td>
                      <td className={`whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums ${person.remaining > 0 ? 'text-[#9a5a00]' : 'text-[#1d7a52]'}`}>{formatCurrency(person.remaining)}</td>
                      <td className={`whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums ${balanceTone(person.balanceEnd)}`}>{formatCurrency(person.balanceEnd)}</td>
                      <td className="px-3 py-2.5"><PaidBar pct={person.paidPct} status={person.status} label={formatPct(person.paidPct, lang)} /></td>
                    </tr>
                    {/* Why "to pay" is not the monthly salary, on its own line under the row. */}
                    {why && (
                      <tr className="ws-row">
                        <td colSpan={8} className="ws-caption px-3 pb-2.5 pt-0 tabular-nums">{why}</td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
            {filter === 'all' && (
              <tfoot>
                <tr className="border-t border-[#e4e1de]">
                  <th scope="row" className="px-3 py-3 font-semibold text-[#22201d]">{l.planTotal}</th>
                  <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-[#68655f]">{formatCurrency(detail.totals.salary)}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-[#68655f]">{formatCurrency(detail.totals.balanceBefore)}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums text-[#22201d]">{formatCurrency(detail.totals.planned)}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums text-[#22201d]">{formatCurrency(detail.totals.paid)}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums text-[#22201d]">{formatCurrency(detail.totals.remaining)}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums text-[#22201d]">{formatCurrency(detail.totals.balanceEnd)}</td>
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
              <li key={row.id} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-3 py-2.5">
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
      size={isSalary ? '3xl' : 'xl'}
      bodyClassName="space-y-5"
      footer={!isSalary && onOpenHistory ? (
        <button type="button" onClick={() => onOpenHistory(row.key)} className="ws-btn ws-btn-outline">
          <ExternalLink size={14} aria-hidden="true" />{l.planDetailOpenHistory}
        </button>
      ) : null}
    >
      <Tiles row={row} l={l} salary={salary} />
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

// Investor help received in the month: every entry with its date and amount.
export function PlanInvestorDialog({ monthStart, today, expenses, l, lang, onOpenHistory, onClose }) {
  const support = useMemo(() => buildPlanInvestorSupport({ monthStart, today, expenses }), [monthStart, today, expenses])
  const month = formatMonthYear(monthStart, lang, monthStart)
  return (
    <WorkspaceDialog
      title={l.investorSupport}
      description={fillText(l.planInvestorSub, { month })}
      onClose={onClose}
      closeLabel={l.close}
      size="lg"
      bodyClassName="space-y-5"
      footer={onOpenHistory ? (
        <button type="button" onClick={onOpenHistory} className="ws-btn ws-btn-outline">
          <ExternalLink size={14} aria-hidden="true" />{l.planDetailOpenHistory}
        </button>
      ) : null}
    >
      <div className="rounded-[10px] bg-[#f6f5f3] px-4 py-3">
        <span className="ws-caption block">{l.planInvestorTotal}</span>
        <span className="mt-1 block whitespace-nowrap text-lg font-semibold tabular-nums text-[#22201d]">{formatCurrency(support.total)}</span>
      </div>
      <Payments payments={support.entries} heading={l.planInvestorEntries} emptyText={l.planInvestorNone} lang={lang} />
    </WorkspaceDialog>
  )
}
