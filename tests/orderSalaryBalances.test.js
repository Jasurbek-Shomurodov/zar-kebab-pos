import test from 'node:test'
import assert from 'node:assert/strict'
import { summarizeOrderSalaryBalances, loadOrderSalaryBalances } from '../api/telegram/_lib/orderSalaryBalances.js'
import { getTashkentDate } from '../api/telegram/_lib/salaryMessages.js'

test('checkout balances use accrued salary, absence, bonuses, fines and both cash and salary payments without exposing ledgers', () => {
  const profile = { id: 'employee', employee_name: 'Employee', is_active: true, joined_at: '2026-09-01',
    rates: [{ effective_from: '2026-09-01', amount: 100000, rate_unit: 'daily' }],
    absences: [{ absence_date: '2026-09-02' }],
    bonuses: [{ bonus_date: '2026-09-01', amount: 20000, accrues_to_salary: true }, { bonus_date: '2026-09-01', amount: 999999, accrues_to_salary: false }],
    fines: [{ fine_date: '2026-09-01', amount: 10000 }],
    payments: [{ paid_date: '2026-09-01', amount: 50000, payment_method: 'cash' }, { paid_date: '2026-09-03', amount: 40000, payment_method: 'salary' }, { paid_date: '2026-10-01', amount: 999999 }],
  }
  const rows = summarizeOrderSalaryBalances(new Map([
    ['employee', profile], ['inactive', { ...profile, id: 'inactive', is_active: false }],
    ['deleted', { ...profile, id: 'deleted', deleted_at: '2026-09-02' }],
  ]), '2026-09-03')
  assert.deepEqual(rows, [{ id: 'employee', employee_name: 'Employee', salary_balance: 120000 }])
  assert.equal(summarizeOrderSalaryBalances(new Map([['employee', { ...profile, payments: [{ paid_date: '2026-09-01', amount: 300000 }] }]]), '2026-09-03')[0].salary_balance, -90000)
})

test('balance read rejects unauthorized and inactive staff before loading payroll', async () => {
  for (const actor of [null, { role: 'admin', status: 'active', feature_access: ['cashier'] }, { role: 'viewer', status: 'active', feature_access: ['delete_paid_orders'] }, { role: 'owner', status: 'inactive' }]) {
    const db = { from(table) {
      assert.equal(table, 'profiles')
      return { select() { return this }, eq() { return this }, async maybeSingle() { return { data: actor } } }
    } }
    await assert.rejects(loadOrderSalaryBalances(db, 'actor'), error => error.status === 403)
  }
})

test('today counts only after a check-in or for remote staff, and a failed attendance read is an error', async () => {
  const today = getTashkentDate()
  const person = (id, extra = {}) => ({ id, employee_name: id, is_active: true, deleted_at: null, joined_at: today, works_remotely: false, ...extra })
  const tables = {
    profiles: [{ id: 'actor', role: 'owner', status: 'active', email: '', feature_access: null }],
    employee_salary_profiles: [person('absent'), person('present'), person('remote', { works_remotely: true })],
    employee_salary_rates: ['absent', 'present', 'remote'].map(id => ({ id: `rate-${id}`, salary_profile_id: id, effective_from: today, amount: 100000, rate_unit: 'daily' })),
    employee_attendance_checkins: [{ id: 'scan', salary_profile_id: 'present', business_date: today }],
  }
  const db = (failing = '') => ({ from(table) {
    let rows = tables[table] || []
    return {
      select() { return this }, order() { return this },
      eq(key, value) { rows = rows.filter(row => row[key] === value); return this },
      is(key, value) { rows = rows.filter(row => (row[key] ?? null) === value); return this },
      in(key, values) { rows = rows.filter(row => values.includes(row[key])); return this },
      range: async () => (table === failing ? { data: null, error: new Error('offline') } : { data: rows, error: null }),
      maybeSingle: async () => ({ data: rows[0] || null, error: null }),
    }
  } })
  const { employees, asOfDate } = await loadOrderSalaryBalances(db(), 'actor')
  assert.equal(asOfDate, today)
  // Still only id, name and balance: no attendance reaches the cashier screen.
  assert.deepEqual(employees, [
    { id: 'absent', employee_name: 'absent', salary_balance: 0 },
    { id: 'present', employee_name: 'present', salary_balance: 100000 },
    { id: 'remote', employee_name: 'remote', salary_balance: 100000 },
  ])
  for (const table of ['employee_attendance_checkins', 'employee_work_mode_changes']) {
    await assert.rejects(loadOrderSalaryBalances(db(table), 'actor'), /offline/)
  }
})
