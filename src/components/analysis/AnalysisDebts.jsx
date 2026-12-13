// Financial analysis › Where we stand › Other debts: what the cafe still owes
// suppliers, on loans and elsewhere, with add, change and paid-off. Checks and
// totals live in src/lib/businessDebts.js; this file only draws and edits.
import { useState } from 'react'
import { Loader2, Pencil, Plus } from 'lucide-react'
import CalendarPicker from '../CalendarPicker'
import {
  DEBT_KINDS,
  MAX_DEBT_CREDITOR_LENGTH,
  MAX_DEBT_NOTE_LENGTH,
  newDebtId,
  validateDebtDraft,
} from '../../lib/businessDebts'
import { formatCurrency } from '../../lib/formatCurrency'
import { formatDateOnly } from '../../lib/dateFormat'
import { formatMoneyInput } from '../../lib/moneyInput'
import { fillText } from './analysisPrimitives'

const KIND_LABEL = { supplier: 'debtKindSupplier', loan: 'debtKindLoan', other: 'debtKindOther' }
const ERROR_LABEL = { creditor: 'debtInvalidCreditor', amount: 'debtInvalidAmount', note: 'debtInvalidNote' }
const EMPTY_DRAFT = { id: '', creditor: '', kind: 'supplier', amount: '', dueDate: '', note: '' }

function DebtForm({ initial, l, lang, onSave, onCancel }) {
  const [draft, setDraft] = useState(initial)
  const [state, setState] = useState({ status: 'idle', error: '' })
  const set = patch => { setDraft(current => ({ ...current, ...patch })); setState({ status: 'idle', error: '' }) }

  async function save(event) {
    event.preventDefault()
    const checked = validateDebtDraft(draft)
    if (checked.error) {
      setState({ status: 'error', error: l[ERROR_LABEL[checked.error]] || l.debtInvalid })
      return
    }
    setState({ status: 'saving', error: '' })
    try {
      await onSave({ ...checked.value, id: draft.id })
    } catch {
      setState({ status: 'error', error: l.debtSaveFailed })
    }
  }

  return (
    <form onSubmit={save} noValidate className="mt-3 rounded-[10px] bg-[#f6f5f3] p-4">
      <h4 className="text-sm font-semibold text-[#22201d]">{initial.creditor ? fillText(l.debtEdit, { name: initial.creditor }) : l.debtAdd}</h4>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="flex min-w-0 flex-col gap-1">
          <span className="ws-caption">{l.debtCreditor}</span>
          <input className="ws-input" value={draft.creditor} maxLength={MAX_DEBT_CREDITOR_LENGTH} autoFocus onChange={event => set({ creditor: event.target.value })} />
        </label>
        <label className="flex min-w-0 flex-col gap-1">
          <span className="ws-caption">{l.debtKind}</span>
          <select className="ws-input" value={draft.kind} onChange={event => set({ kind: event.target.value })}>
            {DEBT_KINDS.map(kind => <option key={kind} value={kind}>{l[KIND_LABEL[kind]]}</option>)}
          </select>
        </label>
        <label className="flex min-w-0 flex-col gap-1">
          <span className="ws-caption">{l.debtAmount}</span>
          <input className="ws-input tabular-nums" inputMode="numeric" value={formatMoneyInput(draft.amount)} onChange={event => set({ amount: event.target.value.replace(/\D/g, '') })} />
        </label>
        <div className="flex min-w-0 flex-col gap-1">
          <span className="ws-caption">{l.debtDue}</span>
          <CalendarPicker value={draft.dueDate} onChange={value => set({ dueDate: value || '' })} lang={lang} label={l.debtDue} clearable />
        </div>
      </div>
      <label className="mt-3 flex min-w-0 flex-col gap-1">
        <span className="ws-caption">{l.debtNote}</span>
        <textarea className="ws-input" rows={2} value={draft.note} maxLength={MAX_DEBT_NOTE_LENGTH} onChange={event => set({ note: event.target.value })} />
      </label>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="submit" disabled={state.status === 'saving'} className="ws-btn ws-btn-primary">
          {state.status === 'saving' && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
          {l.debtSave}
        </button>
        <button type="button" onClick={onCancel} disabled={state.status === 'saving'} className="ws-btn ws-btn-outline">{l.debtCancel}</button>
        {state.status === 'error' && <p role="alert" className="text-xs font-semibold text-[#c4262c]">{state.error}</p>}
      </div>
    </form>
  )
}

function DebtRow({ debt, today, l, onEdit, onClose }) {
  const [closing, setClosing] = useState({ status: 'idle' })
  const overdue = debt.dueDate && debt.dueDate < today

  async function close() {
    setClosing({ status: 'saving' })
    try {
      await onClose(debt.id)
    } catch {
      setClosing({ status: 'error' })
    }
  }

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[#efece9] py-3 last:border-b-0">
      <div className="min-w-[10rem] flex-1">
        <span className="block font-medium text-[#22201d]">{debt.creditor}</span>
        <span className="ws-caption flex flex-wrap items-center gap-x-2 gap-y-1">
          <span>{l[KIND_LABEL[debt.kind]]}</span>
          <span className="tabular-nums">{debt.dueDate ? `${l.debtDue}: ${formatDateOnly(debt.dueDate, debt.dueDate)}` : l.debtNoDue}</span>
          {overdue && <span className="ws-badge ws-tone-negative">{l.debtOverdue}</span>}
        </span>
        {debt.note && <span className="ws-caption mt-0.5 block whitespace-pre-line break-words">{debt.note}</span>}
      </div>
      <span className="whitespace-nowrap font-semibold tabular-nums text-[#c4262c]">{formatCurrency(debt.amount)}</span>
      {closing.status === 'idle' ? (
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => onEdit(debt)} className="ws-btn ws-btn-ghost ws-btn-icon ws-btn-sm" aria-label={fillText(l.debtEdit, { name: debt.creditor })}>
            <Pencil size={14} aria-hidden="true" />
          </button>
          <button type="button" onClick={() => setClosing({ status: 'asking' })} className="ws-btn ws-btn-outline ws-btn-sm">{l.debtPaidOff}</button>
        </div>
      ) : (
        <div className="flex w-full flex-wrap items-center gap-2">
          <span className="text-sm text-[#22201d]">{closing.status === 'error' ? <span role="alert" className="font-semibold text-[#c4262c]">{l.debtCloseFailed}</span> : fillText(l.debtPaidOffAsk, { name: debt.creditor })}</span>
          <button type="button" onClick={close} disabled={closing.status === 'saving'} className="ws-btn ws-btn-primary ws-btn-sm">
            {closing.status === 'saving' && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
            {l.debtPaidOffYes}
          </button>
          <button type="button" onClick={() => setClosing({ status: 'idle' })} disabled={closing.status === 'saving'} className="ws-btn ws-btn-outline ws-btn-sm">{l.debtCancel}</button>
        </div>
      )}
    </li>
  )
}

export function DebtsSection({ debts, status, today, l, lang, onSave, onClose, onRetry }) {
  // null = closed; a draft with an id = the form for that debt.
  const [draft, setDraft] = useState(null)
  const [saved, setSaved] = useState(false)

  async function save(debt) {
    await onSave(debt)
    setDraft(null)
    setSaved(true)
  }
  const open = next => { setSaved(false); setDraft(next) }

  return (
    <div className="mt-5 border-t border-[#efece9] pt-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-[#22201d]">{l.debtTitle}</h3>
          <p className="ws-caption mt-0.5 max-w-3xl">{l.debtSub}</p>
        </div>
        {status === 'ready' && debts?.canEdit && !draft && (
          <button type="button" onClick={() => open({ ...EMPTY_DRAFT, id: newDebtId() })} className="ws-btn ws-btn-outline ws-btn-sm">
            <Plus size={14} aria-hidden="true" />{l.debtAdd}
          </button>
        )}
      </div>

      {status === 'missing' && <p className="ws-caption mt-3">{l.debtMissing}</p>}
      {status === 'error' && (
        <div role="alert" className="ws-notice ws-tone-negative mt-3 flex flex-wrap items-center justify-between gap-3">
          <span>{l.debtLoadFailed}</span>
          <button type="button" onClick={onRetry} className="ws-btn ws-btn-outline ws-btn-sm">{l.debtRetry}</button>
        </div>
      )}
      {status === 'ready' && debts && (
        <>
          {debts.debts.length === 0 && !draft && <p className="ws-caption mt-3">{l.debtEmpty}</p>}
          {debts.debts.length > 0 && (
            <>
              <ul className="mt-2">
                {debts.debts.map(debt => (
                  <DebtRow key={debt.id} debt={debt} today={today} l={l} onEdit={row => open({ ...row, amount: String(row.amount) })} onClose={onClose} />
                ))}
              </ul>
              <p className="mt-2 flex flex-wrap items-baseline justify-between gap-2 text-sm font-semibold text-[#22201d]">
                <span>{l.debtTotal}</span>
                <span className="whitespace-nowrap tabular-nums text-[#c4262c]">{formatCurrency(debts.total)}</span>
              </p>
            </>
          )}
          {saved && !draft && <p role="status" className="mt-2 text-xs font-semibold text-[#1d7a52]">{l.debtSaved}</p>}
          {draft && <DebtForm key={draft.id} initial={draft} l={l} lang={lang} onSave={save} onCancel={() => setDraft(null)} />}
        </>
      )}
    </div>
  )
}
