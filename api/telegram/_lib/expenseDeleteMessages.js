import { expenseCategoryLabel, expenseDescriptionLabel } from '../../../src/lib/expenses.js'
import { formatCurrency } from '../../../src/lib/formatCurrency.js'
import { formatLongDate } from '../../../src/lib/dateFormat.js'
import { escapeTelegramHtml } from './telegram.js'

// Investor message for a deleted expense (307). Mirrors the "Новый расход"
// post and is built only from the immutable queue snapshot.
export function isExpenseDeleteEvent(snapshot) {
  return snapshot?.event_type === 'expense_deleted'
}

export function buildExpenseDeleteInvestorMessage(snapshot) {
  if (!isExpenseDeleteEvent(snapshot)) throw new Error('Invalid expense delete snapshot')
  const html = value => escapeTelegramHtml(value)
  const lines = [
    '🗑 <b>Расход удалён</b>',
    `Сумма: <b>${html(formatCurrency(snapshot.amount || 0))}</b>`,
    '',
    `Дата: ${html(formatLongDate(snapshot.expense_date, 'ru', snapshot.expense_date || '—'))}`,
    `Категория: ${html(expenseCategoryLabel(snapshot.category, 'ru'))}`,
  ]
  if (snapshot.vendor) lines.push(`Поставщик или получатель: ${html(snapshot.vendor)}`)
  if (snapshot.description) lines.push(`Описание: ${html(expenseDescriptionLabel(snapshot.description, 'ru'))}`)
  if (snapshot.created_by_name) lines.push(`Добавил(а): ${html(snapshot.created_by_name)}`)
  lines.push(`Удалил(а): ${html(snapshot.actor_name || 'Система')}`)
  if (snapshot.month_total !== null && snapshot.month_total !== undefined
    && Number.isFinite(Number(snapshot.month_total))) {
    lines.push('', `Расходы за месяц: <b>${html(formatCurrency(Number(snapshot.month_total)))}</b>`)
  }
  return lines.join('\n')
}
