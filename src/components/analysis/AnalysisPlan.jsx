// Financial analysis › Plan and actual: one month's planned spending per
// category against what is paid, as a table or a chart. The math lives in
// src/lib/expensePlan.js; this file only draws it and edits plans.
import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, ChevronRight, HandCoins, Hourglass, Loader2, Pencil, Target } from 'lucide-react'
import { Shimmer } from '../PageShimmer'
import { buildPlanInvestorSupport, buildPlanProgress, parsePlannedAmount, PLAN_EDITABLE_CATEGORIES } from '../../lib/expensePlan'
import { formatCurrency } from '../../lib/formatCurrency'
import { formatMonthYear } from '../../lib/dateFormat'
import { formatMoneyInput } from '../../lib/moneyInput'
import { HelpButton, IconChip, Segmented, categoryVisual, fillText, formatPct } from './analysisPrimitives'
import { PlanInvestorDialog, PlanRowDialog } from './AnalysisPlanDetail'

// Rows without a pencil keep its slot, so the planned amounts line up in one column.
const EDIT_SLOT = 'inline-block w-[34px] flex-shrink-0 [@media(pointer:coarse)]:w-11'
const SOURCE_LABEL = { payroll: 'planFromPayroll', settings: 'planFromSettings', plan: 'planOwn' }

function amountOrDash(value) {
  return value == null ? '—' : formatCurrency(value)
}

function UsedBar({ row }) {
  if (row.usedPct == null) return <span className="ws-caption">—</span>
  const over = row.overBy > 0
  return (
    <div className="flex min-w-[7rem] items-center gap-2">
      <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-[#efece9]" aria-hidden="true">
        <div className={`h-full rounded-full ${over ? 'bg-[#c4262c]' : 'bg-[#1d7a52]'}`} style={{ width: `${Math.max(0, Math.min(100, row.usedPct))}%` }} />
      </div>
      <span className={`whitespace-nowrap text-xs font-semibold tabular-nums ${over ? 'text-[#c4262c]' : 'text-[#22201d]'}`}>{row.usedPctLabel}</span>
    </div>
  )
}

function LeftCell({ row, l }) {
  if (row.planned == null) return <span className="ws-caption whitespace-nowrap">{l.planNoPlan}</span>
  if (row.overBy > 0) return <span className="whitespace-nowrap font-semibold tabular-nums text-[#c4262c]">{fillText(l.planOverBy, { amount: formatCurrency(row.overBy) })}</span>
  return <span className={`whitespace-nowrap font-semibold tabular-nums ${row.remaining > 0 ? 'text-[#9a5a00]' : 'text-[#1d7a52]'}`}>{formatCurrency(row.remaining)}</span>
}

function PlanTable({ plan, l, lang, categoryName, sourceNote, canEdit, onEdit, onOpenSettings, onOpenRow }) {
  const withLabels = row => ({ ...row, usedPctLabel: formatPct(row.usedPct, lang) })
  const total = withLabels({ ...plan.totals, planned: plan.totals.planned || null, usedPct: plan.totals.usedPct })
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[680px] text-left text-sm">
        <thead className="ws-table-head">
          <tr>
            <th scope="col" className="px-3 py-2 font-medium">{l.planCategory}</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">{l.planPlanned}</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">{l.planPaid}</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">{l.planLeft}</th>
            <th scope="col" className="px-3 py-2 font-medium">{l.planUsed}</th>
          </tr>
        </thead>
        <tbody>
          {plan.rows.map(row => (
            <tr key={row.key} className="ws-row cursor-pointer hover:bg-[#f6f5f3]" onClick={() => onOpenRow(row.key)}>
              <th scope="row" className="px-3 py-2.5 font-normal">
                <span className="flex items-center gap-3">
                <IconChip {...categoryVisual(row.key)} />
                <span className="min-w-0">
                {/* The row opens the popup on click; this button is the same action for keyboard and screen readers. */}
                <button type="button" onClick={event => { event.stopPropagation(); onOpenRow(row.key) }} aria-haspopup="dialog" title={l.planOpen} className="inline-flex max-w-full items-center gap-1 text-left font-semibold text-[#22201d] hover:underline">
                  <span className="truncate">{categoryName(row.key)}</span>
                  <ChevronRight size={14} className="flex-shrink-0 text-[#68655f]" aria-hidden="true" />
                </button>
                <span className="ws-caption block">
                  {row.source === 'settings' && onOpenSettings
                    ? <button type="button" onClick={event => { event.stopPropagation(); onOpenSettings() }} className="underline decoration-dotted underline-offset-2 hover:text-[#22201d]">{l.planFromSettings}</button>
                    : sourceNote(row)}
                </span>
                </span>
                </span>
              </th>
              <td className="px-3 py-2.5 text-right">
                <span className="inline-flex items-center justify-end gap-1.5">
                  <span className={`whitespace-nowrap tabular-nums ${row.planned == null ? 'text-[#68655f]' : 'font-semibold text-[#22201d]'}`}>{amountOrDash(row.planned)}</span>
                  {canEdit && (row.editable ? (
                    <button type="button" onClick={event => { event.stopPropagation(); onEdit(row.key) }} aria-label={`${l.planEdit}: ${categoryName(row.key)}`} title={l.planEdit} className="ws-btn ws-btn-ghost ws-btn-sm ws-btn-icon flex-shrink-0">
                      <Pencil size={14} aria-hidden="true" />
                    </button>
                  ) : <span className={EDIT_SLOT} aria-hidden="true" />)}
                </span>
              </td>
              <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums text-[#22201d]">{formatCurrency(row.actual)}</td>
              <td className="px-3 py-2.5 text-right"><LeftCell row={row} l={l} /></td>
              <td className="px-3 py-2.5"><UsedBar row={withLabels(row)} /></td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t border-[#e4e1de]">
            <th scope="row" className="px-3 py-3 font-semibold text-[#22201d]">{l.planTotal}</th>
            <td className="px-3 py-3 text-right">
              <span className="inline-flex items-center justify-end gap-1.5">
                <span className="whitespace-nowrap font-semibold tabular-nums text-[#22201d]">{amountOrDash(total.planned)}</span>
                {canEdit && <span className={EDIT_SLOT} aria-hidden="true" />}
              </span>
            </td>
            <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums text-[#22201d]">{formatCurrency(total.actual)}</td>
            <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums text-[#22201d]">{total.planned == null ? '—' : formatCurrency(total.remaining)}</td>
            <td className="px-3 py-3"><UsedBar row={{ ...total, overBy: 0 }} /></td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

// Chart view: one horizontal bar per category, paid against its plan. Spending
// without a plan has nothing to be measured against, so it is listed apart,
// sized against the largest of those rows. Every row opens the same popup.
function ProgressRow({ row, name, right, sub, subTone, pct, tone, onOpen, openLabel }) {
  return (
    <li>
      <button type="button" onClick={() => onOpen(row.key)} aria-haspopup="dialog" title={openLabel} className="block w-full rounded-lg px-2 py-2.5 text-left hover:bg-[#f6f5f3]">
        <span className="flex items-center justify-between gap-3">
          <span className="inline-flex min-w-0 items-center gap-2 text-sm font-semibold text-[#22201d]">
            <IconChip {...categoryVisual(row.key)} small />
            <span className="truncate">{name}</span>
            <ChevronRight size={14} className="flex-shrink-0 text-[#68655f]" aria-hidden="true" />
          </span>
          <span className="whitespace-nowrap text-right text-[13px] font-semibold tabular-nums text-[#22201d]">{right}</span>
        </span>
        <span className="mt-1.5 block h-2.5 overflow-hidden rounded-full bg-[#efece9]" aria-hidden="true">
          <span className={`block h-full rounded-full ${tone}`} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
        </span>
        {sub && <span className={`mt-1 block text-xs font-medium tabular-nums ${subTone}`}>{sub}</span>}
      </button>
    </li>
  )
}

function PlanChart({ plan, l, lang, categoryName, onOpenRow }) {
  const progress = buildPlanProgress(plan.rows)
  return (
    <div className="space-y-5" aria-label={l.planChartLabel}>
      {progress.planned.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold text-[#22201d]">{l.planChartPlanned}</h3>
          <ul className="mt-1">
            {progress.planned.map(row => {
              const over = row.overBy > 0
              return (
                <ProgressRow
                  key={row.key}
                  row={row}
                  name={categoryName(row.key)}
                  right={fillText(l.planChartOf, { paid: formatCurrency(row.actual), plan: formatCurrency(row.planned) })}
                  pct={row.usedPct}
                  tone={over ? 'bg-[#c4262c]' : 'bg-[#1d7a52]'}
                  sub={`${formatPct(row.usedPct, lang)} · ${over
                    ? fillText(l.planOverBy, { amount: formatCurrency(row.overBy) })
                    : `${l.planLeft}: ${formatCurrency(row.remaining)}`}`}
                  subTone={over ? 'text-[#c4262c]' : row.remaining > 0 ? 'text-[#9a5a00]' : 'text-[#1d7a52]'}
                  onOpen={onOpenRow}
                  openLabel={l.planOpen}
                />
              )
            })}
          </ul>
        </div>
      )}
      {progress.unplanned.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold text-[#22201d]">{l.planChartUnplanned}</h3>
          <p className="ws-caption mt-0.5 tabular-nums">{fillText(l.planChartUnplannedSub, { amount: formatCurrency(progress.unplannedTotal) })}</p>
          <ul className="mt-1">
            {progress.unplanned.map(row => (
              <ProgressRow
                key={row.key}
                row={row}
                name={categoryName(row.key)}
                right={formatCurrency(row.actual)}
                pct={row.sharePct}
                tone="bg-[#8a857d]"
                onOpen={onOpenRow}
                openLabel={l.planOpen}
              />
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

function PlanEditor({ plan, plans, l, lang, categoryName, category, onCategory, onSave, inputRef }) {
  const current = plans?.byCategory?.[category] || 0
  const [value, setValue] = useState(current ? String(current) : '')
  const [state, setState] = useState({ status: 'idle', error: '' })
  useEffect(() => { setValue(current ? String(current) : '') }, [category, current])
  useEffect(() => { setState({ status: 'idle', error: '' }) }, [category])
  const parsed = parsePlannedAmount(value)
  const changed = parsed != null && parsed !== current
  const month = formatMonthYear(plan.monthStart, lang, plan.monthStart)

  async function save(event) {
    event.preventDefault()
    if (parsed == null) {
      setState({ status: 'error', error: l.planInvalid })
      return
    }
    if (state.status === 'saving') return
    setState({ status: 'saving', error: '' })
    try {
      await onSave(category, parsed)
      setState({ status: 'saved', error: '' })
    } catch {
      setState({ status: 'error', error: l.planSaveFailed })
    }
  }

  return (
    <form onSubmit={save} noValidate className="mt-5 border-t border-[#efece9] pt-4">
      <h4 className="text-sm font-semibold text-[#22201d]">{l.planEditorTitle}</h4>
      <p className="ws-caption mt-0.5">{fillText(l.planEditorHint, { month })}</p>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="flex min-w-[12rem] flex-1 flex-col gap-1 sm:max-w-xs">
          <span className="ws-caption">{l.planEditorCategory}</span>
          <select className="ws-input" value={category} onChange={event => onCategory(event.target.value)}>
            {PLAN_EDITABLE_CATEGORIES.map(key => <option key={key} value={key}>{categoryName(key)}</option>)}
          </select>
        </label>
        <label className="flex min-w-[12rem] flex-1 flex-col gap-1 sm:max-w-xs">
          <span className="ws-caption">{l.planAmount}</span>
          <input
            ref={inputRef}
            className="ws-input tabular-nums"
            inputMode="numeric"
            value={formatMoneyInput(value)}
            placeholder={l.planNoPlan}
            aria-invalid={parsed == null}
            onChange={event => { setValue(event.target.value.replace(/\D/g, '')); setState({ status: 'idle', error: '' }) }}
          />
        </label>
        {/* While saving the button stays at full strength with a spinner and "Saving…", so the wait is visible. */}
        <button
          type="submit"
          disabled={!changed && state.status !== 'saving'}
          aria-busy={state.status === 'saving' || undefined}
          className={`ws-btn ws-btn-primary ${state.status === 'saving' ? 'pointer-events-none' : ''}`}
        >
          {state.status === 'saving' && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
          {state.status === 'saving' ? l.planSaving : l.planSave}
        </button>
      </div>
      {state.status === 'error' && <p role="alert" className="mt-1.5 text-xs font-semibold text-[#c4262c]">{state.error}</p>}
      {state.status === 'saved' && <p role="status" className="mt-1.5 text-xs font-semibold text-[#1d7a52]">{l.planSaved}</p>}
    </form>
  )
}

// Same boxes as the loaded card: three figures, then table rows.
function PlanShimmer({ label }) {
  return (
    <div role="status" aria-busy="true">
      <span className="sr-only">{label}</span>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] gap-3">
        {[0, 1, 2].map(index => <Shimmer key={index} className="h-[74px] rounded-[10px]" />)}
      </div>
      <div className="mt-5 space-y-3">
        {[0, 1, 2, 3, 4].map(index => (
          <div key={index} className="flex items-center gap-4">
            <Shimmer className="h-5 w-40 max-w-[40%] rounded-md" />
            <Shimmer className="h-5 min-w-0 flex-1 rounded-md" />
            <Shimmer className="h-5 w-24 rounded-md" />
          </div>
        ))}
      </div>
    </div>
  )
}

export function PlanVsActualCard({
  plan,
  status,
  plans,
  plansStatus,
  monthStart,
  view,
  onView,
  l,
  lang,
  categoryName,
  onSave,
  onRetry,
  onOpenSettings,
  today,
  salaryProfiles,
  expenses,
  onOpenHistory,
  onOpenInvestorHistory,
}) {
  const [category, setCategory] = useState('products_bazaar')
  // Investor help received in this month: shown beside the plan, opens its own popup.
  const [investorOpen, setInvestorOpen] = useState(false)
  const investor = useMemo(() => (expenses ? buildPlanInvestorSupport({ monthStart, today, expenses }) : null), [monthStart, today, expenses])
  // The row whose popup is open: employees for Salaries, payments for the rest.
  const [openKey, setOpenKey] = useState('')
  const openRow = plan?.rows.find(row => row.key === openKey) || null
  const inputRef = useRef(null)
  const month = formatMonthYear(monthStart, lang, monthStart)
  const canEdit = plansStatus === 'ready' && plans?.canEdit === true
  const totals = plan?.totals

  function editRow(key) {
    setCategory(key)
    // Focus after the editor shows the picked category's amount.
    requestAnimationFrame(() => { inputRef.current?.focus(); inputRef.current?.select() })
  }

  function sourceNote(row) {
    if (row.source === 'plan' && row.planned == null) return ''
    const text = l[SOURCE_LABEL[row.source]] || ''
    const since = row.source === 'plan' ? plans?.since?.[row.key] : ''
    return since && since < monthStart ? `${text} · ${fillText(l.planSince, { month: formatMonthYear(since, lang, since) })}` : text
  }

  const tiles = totals ? [
    { key: 'planned', icon: Target, chip: 'blue', label: l.planPlanned, value: totals.planned > 0 ? formatCurrency(totals.planned) : '—', sub: totals.planned > 0 ? fillText(l.planUsedOf, { pct: formatPct(totals.usedPct, lang) }) : l.planNothingPlanned },
    { key: 'paid', icon: CheckCircle2, chip: 'green', label: l.planPaid, value: formatCurrency(totals.actual), sub: totals.unplanned > 0 ? fillText(l.planUnplanned, { amount: formatCurrency(totals.unplanned) }) : '' },
    { key: 'left', icon: Hourglass, chip: 'amber', label: l.planLeft, value: totals.planned > 0 ? formatCurrency(totals.remaining) : '—', sub: '', tone: totals.remaining > 0 ? 'text-[#9a5a00]' : 'text-[#1d7a52]' },
    ...(totals.overBy > 0 ? [{ key: 'over', icon: AlertTriangle, chip: 'red', label: l.planOver, value: formatCurrency(totals.overBy), sub: l.planOverSub, tone: 'text-[#c4262c]' }] : []),
    ...(investor ? [{
      key: 'investor',
      icon: HandCoins,
      chip: 'purple',
      label: l.planInvestorTile,
      value: formatCurrency(investor.total),
      sub: investor.entries.length ? fillText(l.planInvestorCount, { count: investor.entries.length }) : l.planInvestorNone,
      onOpen: investor.entries.length ? () => setInvestorOpen(true) : null,
    }] : []),
  ] : []

  return (
    <section aria-labelledby="analysis-plan-heading" className="ws-panel">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1">
            <h2 id="analysis-plan-heading" className="ws-heading">{l.planTitle}</h2>
            <HelpButton topic="plan" title={l.planTitle} />
          </div>
          <p className="ws-caption mt-0.5">{fillText(l.planSub, { month })}</p>
        </div>
        <Segmented
          label={l.planViewLabel}
          value={view}
          onChange={onView}
          options={[{ value: 'table', label: l.planViewTable }, { value: 'chart', label: l.planViewChart }]}
        />
      </div>

      <div className="mt-4">
        {status === 'error' ? (
          <div role="alert" className="ws-notice ws-tone-negative flex flex-wrap items-center justify-between gap-3">
            <span>{l.planLoadFailed}</span>
            <button type="button" onClick={onRetry} className="ws-btn ws-btn-outline ws-btn-sm">{l.planRetry}</button>
          </div>
        ) : status !== 'ready' || !plan || plansStatus === 'loading' ? (
          <PlanShimmer label={l.planLoading} />
        ) : (
          <>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] gap-3">
              {tiles.map(tile => {
                const Box = tile.onOpen ? 'button' : 'div'
                return (
                  <Box key={tile.key} {...(tile.onOpen ? { type: 'button', onClick: tile.onOpen, 'aria-haspopup': 'dialog', title: l.planOpen } : {})} className={`flex min-w-0 items-start justify-between gap-3 rounded-[10px] bg-[#f6f5f3] px-4 py-3 text-left ${tile.onOpen ? 'hover:bg-[#efece9]' : ''}`}>
                    <span className="min-w-0">
                      <span className="ws-caption flex items-center gap-1"><span className="truncate">{tile.label}</span>{tile.onOpen && <ChevronRight size={13} className="flex-shrink-0" aria-hidden="true" />}</span>
                      <span className={`mt-1 block whitespace-nowrap text-lg font-semibold leading-tight tracking-[-.01em] tabular-nums ${tile.tone || 'text-[#22201d]'}`}>{tile.value}</span>
                      {tile.sub && <span className="ws-caption mt-1 block leading-snug tabular-nums">{tile.sub}</span>}
                    </span>
                    <IconChip icon={tile.icon} tone={tile.chip} />
                  </Box>
                )
              })}
            </div>

            <div className="mt-5">
              {view === 'chart'
                ? <PlanChart plan={plan} l={l} lang={lang} categoryName={categoryName} onOpenRow={setOpenKey} />
                : <PlanTable plan={plan} l={l} lang={lang} categoryName={categoryName} sourceNote={sourceNote} canEdit={canEdit} onEdit={editRow} onOpenSettings={onOpenSettings} onOpenRow={setOpenKey} />}
            </div>

            {plan.salaryPaidBeyondMonth > 0 && (
              <p className="ws-caption mt-3">{fillText(l.planSalaryOutside, { amount: formatCurrency(plan.salaryPaidBeyondMonth) })}</p>
            )}

            {plansStatus === 'missing' && <p className="ws-caption mt-4">{l.planMigration}</p>}
            {plansStatus === 'error' && (
              <div role="alert" className="ws-notice ws-tone-negative mt-4 flex flex-wrap items-center justify-between gap-3">
                <span>{l.planTargetsFailed}</span>
                <button type="button" onClick={onRetry} className="ws-btn ws-btn-outline ws-btn-sm">{l.planRetry}</button>
              </div>
            )}
            {plansStatus === 'ready' && (canEdit
              ? <PlanEditor plan={plan} plans={plans} l={l} lang={lang} categoryName={categoryName} category={category} onCategory={setCategory} onSave={onSave} inputRef={inputRef} />
              : <p className="ws-caption mt-4">{l.planClosedMonth}</p>)}
          </>
        )}
      </div>

      {openRow && status === 'ready' && (
        <PlanRowDialog
          row={openRow}
          monthStart={monthStart}
          today={today}
          salaryProfiles={salaryProfiles}
          expenses={expenses}
          l={l}
          lang={lang}
          categoryName={categoryName}
          onOpenHistory={onOpenHistory}
          onClose={() => setOpenKey('')}
        />
      )}
      {investorOpen && status === 'ready' && (
        <PlanInvestorDialog
          monthStart={monthStart}
          today={today}
          expenses={expenses}
          l={l}
          lang={lang}
          onOpenHistory={onOpenInvestorHistory}
          onClose={() => setInvestorOpen(false)}
        />
      )}
    </section>
  )
}
