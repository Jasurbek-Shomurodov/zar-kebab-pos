import React, { useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import WorkspaceDialog from './WorkspaceDialog'
import { supabase } from '../lib/supabase'
import { formatMoneyInput, normalizeMoneyInput } from '../lib/moneyInput'
import { formatLongDate } from '../lib/dateFormat'
import {
  MANUAL_EXPENSE_CATEGORIES,
  expenseCategoryLabel,
  expenseDescriptionLabel,
  normalizeExpenseAmount,
} from '../lib/expenses'

const LABELS = {
  uz: {
    title: 'Xarajatni o‘zgartirish',
    category: 'Kategoriya',
    amount: 'Summa',
    save: 'Saqlash',
    saving: 'Saqlanmoqda…',
    cancel: 'Bekor qilish',
    required: 'Kategoriya va summa kerak.',
    unchanged: 'Hech narsa o‘zgarmadi.',
    monthClosed: 'Bu oy yopilgan, xarajatni o‘zgartirib bo‘lmaydi.',
    saveFailed: 'Xarajatni saqlab bo‘lmadi. Qayta urinib ko‘ring.',
    investorNote: 'O‘zgarish ZarKebab Investor guruhiga yuboriladi.',
  },
  ru: {
    title: 'Изменить расход',
    category: 'Категория',
    amount: 'Сумма',
    save: 'Сохранить',
    saving: 'Сохранение…',
    cancel: 'Отмена',
    required: 'Нужны категория и сумма.',
    unchanged: 'Ничего не изменилось.',
    monthClosed: 'Этот месяц закрыт, расход изменить нельзя.',
    saveFailed: 'Не удалось сохранить расход. Попробуйте ещё раз.',
    investorNote: 'Изменение отправится в группу ZarKebab Investor.',
  },
  en: {
    title: 'Change expense',
    category: 'Category',
    amount: 'Amount',
    save: 'Save',
    saving: 'Saving…',
    cancel: 'Cancel',
    required: 'Category and amount are required.',
    unchanged: 'Nothing changed.',
    monthClosed: 'This month is closed, so the expense cannot change.',
    saveFailed: 'Could not save the expense. Try again.',
    investorNote: 'The change is sent to the ZarKebab Investor group.',
  },
}

const FIELD = 'ws-input disabled:cursor-not-allowed disabled:bg-[#efece9] disabled:text-[#68655f]'

// Change the category or amount of one recorded expense (309). The database
// announces the change in the Investor group and refuses closed months.
export default function ExpenseEditDialog({ expense, lang, onClose, onSaved }) {
  const l = LABELS[lang] || LABELS.en
  const amountRef = useRef(null)
  const [category, setCategory] = useState(expense.category)
  const [amount, setAmount] = useState(String(normalizeExpenseAmount(expense.amount) || ''))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const categories = MANUAL_EXPENSE_CATEGORIES.some(option => option.key === expense.category)
    ? MANUAL_EXPENSE_CATEGORIES
    : [{ key: expense.category }, ...MANUAL_EXPENSE_CATEGORIES]

  async function submit(event) {
    event.preventDefault()
    if (saving) return
    const nextAmount = normalizeExpenseAmount(normalizeMoneyInput(amount))
    if (!category || nextAmount <= 0) {
      setError(l.required)
      return
    }
    if (category === expense.category && nextAmount === normalizeExpenseAmount(expense.amount)) {
      setError(l.unchanged)
      return
    }
    setSaving(true)
    setError('')
    const { data, error: saveError } = await supabase
      .from('expenses')
      .update({ category, amount: nextAmount })
      .eq('id', expense.id)
      .eq('entry_type', 'expense')
      .select('id, category, amount')
      .maybeSingle()
    let saved = !saveError && data ? data : null
    if (saveError) {
      console.error('[accounting] expense edit failed:', saveError)
      // A lost response is an unknown outcome: read the row before calling it failed.
      const { data: current } = await supabase
        .from('expenses')
        .select('id, category, amount')
        .eq('id', expense.id)
        .maybeSingle()
      if (current?.category === category && normalizeExpenseAmount(current?.amount) === nextAmount) saved = current
    }
    setSaving(false)
    if (!saved) {
      const closed = String(saveError?.message || '').includes('accounting_month_closed')
      setError(closed ? l.monthClosed : l.saveFailed)
      return
    }
    onSaved?.({ ...expense, category: saved.category, amount: saved.amount })
  }

  const details = [
    formatLongDate(expense.expense_date, lang, expense.expense_date),
    expense.vendor,
    expenseDescriptionLabel(expense.description, lang),
  ].filter(Boolean).join(' · ')

  return (
    <WorkspaceDialog
      as="form"
      panelProps={{ onSubmit: submit }}
      size="sm"
      title={l.title}
      description={details}
      onClose={onClose}
      closeLabel={l.cancel}
      busy={saving}
      initialFocusRef={amountRef}
      notice={error ? <p role="alert" className="ws-notice ws-tone-negative">{error}</p> : null}
      footer={(
        <>
          <button type="button" onClick={onClose} disabled={saving} className="ws-btn ws-btn-outline">
            {l.cancel}
          </button>
          <button type="submit" disabled={saving} aria-busy={saving || undefined} className="ws-btn ws-btn-primary min-w-0 flex-1">
            {saving && <Loader2 className="animate-spin" aria-hidden="true" />}
            {saving ? l.saving : l.save}
          </button>
        </>
      )}
    >
      <div className="space-y-3">
        <label className="block">
          <span className="ws-caption mb-1.5 block font-medium">{l.category}</span>
          <select value={category} onChange={event => setCategory(event.target.value)} disabled={saving} className={`${FIELD} w-full`}>
            {categories.map(option => (
              <option key={option.key} value={option.key}>{expenseCategoryLabel(option.key, lang)}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="ws-caption mb-1.5 block font-medium">{l.amount}</span>
          <input
            ref={amountRef}
            type="text"
            inputMode="numeric"
            value={formatMoneyInput(amount)}
            onChange={event => setAmount(normalizeMoneyInput(event.target.value))}
            disabled={saving}
            className={`${FIELD} w-full !text-base font-semibold tabular-nums`}
          />
        </label>
        <p className="ws-caption">{l.investorNote}</p>
      </div>
    </WorkspaceDialog>
  )
}
