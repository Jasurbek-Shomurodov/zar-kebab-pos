import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { getSalaryBalance, getSalaryConfirmedBalance, getSalaryPaymentLimit, getTotalSalaryDue } from '../src/lib/expenses.js'
import { listOpenAttendanceDates, loadOpenAttendance, withUnconfirmedDates } from '../src/lib/openAttendance.js'

const afternoon = new Date('2026-12-25T11:17:57Z') // 16:17 Tashkent
const night = new Date('2026-12-25T20:30:00Z') // 01:30 Tashkent on the 26th

// The real case of 25 Dec 2026: 934 000 owed through the 24th, 700 000 paid on
// the 25th before any check-in. The message said 534 000, the calendar 234 000.
const cook = (extra = {}) => ({
  id: 'cook', joined_at: '2026-12-20', is_active: true, works_remotely: false,
  rates: [{ effective_from: '2026-12-20', amount: 300_000, rate_unit: 'daily' }],
  bonuses: [{ bonus_date: '2026-12-21', amount: 34_000, accrues_to_salary: true }],
  payments: [{ paid_date: '2026-12-25', amount: 700_000 }],
  fines: [],
  absences: [{ absence_date: '2026-12-23' }, { absence_date: '2026-12-24' }],
  ...extra,
})
const checkin = (date, id = 'cook') => ({ salary_profile_id: id, business_date: date })
const at = (now, checkins = [], profile = cook(), workModeChanges = []) => (
  withUnconfirmedDates(profile, { dates: listOpenAttendanceDates(now), checkins, workModeChanges })
)

test('25 Dec: a payment before any check-in reports what the closed day will show', () => {
  assert.equal(getSalaryBalance(cook(), '2026-12-25'), 534_000)
  assert.equal(getSalaryConfirmedBalance(at(afternoon), '2026-12-25'), 234_000)
  const closed = cook({ absences: [...cook().absences, { absence_date: '2026-12-25' }] })
  assert.equal(getSalaryBalance(closed, '2026-12-25'), 234_000)
  // The recorded absence is not subtracted twice.
  assert.equal(getSalaryConfirmedBalance(at(afternoon, [], closed), '2026-12-25'), 234_000)
})

test('today counts after a check-in, and always for a remote employee', () => {
  assert.equal(getSalaryConfirmedBalance(at(afternoon, [checkin('2026-12-25')]), '2026-12-25'), 534_000)
  assert.equal(getSalaryConfirmedBalance(at(afternoon, [checkin('2026-12-25', 'other')]), '2026-12-25'), 234_000)
  assert.equal(getSalaryConfirmedBalance(at(afternoon, [checkin('2026-12-24')]), '2026-12-25'), 234_000)
  assert.equal(getSalaryConfirmedBalance(at(afternoon, [], cook({ works_remotely: true })), '2026-12-25'), 534_000)
  // The dated Remote switch wins over the profile flag.
  const change = { salary_profile_id: 'cook', effective_date: '2026-12-26', works_remotely_before: false, works_remotely: true }
  assert.equal(getSalaryConfirmedBalance(at(afternoon, [], cook({ works_remotely: true }), [change]), '2026-12-25'), 234_000)
})

test('the payment limit follows the confirmed balance, also when back-dated; totals do not move', () => {
  assert.equal(getSalaryPaymentLimit(at(afternoon), '2026-12-25', '2026-12-25'), 234_000)
  assert.equal(getSalaryPaymentLimit(at(afternoon, [checkin('2026-12-25')]), '2026-12-25', '2026-12-25'), 534_000)
  // On the 22nd 934 000 was owed, but only 234 000 is left today.
  assert.equal(getSalaryConfirmedBalance(at(afternoon), '2026-12-22'), 934_000)
  assert.equal(getSalaryPaymentLimit(at(afternoon), '2026-12-22', '2026-12-25'), 234_000)
  assert.equal(getSalaryPaymentLimit(at(afternoon, [], cook({ payments: [{ paid_date: '2026-12-25', amount: 1_000_000 }] })), '2026-12-25', '2026-12-25'), 0)
  assert.equal(getTotalSalaryDue([at(afternoon)], '2026-12-25'), 534_000)
})

test('yesterday stays open until the salary job has closed it', () => {
  assert.deepEqual(listOpenAttendanceDates(night), ['2026-12-25', '2026-12-26'])
  assert.deepEqual(listOpenAttendanceDates(new Date('2026-12-26T04:00:00Z')), ['2026-12-26'])
  assert.equal(getSalaryConfirmedBalance(at(night), '2026-12-26'), 234_000)
  assert.equal(getSalaryConfirmedBalance(at(night, [checkin('2026-12-25')]), '2026-12-26'), 534_000)
})

test('a failed attendance read is an error, never "not checked in"', async () => {
  const db = failing => ({ from: table => ({
    select() { return this }, in() { return this }, order() { return this },
    range: async () => (table === failing ? { data: null, error: new Error('offline') } : { data: [], error: null }),
  }) })
  assert.equal((await loadOpenAttendance(db(''), ['cook'], afternoon)).error, null)
  for (const table of ['employee_attendance_checkins', 'employee_work_mode_changes']) {
    assert.match((await loadOpenAttendance(db(table), ['cook'], afternoon)).error.message, /offline/)
  }
  const endpoint = readFileSync(new URL('../api/telegram/employee-notification.js', import.meta.url), 'utf8')
  assert.match(endpoint, /if \(attendance\.error\) throw attendance\.error/)
  assert.equal(endpoint.match(/await loadRemainingSalaryDue\(supabase, salaryProfile\)/g).length, 2)
  const page = readFileSync(new URL('../src/pages/Salaries.jsx', import.meta.url), 'utf8')
  assert.match(page, /getSalaryLedgerLoadError\(\[[^\]]*attendanceRes\], fineRes\)/)
  assert.match(page, /salaryProfile = await refreshSalaryLedger\(salaryProfile\)[\s\S]*?if \(!salaryProfile\) \{\s*setError\('loadFailed'\)\s*return/)
})
