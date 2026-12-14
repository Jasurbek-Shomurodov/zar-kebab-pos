import React, { useCallback, useEffect, useState } from 'react'
import { Check, ChevronRight, Loader2 } from 'lucide-react'
import { Shimmer } from './PageShimmer'
import { expenseCategoryLabel, todayExpenseDate } from '../lib/expenses'
import { formatMoneyInput } from '../lib/moneyInput'
import { formatMonthYear } from '../lib/dateFormat'
import {
  PLAN_EDITABLE_CATEGORIES,
  isMissingExpensePlansRpc,
  loadExpensePlans,
  parsePlannedAmount,
  planMonthStart,
  saveExpensePlan,
} from '../lib/expensePlan'

// Settings → Planned expenses: the monthly plan of each spending category
// (migration 300), the same amounts Financial analysis compares with what was
// paid. Rent and utilities sit above this card, in the page's own settings.
const L = {
  uz: {
    title: 'Xarajat turlari bo‘yicha oylik reja',
    sub: '{month} oyidan boshlab, siz o‘zgartirmaguningizcha amal qiladi. Rejani olib tashlash uchun maydonni bo‘sh qoldiring.',
    noPlan: 'Reja yo‘q', save: 'Saqlash', saving: 'Saqlanmoqda…', saved: 'Saqlandi',
    invalid: 'Summani raqamlar bilan kiriting.',
    saveFailed: 'Saqlab bo‘lmadi. Internetni tekshirib, qayta urinib ko‘ring.',
    loadFailed: 'Rejalarni yuklab bo‘lmadi.', retry: 'Qayta urinish',
    unavailable: 'Avval 300-migratsiyani qo‘llang.',
    readOnly: 'Rejalarni o‘zgartirish uchun Buxgalteriya va Moliyaviy tahlil ruxsati kerak.',
    salaries: 'Maoshlar rejasi xodimlar stavkasi, kelmagan kunlar, bonus va jarimalardan hisoblanadi, shuning uchun bu yerda kiritilmaydi.',
    open: 'Reja va haqiqatni ochish',
  },
  ru: {
    title: 'Месячный план по видам расходов',
    sub: 'Действует с {month}, пока вы его не измените. Чтобы убрать план, оставьте поле пустым.',
    noPlan: 'Нет плана', save: 'Сохранить', saving: 'Сохраняется…', saved: 'Сохранено',
    invalid: 'Введите сумму цифрами.',
    saveFailed: 'Не удалось сохранить. Проверьте интернет и попробуйте ещё раз.',
    loadFailed: 'Не удалось загрузить планы.', retry: 'Повторить',
    unavailable: 'Сначала примените миграцию 300.',
    readOnly: 'Чтобы менять планы, нужен доступ к Бухгалтерии и Финансовому анализу.',
    salaries: 'План по зарплатам считается из ставок сотрудников, пропусков, бонусов и штрафов, поэтому здесь он не вводится.',
    open: 'Открыть План и факт',
  },
  en: {
    title: 'Monthly plan by spending category',
    sub: 'Applies from {month} until you change it. Leave a field empty to remove its plan.',
    noPlan: 'No plan', save: 'Save', saving: 'Saving…', saved: 'Saved',
    invalid: 'Enter the amount in digits.',
    saveFailed: 'Could not save. Check the connection and try again.',
    loadFailed: 'Could not load the plans.', retry: 'Try again',
    unavailable: 'Apply migration 300 first.',
    readOnly: 'Changing plans needs Accounting and Financial analysis access.',
    salaries: 'The salary plan comes from employee rates, absences, bonuses and fines, so it is not entered here.',
    open: 'Open Plan and actual',
  },
}

function PlanRow({ category, current, canEdit, lang, l, onSave }) {
  const [value, setValue] = useState(current ? String(current) : '')
  // idle | saving | saved | invalid | failed: codes only, so a language switch re-labels them.
  const [status, setStatus] = useState('idle')
  useEffect(() => { setValue(current ? String(current) : '') }, [current])
  const parsed = parsePlannedAmount(value)
  const changed = parsed != null && parsed !== current
  const name = expenseCategoryLabel(category, lang)

  async function save(event) {
    event.preventDefault()
    if (status === 'saving') return
    if (parsed == null) {
      setStatus('invalid')
      return
    }
    setStatus('saving')
    try {
      await onSave(category, parsed)
      setStatus('saved')
    } catch {
      setStatus('failed')
    }
  }

  return (
    <form onSubmit={save} noValidate className="ws-row flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 sm:px-5">
      <label htmlFor={`plan-${category}`} className="min-w-0 flex-1 basis-full text-sm font-semibold text-[#22201d] sm:basis-0">{name}</label>
      <div className="flex w-full items-center gap-2 sm:w-auto">
        <div className="relative min-w-0 flex-1 sm:flex-none">
          <input
            id={`plan-${category}`}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={formatMoneyInput(value)}
            placeholder={l.noPlan}
            disabled={!canEdit}
            aria-invalid={parsed == null || undefined}
            onChange={event => { setValue(event.target.value.replace(/\D/g, '')); setStatus('idle') }}
            className="ws-input !w-full !pr-12 text-right font-medium tabular-nums sm:!w-[220px]"
          />
          <span aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium text-[#68655f]">UZS</span>
        </div>
        {canEdit && (
          // While saving the button keeps its full colour with a spinner and "Saving…", so the wait is visible.
          <button
            type="submit"
            disabled={!changed && status !== 'saving'}
            aria-busy={status === 'saving' || undefined}
            className={`ws-btn ws-btn-primary min-w-[7.5rem] flex-shrink-0 ${status === 'saving' ? 'pointer-events-none' : ''} ${status === 'saved' && !changed ? '!bg-[#1d7a52] !opacity-100' : ''}`}
          >
            {status === 'saving'
              ? <Loader2 size={16} className="animate-spin" aria-hidden="true" />
              : status === 'saved' && !changed ? <Check size={16} aria-hidden="true" /> : null}
            {status === 'saving' ? l.saving : status === 'saved' && !changed ? l.saved : l.save}
          </button>
        )}
      </div>
      {(status === 'invalid' || status === 'failed') && (
        <p role="alert" className="basis-full text-right text-xs font-semibold text-[#c4262c]">{status === 'invalid' ? l.invalid : l.saveFailed}</p>
      )}
    </form>
  )
}

export default function PlannedExpenseSettings({ lang = 'ru', onOpenAnalysis }) {
  const l = L[lang] || L.en
  const monthStart = planMonthStart(todayExpenseDate())
  // status: loading | ready | failed | unavailable
  const [state, setState] = useState({ status: 'loading', plans: null })

  const load = useCallback(async () => {
    setState({ status: 'loading', plans: null })
    try {
      setState({ status: 'ready', plans: await loadExpensePlans(monthStart) })
    } catch (error) {
      console.error('[settings] planned expenses were not loaded:', error)
      setState({ status: isMissingExpensePlansRpc(error) ? 'unavailable' : 'failed', plans: null })
    }
  }, [monthStart])
  useEffect(() => { load() }, [load])

  // A failed or timed-out save is an unknown outcome: read the plans back and
  // treat it as saved only when the stored amount is the one that was sent.
  const save = useCallback(async (category, amount) => {
    let saved
    try {
      saved = await saveExpensePlan(monthStart, category, amount)
    } catch (error) {
      console.error('[settings] a planned expense was not saved:', error)
      saved = await loadExpensePlans(monthStart).catch(() => null)
      if (!saved || (saved.byCategory[category] || 0) !== amount) throw error
    }
    setState({ status: 'ready', plans: saved })
  }, [monthStart])

  const month = formatMonthYear(monthStart, lang, monthStart)
  return (
    <section className="ws-panel ws-panel-flush">
      <div className="border-b border-[#e4e1de] px-5 py-4">
        <h2 className="ws-heading">{l.title}</h2>
        <p className="ws-caption mt-1">{l.sub.replace('{month}', month)}</p>
      </div>
      {state.status === 'loading' && (
        <div role="status" aria-busy="true">
          {PLAN_EDITABLE_CATEGORIES.map(category => (
            <div key={category} className="ws-row flex items-center justify-between gap-4 px-4 py-3 sm:px-5">
              <Shimmer className="h-4 w-36 rounded-md" />
              <Shimmer className="h-10 w-56 max-w-[60%] rounded-[10px]" />
            </div>
          ))}
        </div>
      )}
      {(state.status === 'failed' || state.status === 'unavailable') && (
        <div role="alert" className="ws-notice ws-tone-negative m-4 flex flex-wrap items-center justify-between gap-3">
          <span>{state.status === 'unavailable' ? l.unavailable : l.loadFailed}</span>
          {state.status === 'failed' && <button type="button" onClick={load} className="ws-btn ws-btn-outline ws-btn-sm">{l.retry}</button>}
        </div>
      )}
      {state.status === 'ready' && (
        <>
          {!state.plans.canEdit && <p className="ws-caption px-4 pt-3 sm:px-5">{l.readOnly}</p>}
          {PLAN_EDITABLE_CATEGORIES.map(category => (
            <PlanRow
              key={category}
              category={category}
              current={state.plans.byCategory[category] || 0}
              canEdit={state.plans.canEdit}
              lang={lang}
              l={l}
              onSave={save}
            />
          ))}
        </>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e4e1de] px-4 py-3 sm:px-5">
        <p className="ws-caption min-w-0 flex-1 basis-full sm:basis-0">{l.salaries}</p>
        {onOpenAnalysis && (
          <button type="button" onClick={onOpenAnalysis} className="ws-btn ws-btn-outline flex-shrink-0">
            {l.open}
            <ChevronRight size={15} aria-hidden="true" />
          </button>
        )}
      </div>
    </section>
  )
}
