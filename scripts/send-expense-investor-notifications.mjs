// Sends the normal Investor Telegram message for expenses that were saved
// outside the Accounting page (for example by a one-off SQL script), using
// the same sender, message text and duplicate-safe delivery ledger as the app.
//
// Usage: node scripts/send-expense-investor-notifications.mjs <expense-id> [...]
// Reads SUPABASE_SERVICE_ROLE_KEY and TELEGRAM_BOT_TOKEN from .env.local.
// An expense already marked sent is skipped, so re-running is safe.
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

function loadEnvFile(path) {
  if (!existsSync(path)) return
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq === -1) continue
    const key = trimmed.slice(0, eq).trim()
    let value = trimmed.slice(eq + 1).trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    if (!process.env[key]) process.env[key] = value
  }
}

loadEnvFile(resolve(process.cwd(), '.env.local'))
loadEnvFile(resolve(process.cwd(), '.env'))

const expenseIds = process.argv.slice(2).map(id => id.trim()).filter(Boolean)
if (expenseIds.length === 0) {
  process.stderr.write('Usage: node scripts/send-expense-investor-notifications.mjs <expense-id> [...]\n')
  process.exit(1)
}

const { getSupabaseAdmin } = await import('../api/telegram/_lib/supabaseAdmin.js')
const { notifyInvestorExpense } = await import('../api/telegram/employee-notification.js')
const supabase = getSupabaseAdmin()

let failed = 0
for (const expenseId of expenseIds) {
  const { data: delivery, error } = await supabase
    .from('expense_investor_notification_deliveries')
    .select('expense_id, actor_id, status')
    .eq('expense_id', expenseId)
    .maybeSingle()
  if (error || !delivery) {
    failed += 1
    process.stdout.write(`${expenseId}: no queued Investor delivery (${error?.message || 'not found'})\n`)
    continue
  }
  // The sender only lets the expense's own author send it.
  const result = await notifyInvestorExpense(supabase, { id: delivery.actor_id }, expenseId)
  if (!result.ok) failed += 1
  process.stdout.write(`${expenseId}: ${result.status}${result.duplicate ? ' (already handled)' : ''}${result.errorMessage ? ` - ${result.errorMessage}` : ''}\n`)
}
process.exit(failed ? 1 : 0)
