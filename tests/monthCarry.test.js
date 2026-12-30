import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { getCarriedLeft, loadCarryMonths, periodTakesCarry } from '../src/lib/monthCarry.js'
import { CARRY_START_MONTH } from '../src/lib/carryStart.js'

const month = (monthStart, cafeIncome, otherIncome, investorSupport, spent) => ({ monthStart, cafeIncome, otherIncome, investorSupport, spent })
const months = [
  month('2026-08-01', 1, 0, 900, 500),
  month('2026-09-01', 100, 5, 20, 60),
  month('2026-10-01', 100, 5, 0, 90),
  month('2026-11-01', 100, 5, 0, 130),
  month('2026-12-01', 50, 5, 40, 90),
]

test('a month opens with what the months since September 2026 left, losses included', () => {
  assert.equal(getCarriedLeft(months, '2026-12-01', { withInvestor: true }), 65 + 15 - 25)
  assert.equal(getCarriedLeft(months, '2026-12-01'), 45 + 15 - 25, 'Reports leaves investor support out')
  assert.equal(getCarriedLeft(months, '2026-10-01'), 45)
})

test('periods that do not open a month after the start have no carry', () => {
  for (const date of ['2026-12-02', '2026-09-01', '2026-06-01', '', null]) {
    assert.equal(periodTakesCarry(date), false, String(date))
    assert.equal(getCarriedLeft(months, date), null, String(date))
  }
  assert.equal(getCarriedLeft(null, '2026-12-01'), null)
  assert.equal(getCarriedLeft(months.filter(row => row.monthStart !== '2026-10-01'), '2026-12-01'), null, 'a missing month is never guessed')
})

test('the load asks for every month since the start', async () => {
  const calls = []
  const dbClient = { rpc: async (name, args) => { calls.push([name, args]); return { data: { months: [] }, error: null } } }
  await loadCarryMonths('2027-10-05', { dbClient })
  assert.deepEqual(calls, [['get_accounting_monthly_cashflow', { p_month_count: 14 }]])
})

test('Financial analysis carries bank fees too, asked for in year-long parts', async () => {
  const asked = []
  const dbClient = { rpc: async (name, args) => {
    if (name !== 'get_accounting_payment_fees') return { data: { months: [{ month_start: '2026-09-01', cafe_income: 10_000, spent: 4_000 }, { month_start: '2026-10-01' }] }, error: null }
    asked.push([args.p_date_from, args.p_date_to])
    return { data: { days: asked.length === 1 ? [{ date: '2026-09-05', terminal_fee: 150 }, { date: '2026-09-30', card_fee: 50 }] : [] }, error: null }
  } }
  assert.equal(getCarriedLeft(await loadCarryMonths('2027-10-05', { withFees: true, dbClient }), '2026-10-01', { withInvestor: true }), 5_800)
  assert.deepEqual(asked, [['2026-09-01', '2027-08-31'], ['2027-09-01', '2027-10-05']])
  const missing = { rpc: async name => (name === 'get_accounting_payment_fees' ? { data: null, error: { code: 'PGRST202', message: 'get_accounting_payment_fees' } } : dbClient.rpc(name)) }
  assert.equal(getCarriedLeft(await loadCarryMonths('2026-10-05', { withFees: true, dbClient: missing }), '2026-10-01'), 6_000)
})

test('the pages and the Investor alert start from the same month', () => {
  const sql = readFileSync(new URL('../migrations/328_owner_profit_carry_forward.sql', import.meta.url), 'utf8')
  assert.equal(CARRY_START_MONTH, '2026-09-01')
  assert.equal(sql.match(/date '2026-09-01'/g).length, 2)
})
