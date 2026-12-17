import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { buildExpenseDeleteInvestorMessage } from '../api/telegram/_lib/expenseDeleteMessages.js'
import { buildInvestorQueueMessage } from '../api/telegram/_lib/ingredientNotifications.js'

// Owner's rule (17 Dec 2026): removing an expense is always sent to the
// Investor group, like a new expense, so a re-entered expense never looks like a duplicate.
const migration = readFileSync(new URL('../migrations/307_expense_delete_investor_notifications.sql', import.meta.url), 'utf8')

const snapshot = {
  event_type: 'expense_deleted', expense_id: 'e1', amount: 4_028_000, expense_date: '2026-12-15',
  category: 'other', vendor: 'Soliq <QQS>', description: 'Tax & fees', created_by_name: 'Anna',
  actor_name: '<Owner>', month_total: 31_500_000, changed_at: '2026-12-17T15:00:00Z',
}

test('the deleted-expense post mirrors the new-expense post and names who deleted it', () => {
  const message = buildInvestorQueueMessage(snapshot)
  assert.equal(message, buildExpenseDeleteInvestorMessage(snapshot))
  assert.match(message, /🗑 <b>Расход удалён<\/b>/)
  assert.match(message, /Сумма: <b>4\D028\D000 UZS<\/b>/)
  assert.match(message, /Дата: 15 декабря 2026/)
  assert.match(message, /Категория: /)
  assert.match(message, /Soliq &lt;QQS&gt;/)
  assert.match(message, /Tax &amp; fees/)
  assert.match(message, /Добавил\(а\): Anna/)
  assert.match(message, /Удалил\(а\): &lt;Owner&gt;/)
  assert.match(message, /Расходы за месяц: <b>31\D500\D000 UZS<\/b>/)
  assert.doesNotMatch(message, /<Owner>|<QQS>/)
  assert.throws(() => buildExpenseDeleteInvestorMessage({ ...snapshot, event_type: 'created' }))
})

test('every expense delete queues one immutable Investor event with the month total after it', async () => {
  const db = new PGlite()
  await db.exec(`
    create schema auth;
    create table public.profiles (id uuid primary key, full_name text, email text);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('test.uid', true), '')::uuid $$;
    create table public.expenses (
      id uuid primary key default gen_random_uuid(), entry_type text not null default 'expense',
      expense_date date not null, category text not null default 'other', amount integer not null,
      vendor text not null default '', description text not null default '', created_by_name text not null default '');
    create table public.ingredient_investor_notifications (
      id uuid primary key default gen_random_uuid(), product_key text not null, event_type text not null,
      snapshot jsonb not null, status text not null default 'queued', created_at timestamptz not null default now());
    create role anon; create role authenticated;
    insert into public.profiles values ('00000000-0000-0000-0000-000000000001', 'Owner', 'o@x');
    insert into public.expenses (id, expense_date, amount, vendor, created_by_name) values
      ('00000000-0000-0000-0000-0000000000a1', '2026-12-15', 4028000, 'Soliq', 'Anna'),
      ('00000000-0000-0000-0000-0000000000a2', '2026-12-02', 1000000, '', 'Anna'),
      ('00000000-0000-0000-0000-0000000000a3', '2026-11-30', 500000, '', 'Anna');
    insert into public.expenses (entry_type, expense_date, category, amount) values ('income', '2026-12-03', 'investor_support', 9000000);
  `)
  await db.exec(migration)

  await db.exec(`select set_config('test.uid', '00000000-0000-0000-0000-000000000001', false);
    delete from public.expenses where id = '00000000-0000-0000-0000-0000000000a1'`)
  await db.exec(`select set_config('test.uid', '', false);
    delete from public.expenses where entry_type = 'income'`)

  const rows = (await db.query('select product_key, event_type, snapshot from public.ingredient_investor_notifications')).rows
  assert.equal(rows.length, 1, 'income deletes stay silent')
  assert.equal(rows[0].event_type, 'expense_deleted')
  assert.equal(rows[0].product_key, 'expense:00000000-0000-0000-0000-0000000000a1')
  assert.equal(rows[0].snapshot.amount, 4028000)
  assert.equal(rows[0].snapshot.vendor, 'Soliq')
  assert.equal(rows[0].snapshot.created_by_name, 'Anna')
  assert.equal(rows[0].snapshot.actor_name, 'Owner')
  assert.equal(Number(rows[0].snapshot.month_total), 1000000, 'December only, after the delete, expenses only')

  // A service delete is still announced, credited to the system.
  await db.exec(`delete from public.expenses where id = '00000000-0000-0000-0000-0000000000a3'`)
  const service = (await db.query(`select snapshot from public.ingredient_investor_notifications where product_key like '%a3'`)).rows[0]
  assert.equal(service.snapshot.actor_name, 'Система')
  assert.equal(Number(service.snapshot.month_total), 0)
  await db.close()
})

test('migration 307 keeps every earlier queue event type and stays service-only', () => {
  for (const event of ['created', 'updated', 'archived', 'restored', 'month_closed', 'month_reopened',
    'menu_price_changed', 'inventory_added', 'inventory_count_changed', 'expense_deleted']) {
    assert.ok(migration.includes(`'${event}'`), event)
  }
  assert.match(migration, /after delete on public\.expenses/)
  assert.match(migration, /revoke all on function public\.queue_expense_delete_investor_notification\(\) from public, anon, authenticated/)
  assert.match(migration, /^commit;$/m)
})
