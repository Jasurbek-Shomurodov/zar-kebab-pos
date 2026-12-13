import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { buildCompletedOrderGroupMessage, mergeCompletedOrders } from '../api/telegram/_lib/orderStatusMessages.js'
import { attachSalaryEmployeeNames } from '../api/telegram/order-status.js'

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')
const migration = read('../migrations/298_order_salary_payer_names.sql')

test('the Telegram completed-order message names whose salary paid the bill', () => {
  const order = mergeCompletedOrders([
    { id: 'o1', table_name: 'Stol 2', payment_status: 'paid', subtotal: 40000, total: 40000, payment_method: 'salary', payments: [{ method: 'salary', amount: 40000 }], salary_employee_name: 'Aziz Karimov' },
    { id: 'o2', table_name: 'Stol 2', payment_status: 'paid', subtotal: 10000, total: 10000, payment_method: 'salary', payments: [{ method: 'salary', amount: 10000 }], salary_employee_name: 'Aziz Karimov' },
  ])
  const message = buildCompletedOrderGroupMessage(order)
  assert.match(message, /Оплата: Из зарплаты \(Aziz Karimov\) 50 000 UZS/)

  const unnamed = buildCompletedOrderGroupMessage({ table_name: 'Stol 2', payment_status: 'paid', subtotal: 5000, total: 5000, payments: [{ method: 'salary', amount: 5000 }] })
  assert.match(unnamed, /Оплата: Из зарплаты 5 000 UZS/)
})

test('order-status attaches the employee name from the salary settlement, names only', async () => {
  const calls = []
  const supabase = {
    from(table) {
      const query = {
        select(columns) { calls.push({ table, columns }); return query },
        overlaps(column, ids) { calls.push({ column, ids }); return Promise.resolve({ data: [{ order_ids: ['o1', 'o2'], employee: { employee_name: 'Aziz Karimov' } }], error: null }) },
      }
      return query
    },
  }
  const orders = await attachSalaryEmployeeNames(supabase, [
    { id: 'o1', payment_method: 'salary', payments: [{ method: 'salary', amount: 1 }] },
    { id: 'o3', payment_method: 'cash', payments: [{ method: 'cash', amount: 1 }] },
  ])
  assert.equal(orders[0].salary_employee_name, 'Aziz Karimov')
  assert.equal(orders[1].salary_employee_name, undefined)
  assert.equal(calls[0].table, 'order_salary_settlements')
  assert.doesNotMatch(calls[0].columns, /amount|balance|rate/)
  assert.deepEqual(calls[1].ids, ['o1'])

  const untouched = await attachSalaryEmployeeNames({ from() { throw new Error('no lookup for cash bills') } }, [{ id: 'o3', payment_method: 'cash' }])
  assert.equal(untouched[0].salary_employee_name, undefined)
})

test('get_order_salary_payers returns employee names for readers of orders only (298)', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create table public.employee_salary_profiles (id uuid primary key, employee_name text not null default '');
      create table public.order_salary_settlements (
        request_id uuid primary key, salary_profile_id uuid not null references public.employee_salary_profiles(id), order_ids text[] not null
      );
      create table public.allowed (ok boolean);
      insert into public.allowed values (true);
      create function public.current_staff_can_access_any(keys text[]) returns boolean language sql as $$ select ok from public.allowed $$;
      insert into public.employee_salary_profiles values ('00000000-0000-0000-0000-0000000000a1', 'Aziz Karimov'), ('00000000-0000-0000-0000-0000000000a2', '');
      insert into public.order_salary_settlements values
        ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', array['o1','o2']),
        ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000a2', array['o9']);
    `)
    await db.exec(migration.replace(/notify pgrst[^;]*;/, ''))

    const { rows } = await db.query(`select * from public.get_order_salary_payers(array['o2','o9','o5']) order by order_id`)
    assert.deepEqual(rows, [{ order_id: 'o2', employee_name: 'Aziz Karimov' }, { order_id: 'o9', employee_name: '—' }])
    assert.deepEqual(Object.keys(rows[0]).sort(), ['employee_name', 'order_id'])

    await db.exec('update public.allowed set ok = false')
    await assert.rejects(db.query(`select * from public.get_order_salary_payers(array['o1'])`), /Order access is required/)
  } finally {
    await db.close()
  }
  assert.match(migration, /revoke all on function public\.get_order_salary_payers\(text\[\]\) from public, anon, authenticated/)
})

test('the app shows the salary payer next to "From salary" on order lists, the order drawer and the receipt', () => {
  const badges = read('../src/components/reports/reportPrimitives.jsx')
  const receipt = read('../src/pages/Receipt.jsx')
  const cashier = read('../src/pages/CashierTables.jsx')
  const helper = read('../src/lib/orderSalaryPayers.js')
  assert.match(badges, /useOrderSalaryPayers\(order \? \[order\] : \[\]\)/)
  assert.match(badges, /payerName=\{salaryPayer\}/)
  assert.match(receipt, /useSalaryPayersForOrderIds\(data\?\.salaryOrderIds\)/)
  assert.match(cashier, /useOrderSalaryPayers\(orders\)/)
  assert.match(helper, /rpc\('get_order_salary_payers'/)
  // Language changes never refetch: the lookup depends on order ids only.
  assert.match(helper, /\}, \[key\]\)/)
})

test('salary payer helpers join names per bill row and tolerate a missing RPC', async () => {
  const { supabase } = await import('../src/lib/supabase.js')
  const { loadOrderSalaryPayers, orderHasSalaryTender, orderRowIds, salaryPayerName } = await import('../src/lib/orderSalaryPayers.js')

  assert.equal(orderHasSalaryTender({ payments: [{ method: 'salary', amount: 5000 }] }), true)
  assert.equal(orderHasSalaryTender({ payments: [{ method: 'cash', amount: 5000 }] }), false)
  assert.deepEqual(orderRowIds({ id: 'a', _mergedIds: ['a', 'b'] }), ['a', 'b'])
  assert.deepEqual(orderRowIds({ id: 'a' }), ['a'])

  const originalRpc = supabase.rpc
  try {
    const calls = []
    supabase.rpc = async (name, args) => {
      calls.push({ name, args })
      return { data: [{ order_id: 'a', employee_name: 'Zarina' }, { order_id: 'b', employee_name: 'Aziz Karimov' }, { order_id: 'b', employee_name: 'Aziz Karimov' }], error: null }
    }
    const payers = await loadOrderSalaryPayers(['a', 'b', 'a', null])
    assert.deepEqual(calls, [{ name: 'get_order_salary_payers', args: { requested_order_ids: ['a', 'b'] } }])
    assert.equal(salaryPayerName(payers, { id: 'a', _mergedIds: ['a', 'b'] }), 'Aziz Karimov, Zarina')
    assert.equal(salaryPayerName(payers, { id: 'c' }), '')
    assert.equal((await loadOrderSalaryPayers([])).size, 0)

    supabase.rpc = async () => ({ data: null, error: { code: 'PGRST202', message: 'missing' } })
    assert.equal((await loadOrderSalaryPayers(['a'])).size, 0)

    supabase.rpc = async () => ({ data: null, error: { code: '42501', message: 'Order access is required' } })
    await assert.rejects(loadOrderSalaryPayers(['a']), { code: '42501' })
  } finally {
    supabase.rpc = originalRpc
  }
})
