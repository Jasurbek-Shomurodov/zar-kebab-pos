import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { getSalaryBalance, getSalaryDue, getSalaryPaymentLimit } from '../src/lib/expenses.js'
import { buildSalaryHistoryEntries } from '../src/lib/salaryHistory.js'
import { buildEmployeePaymentMessage, buildSalaryPaymentGroupMessage } from '../api/telegram/_lib/paymentMessages.js'

const migration = readFileSync(new URL('../migrations/302_salary_payment_kind.sql', import.meta.url), 'utf8')

// The owner's rule (14 Dec 2026): an employee cannot be paid more salary than
// their balance; money paid ahead is recorded on purpose as an advance (Avans).
const employee = payments => ({
  id: 'sp-1',
  employee_name: 'Cook',
  joined_at: '2026-12-01',
  rates: [{ effective_from: '2026-12-01', amount: 300_000, rate_unit: 'daily' }],
  payments,
  bonuses: [],
  fines: [],
  absences: [],
})

test('a salary payment is capped at what the employee is owed', () => {
  // Ten days worked, 1 000 000 already paid.
  const cook = employee([{ id: 'p1', paid_date: '2026-12-05', amount: 1_000_000 }])
  assert.equal(getSalaryDue(cook, '2026-12-10'), 2_000_000)
  assert.equal(getSalaryPaymentLimit(cook, '2026-12-10', '2026-12-10'), 2_000_000)
  // Back-dated to the 4th: 1 200 000 was owed then, and the later payment is already out of today's balance.
  assert.equal(getSalaryPaymentLimit(cook, '2026-12-04', '2026-12-10'), 1_200_000)
  const paidLater = employee([{ id: 'p1', paid_date: '2026-12-09', amount: 2_500_000 }])
  assert.equal(getSalaryDue(paidLater, '2026-12-04'), 1_200_000)
  assert.equal(getSalaryPaymentLimit(paidLater, '2026-12-04', '2026-12-10'), 500_000)
})

test('nothing can be paid as salary once the balance is used up; an advance carries forward', () => {
  const ahead = employee([
    { id: 'p1', paid_date: '2026-12-03', amount: 900_000 },
    { id: 'p2', paid_date: '2026-12-03', amount: 2_000_000, payment_kind: 'advance' },
  ])
  assert.equal(getSalaryBalance(ahead, '2026-12-03'), -2_000_000)
  assert.equal(getSalaryPaymentLimit(ahead, '2026-12-03', '2026-12-03'), 0)
  // The advance is worked off by later days, like any payment.
  assert.equal(getSalaryPaymentLimit(ahead, '2026-12-12', '2026-12-12'), 700_000)
  assert.equal(getSalaryPaymentLimit(null, '2026-12-12', '2026-12-12'), 0)
})

test('history and Telegram name an advance, and a plain payment stays a payment', () => {
  const entries = buildSalaryHistoryEntries({
    payments: [
      { id: 'p1', paid_date: '2026-12-03', amount: 900_000, payment_method: 'cash' },
      { id: 'p2', paid_date: '2026-12-04', amount: 2_000_000, payment_method: 'cash', payment_kind: 'advance' },
    ],
  })
  assert.deepEqual(entries.map(entry => [entry.id, entry.entryType, entry.paymentKind]).sort(), [['p1', 'payment', 'salary'], ['p2', 'payment', 'advance']])

  const advance = { amount: 2_000_000, paid_date: '2026-12-04', payment_method: 'cash', payment_kind: 'advance', employee_name: 'Cook', created_by_name: 'Manager' }
  assert.match(buildEmployeePaymentMessage(advance, -2_000_000, 'ru'), /<b>Аванс<\/b>[\s\S]*Зарегистрирован аванс в счёт зарплаты\./)
  assert.match(buildEmployeePaymentMessage(advance, -2_000_000, 'uz'), /<b>Avans<\/b>/)
  assert.match(buildSalaryPaymentGroupMessage(advance, -2_000_000, 'en'), /<b>Salary advance<\/b>[\s\S]*A salary advance was recorded\./)
  const salary = { ...advance, payment_kind: 'salary' }
  assert.match(buildEmployeePaymentMessage(salary, 0, 'ru'), /<b>Выплата зарплаты<\/b>/)
  assert.doesNotMatch(buildSalaryPaymentGroupMessage(salary, 0, 'ru'), /Аванс/)
})

test('migration 302 records the kind, keeps old rows as salary and rejects anything else', async () => {
  assert.match(migration, /commit;\s*$/)
  const db = new PGlite()
  await db.exec(`
    create table public.employee_salary_payments (
      id uuid primary key default gen_random_uuid(),
      amount integer not null,
      payment_method text not null default 'cash'
    );
    insert into public.employee_salary_payments (amount, payment_method) values (100, 'cash'), (200, 'salary');
  `)
  await db.exec(migration)
  // Running it twice is safe.
  await db.exec(migration)
  const before = await db.query('select payment_kind from public.employee_salary_payments order by amount')
  assert.deepEqual(before.rows.map(row => row.payment_kind), ['salary', 'salary'])
  await db.exec("insert into public.employee_salary_payments (amount, payment_kind) values (300, 'advance')")
  await assert.rejects(db.exec("insert into public.employee_salary_payments (amount, payment_kind) values (400, 'loan')"), /payment_kind_check/)
  // An order paid from salary is a deduction, never an advance.
  await assert.rejects(db.exec("insert into public.employee_salary_payments (amount, payment_method, payment_kind) values (500, 'salary', 'advance')"), /order_kind_check/)
  await db.close()
})
