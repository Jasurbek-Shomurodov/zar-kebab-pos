import { supabase } from './supabase.js'
import { normalizeExpenseAmount } from './expenses.js'

// Debts outside payroll (Financial analysis › Where we stand): what the cafe
// still owes suppliers, on loans and elsewhere (migration 301). A row is the
// amount still owed today; the owner lowers it as it is paid and closes it at
// zero. Nothing here touches expenses or Accounting.

// Must match migration 301.
export const DEBT_KINDS = ['supplier', 'loan', 'other']
export const MAX_DEBT_AMOUNT = 100000000000
export const MAX_DEBT_CREDITOR_LENGTH = 120
export const MAX_DEBT_NOTE_LENGTH = 500

export function isMissingBusinessDebtsRpc(error) {
  const text = `${error?.message || ''} ${error?.details || ''} ${error?.hint || ''}`
  return error?.code === 'PGRST202' || error?.code === '42883' || /(get|save|close)_business_debts?/.test(text)
}

export function normalizeBusinessDebts(data = {}) {
  const debts = (Array.isArray(data?.debts) ? data.debts : [])
    .map(row => ({
      id: String(row?.id || ''),
      creditor: String(row?.creditor || '').trim(),
      kind: DEBT_KINDS.includes(row?.kind) ? row.kind : 'other',
      amount: normalizeExpenseAmount(row?.amount),
      dueDate: String(row?.due_date || '').slice(0, 10),
      note: String(row?.note || ''),
    }))
    .filter(row => row.id && row.amount > 0)
  const byKind = Object.fromEntries(DEBT_KINDS.map(kind => [kind, 0]))
  for (const debt of debts) byKind[debt.kind] += debt.amount
  return {
    canEdit: data?.can_edit === true,
    debts,
    byKind,
    // Summed from the rows shown, so the list and its total can never disagree.
    total: debts.reduce((sum, debt) => sum + debt.amount, 0),
  }
}

export async function loadBusinessDebts(options = {}) {
  const dbClient = options.dbClient || supabase
  const { data, error } = await dbClient.rpc('get_business_debts')
  if (error) throw error
  return normalizeBusinessDebts(data || {})
}

// Whole UZS above zero, digits only. null = not a valid amount.
export function parseDebtAmount(value) {
  const digits = String(value ?? '').replace(/\s/g, '')
  if (!/^\d{1,12}$/.test(digits)) return null
  const number = Number(digits)
  return number > 0 && number <= MAX_DEBT_AMOUNT ? number : null
}

// A checked debt form, or the code of the first thing wrong with it.
export function validateDebtDraft(draft = {}) {
  const creditor = String(draft.creditor || '').trim()
  const note = String(draft.note || '').trim()
  const dueDate = String(draft.dueDate || '').slice(0, 10)
  const amount = parseDebtAmount(draft.amount)
  if (!creditor || creditor.length > MAX_DEBT_CREDITOR_LENGTH) return { error: 'creditor' }
  if (!DEBT_KINDS.includes(draft.kind)) return { error: 'kind' }
  if (amount == null) return { error: 'amount' }
  if (dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) return { error: 'dueDate' }
  if (note.length > MAX_DEBT_NOTE_LENGTH) return { error: 'note' }
  return { value: { creditor, kind: draft.kind, amount, dueDate, note } }
}

export function newDebtId() {
  return globalThis.crypto.randomUUID()
}

// The caller makes the id, so sending the same debt again changes nothing.
export async function saveBusinessDebt(debt, options = {}) {
  const checked = validateDebtDraft(debt)
  if (checked.error || !debt?.id) throw new Error('This debt cannot be saved')
  const dbClient = options.dbClient || supabase
  const { data, error } = await dbClient.rpc('save_business_debt', {
    p_id: debt.id,
    p_creditor: checked.value.creditor,
    p_kind: checked.value.kind,
    p_amount: checked.value.amount,
    p_due_date: checked.value.dueDate || null,
    p_note: checked.value.note,
  })
  if (error) throw error
  return normalizeBusinessDebts(data || {})
}

export async function closeBusinessDebt(id, options = {}) {
  const dbClient = options.dbClient || supabase
  const { data, error } = await dbClient.rpc('close_business_debt', { p_id: id })
  if (error) throw error
  return normalizeBusinessDebts(data || {})
}

// Did a save whose answer was lost reach the database? True only when the
// stored debt is exactly the one that was sent.
export function debtMatchesSaved(saved, debt) {
  const checked = validateDebtDraft(debt)
  const stored = saved?.debts?.find(row => row.id === debt?.id)
  if (!stored || checked.error) return false
  const sent = checked.value
  return stored.creditor === sent.creditor && stored.kind === sent.kind && stored.amount === sent.amount
    && stored.dueDate === sent.dueDate && stored.note === sent.note
}
