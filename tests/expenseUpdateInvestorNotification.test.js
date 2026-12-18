import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { buildExpenseUpdateInvestorMessage } from '../api/telegram/_lib/expenseDeleteMessages.js'
import { buildInvestorQueueMessage } from '../api/telegram/_lib/ingredientNotifications.js'
import { isExpenseEntryEditable } from '../src/lib/expenses.js'

// Owner's rule (18 Dec 2026): a recorded expense can be tapped to change its
// category or amount, and every change is sent to the Investor group.
const source = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const migration = source('migrations/309_expense_update_investor_notifications.sql')

const snapshot = {
  event_type: 'expense_updated', expense_id: 'e1', previous_amount: 6_828_300, amount: 6_900_000,
  previous_category: 'tax', category: 'rent', expense_date: '2026-11-30', vendor: 'Дилрабо <x>',
  description: 'Rent & club', created_by_name: 'Диля', actor_name: '<Owner>', month_total: 50_000_000,
}

test('the changed-expense post shows before and after and who changed it', () => {
  const message = buildInvestorQueueMessage(snapshot)
  assert.equal(message, buildExpenseUpdateInvestorMessage(snapshot))
  assert.match(message, /✏️ <b>Расход изменён<\/b>/)
  assert.match(message, /Сумма: 6\D828\D300 UZS → <b>6\D900\D000 UZS<\/b>/)
  assert.match(message, /Категория: Налоги → <b>Аренда<\/b>/)
  assert.match(message, /Дата: 30 ноября 2026/)
  assert.match(message, /Дилрабо &lt;x&gt;/)
  assert.match(message, /Rent &amp; club/)
  assert.match(message, /Изменил\(а\): &lt;Owner&gt;/)
  assert.match(message, /Расходы за месяц: <b>50\D000\D000 UZS<\/b>/)

  const categoryOnly = buildExpenseUpdateInvestorMessage({ ...snapshot, amount: 6_828_300 })
  assert.match(categoryOnly, /Сумма: <b>6\D828\D300 UZS<\/b>/)
  assert.throws(() => buildExpenseUpdateInvestorMessage({ ...snapshot, event_type: 'expense_deleted' }))
})

test('only manual expense rows can be changed from Accounting', () => {
  assert.equal(isExpenseEntryEditable({ id: 'a', entry_type: 'expense', category: 'tax' }), true)
  assert.equal(isExpenseEntryEditable({ id: 'a', entry_type: 'expense', category: 'salary_one_time' }), true)
  assert.equal(isExpenseEntryEditable({ id: 'a', entry_type: 'income', category: 'investor_support' }), false)
  assert.equal(isExpenseEntryEditable({ id: 'a', entry_type: 'expense', category: 'products_bazaar' }), false)
  assert.equal(isExpenseEntryEditable({ id: 'a', entry_type: 'expense', category: 'employee_meals' }), false)
  assert.equal(isExpenseEntryEditable({ id: 'a', entry_type: 'expense', category: 'salary_payment', is_salary_payment: true }), false)
  assert.equal(isExpenseEntryEditable({ id: 'salary-bonus-1', is_salary_bonus: true, source_id: '1' }), false)
  assert.equal(isExpenseEntryEditable({ id: 'x', is_bazaar_daily_total: true, category: 'products_bazaar' }), false)
})

test('every amount or category change on a manual expense queues one Investor event', async () => {
  const db = new PGlite()
  await db.exec(`
    create schema auth;
    create table public.profiles (id uuid primary key, full_name text, email text);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('test.uid', true), '')::uuid $$;
    create table public.expenses (
      id uuid primary key default gen_random_uuid(), entry_type text not null default 'expense',
      expense_date date not null, category text not null default 'other', amount integer not null,
      vendor text not null default '', description text not null default '', created_by_name text not null default '',
      payment_method text not null default 'cash');
    create table public.ingredient_investor_notifications (
      id uuid primary key default gen_random_uuid(), product_key text not null, event_type text not null,
      snapshot jsonb not null, status text not null default 'queued', created_at timestamptz not null default now());
    create role anon; create role authenticated;
    insert into public.profiles values ('00000000-0000-0000-0000-000000000001', 'Owner', 'o@x');
    insert into public.expenses (id, expense_date, category, amount, vendor, created_by_name) values
      ('00000000-0000-0000-0000-0000000000a1', '2026-11-30', 'tax', 6828300, 'Дилрабо', 'Диля'),
      ('00000000-0000-0000-0000-0000000000a2', '2026-11-02', 'products_bazaar', 1000000, '', 'Anna'),
      ('00000000-0000-0000-0000-0000000000a3', '2026-11-03', 'charcoal', 200000, '', 'Anna');
    insert into public.expenses (entry_type, expense_date, category, amount) values ('income', '2026-11-03', 'investor_support', 9000000);
  `)
  await db.exec(source('migrations/307_expense_delete_investor_notifications.sql'))
  await db.exec(migration)

  await db.exec(`select set_config('test.uid', '00000000-0000-0000-0000-000000000001', false);
    update public.expenses set category = 'rent' where id = '00000000-0000-0000-0000-0000000000a1'`)
  // Silent: bazaar-owned rows, income, unrelated columns and no-op updates.
  await db.exec(`update public.expenses set amount = 1100000 where category = 'products_bazaar';
    update public.expenses set amount = 9500000 where entry_type = 'income';
    update public.expenses set payment_method = 'card' where id = '00000000-0000-0000-0000-0000000000a3';
    update public.expenses set amount = 200000 where id = '00000000-0000-0000-0000-0000000000a3'`)
  await db.exec(`select set_config('test.uid', '', false);
    update public.expenses set amount = 250000 where id = '00000000-0000-0000-0000-0000000000a3'`)

  const rows = (await db.query(`select product_key, snapshot from public.ingredient_investor_notifications
    where event_type = 'expense_updated' order by created_at, snapshot->>'expense_id'`)).rows
  assert.equal(rows.length, 2)
  const rent = rows.find(row => row.product_key.endsWith('a1')).snapshot
  assert.equal(rent.previous_category, 'tax')
  assert.equal(rent.category, 'rent')
  assert.equal(rent.previous_amount, 6828300)
  assert.equal(rent.amount, 6828300)
  assert.equal(rent.actor_name, 'Owner')
  assert.equal(rent.vendor, 'Дилрабо')
  const charcoal = rows.find(row => row.product_key.endsWith('a3')).snapshot
  assert.equal(charcoal.previous_amount, 200000)
  assert.equal(charcoal.amount, 250000)
  assert.equal(charcoal.actor_name, 'Система')
  assert.equal(Number(charcoal.month_total), 6828300 + 1100000 + 250000, 'November expenses after the change')
  await db.close()
})

test('Accounting opens the change dialog only for editable rows', () => {
  const page = source('src/pages/Expenses.jsx')
  assert.match(page, /canEdit && isExpenseEntryEditable\(expense\) && \(/)
  assert.match(page, /<ExpenseEditDialog\s+expense=\{editingExpense\}/)
  const dialog = source('src/components/ExpenseEditDialog.jsx')
  assert.match(dialog, /\.update\(\{ category, amount: nextAmount \}\)/)
  // A lost response is reconciled by reading the row, never by blind retry.
  assert.match(dialog, /A lost response is an unknown outcome/)
})
