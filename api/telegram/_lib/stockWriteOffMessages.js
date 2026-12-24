import { bazaarUnitLabel, formatBazaarQuantity } from '../../../src/lib/bazaar.js'
import { formatCurrency } from '../../../src/lib/formatCurrency.js'
import { formatLongDate } from '../../../src/lib/dateFormat.js'
import { normalizeStockWriteOff, stockWriteOffName, writeOffReasonLabel } from '../../../src/lib/stockWriteOffs.js'
import { loadSalaryRows } from '../../../src/lib/salaryData.js'
import { escapeTelegramHtml } from './telegram.js'

// Investor message for a stock write-off or its cancellation (314), built only
// from the immutable queue snapshot. Investor group only: it carries costs.
const EVENTS = ['stock_written_off', 'stock_write_off_cancelled']

export function isStockWriteOffEvent(snapshot) {
  return EVENTS.includes(snapshot?.event_type)
}

export function buildStockWriteOffInvestorMessage(snapshot) {
  if (!isStockWriteOffEvent(snapshot)) throw new Error('Invalid stock write-off snapshot')
  const html = value => escapeTelegramHtml(value)
  const writeOff = normalizeStockWriteOff(snapshot)
  const cancelled = snapshot.event_type === 'stock_write_off_cancelled'
  const unit = bazaarUnitLabel(writeOff.unit === 'piece' ? 'pcs' : writeOff.unit, 'ru')
  const lines = [
    cancelled ? '↩️ <b>Списание отменено</b>' : '📉 <b>Списание</b>',
    `Сумма: <b>${html(formatCurrency(writeOff.totalValue))}</b>`,
    '',
    `Дата: ${html(formatLongDate(writeOff.date, 'ru', writeOff.date || '—'))}`,
    `${writeOff.kind === 'product' ? 'Позиция меню' : 'Ингредиент'}: ${html(stockWriteOffName(writeOff, 'ru'))}`,
    `Количество: ${html(formatBazaarQuantity(writeOff.quantity))} ${html(unit)} × ${html(formatCurrency(Math.round(writeOff.unitCost)))}`,
    `Причина: ${html(writeOffReasonLabel(writeOff.reason, 'ru'))}`,
  ]
  if (writeOff.note) lines.push(`Примечание: ${html(writeOff.note)}`)
  const countChange = writeOff.stockDeducted || writeOff.parentStockDeducted
  if (countChange > 0) lines.push(cancelled ? `Возвращено в наличие: ${countChange}` : `Наличие уменьшено на ${countChange}`)
  if (cancelled) {
    if (writeOff.createdByName) lines.push(`Записал(а): ${html(writeOff.createdByName)}`)
    lines.push(`Отменил(а): ${html(snapshot.actor_name || 'Система')}`)
    if (writeOff.cancelNote) lines.push(`Причина отмены: ${html(writeOff.cancelNote)}`)
  } else {
    lines.push(`Записал(а): ${html(snapshot.actor_name || 'Система')}`)
  }
  if (snapshot.month_total !== null && snapshot.month_total !== undefined
    && Number.isFinite(Number(snapshot.month_total))) {
    lines.push('', `Списания за месяц: <b>${html(formatCurrency(Number(snapshot.month_total)))}</b>`)
  }
  return lines.join('\n')
}

// Value written off on one Tashkent business day (314), for the Telegram
// reports. Read with the service role and paged past the row cap; before the
// migration is applied the table is missing and the day counts as zero.
export async function loadDailyStockWriteOffTotal(supabase, businessDate) {
  const { data, error } = await loadSalaryRows(() => supabase
    .from('stock_write_offs')
    .select('id, total_value, cancelled_at')
    .eq('write_off_date', businessDate))
  if (error) {
    const text = `${error?.code || ''} ${error?.message || ''}`.toLowerCase()
    if (text.includes('42p01') || text.includes('pgrst205') || (text.includes('stock_write_offs') && (text.includes('does not exist') || text.includes('schema cache')))) return 0
    throw error
  }
  // Cancelled write-offs stay stored and leave the total.
  return (Array.isArray(data) ? data : []).filter(row => !row?.cancelled_at)
    .reduce((total, row) => total + Math.max(0, Math.round(Number(row?.total_value) || 0)), 0)
}
