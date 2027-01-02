import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

const read = file => readFileSync(new URL(`../migrations/${file}`, import.meta.url), 'utf8')
const MIGRATION = '329_keep_actor_ids_on_account_deletion.sql'

// The real guard functions, cut from the migrations that own them.
function guardSql(file, name) {
  const sql = read(file)
  const start = sql.search(new RegExp(`create (or replace )?function public\\.${name}\\(`))
  assert.ok(start >= 0, `${name} not found in ${file}`)
  const open = sql.indexOf('$$', start)
  return `${sql.slice(start, sql.indexOf('$$', open + 2) + 2)};`
}

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
// One account per reason the deletion used to fail.
const ACCOUNTS = {
  opener: id(1), ruleCreator: id(2), rateCreator: id(3), bazaarCreator: id(4), salaryPayer: id(5), salaryCashier: id(6),
}
const TABLES = ['employee_kpi_rules', 'employee_salary_rates', 'employee_salary_payments', 'expenses', 'order_payments', 'orders']

async function setup() {
  const db = new PGlite()
  await db.exec(`
    create schema auth;
    create function auth.uid() returns uuid language sql as 'select null::uuid';
    create table auth.users (id uuid primary key);
    create table public.profiles (id uuid primary key references auth.users(id) on delete cascade);
    create table public.employee_daily_kpi_runs (business_date date);
    create table public.employee_daily_kpi_results (rule_id int);
    create table public.bazaar_purchases (expense_id int);
    create table public.order_salary_settlements (payment_id int, salary_profile_id int, actor_id uuid, request jsonb, result jsonb, order_ids int[]);
    create table public.employee_kpi_rules (id int primary key, effective_from date,
      order_opener_profile_id uuid references public.profiles(id) on delete restrict,
      created_by uuid references public.profiles(id) on delete set null, created_by_name text);
    create table public.employee_salary_rates (id int primary key, effective_from date,
      created_by uuid references public.profiles(id) on delete set null);
    create table public.employee_salary_payments (id int primary key, salary_profile_id int, amount int, payment_method text,
      created_by uuid references public.profiles(id) on delete set null, created_by_name text);
    create table public.expenses (id int primary key, entry_type text, category text, amount int,
      created_by uuid references public.profiles(id) on delete set null, created_by_name text);
    create table public.order_payments (id int primary key, order_id int, method text, amount int,
      created_by uuid references auth.users(id) on delete set null);
    create table public.orders (id int primary key, total int,
      opened_by uuid references public.profiles(id) on delete set null, opened_by_name text);
  `)
  for (const account of Object.values(ACCOUNTS)) {
    await db.query('insert into auth.users values ($1)', [account])
    await db.query('insert into profiles values ($1)', [account])
  }
  await db.exec(`
    insert into employee_kpi_rules values
      (1, '2026-10-24', '${ACCOUNTS.opener}', null, 'Manager'), (2, '2026-10-24', null, '${ACCOUNTS.ruleCreator}', 'Manager');
    insert into employee_daily_kpi_results values (1), (2);
    insert into employee_daily_kpi_runs values ('2026-12-01');
    insert into employee_salary_rates values (1, '2026-09-01', '${ACCOUNTS.rateCreator}');
    insert into expenses values (1, 'expense', 'products_bazaar', 500, '${ACCOUNTS.bazaarCreator}', 'Manager');
    insert into employee_salary_payments values (1, 1, 700, 'salary', '${ACCOUNTS.salaryPayer}', 'Manager');
    insert into order_payments values (1, 1, 'salary', 700, '${ACCOUNTS.salaryCashier}');
    insert into orders values (1, 900, '${ACCOUNTS.opener}', 'Shahzod');
  `)
  for (const [file, name, table] of [
    ['129_daily_kpi_bonuses.sql', 'protect_used_employee_kpi_rule', 'employee_kpi_rules'],
    ['147_financial_report_history_snapshots.sql', 'protect_kpi_rule_finalized_period', 'employee_kpi_rules'],
    ['207_salary_rate_date_window.sql', 'enforce_salary_rate_date_window', 'employee_salary_rates'],
    ['097_daily_bazaar.sql', 'prevent_direct_structured_bazaar_expense_mutation', 'expenses'],
    ['210_order_salary_settlement.sql', 'guard_order_salary_settlement', 'employee_salary_payments'],
    ['210_order_salary_settlement.sql', 'guard_order_salary_settlement', 'order_payments'],
  ]) {
    await db.exec(guardSql(file, name).replace(/^create function/, 'create or replace function'))
    await db.exec(`create trigger ${name} before update on public.${table} for each row execute function public.${name}()`)
  }
  return db
}

const snapshot = async db => Object.fromEntries(await Promise.all(
  TABLES.map(async table => [table, (await db.query(`select * from ${table} order by id`)).rows])
))

test('a team account with KPI, salary, Bazaar or payment history can be deleted without rewriting that history', async () => {
  const db = await setup()
  try {
    for (const [reason, account] of Object.entries(ACCOUNTS)) {
      await assert.rejects(db.query('delete from auth.users where id=$1', [account]), undefined, `${reason} was blocked before 329`)
    }
    const before = await snapshot(db)

    await db.exec(read(MIGRATION))
    await db.exec(read(MIGRATION))
    for (const account of Object.values(ACCOUNTS)) await db.query('delete from auth.users where id=$1', [account])

    assert.deepEqual((await db.query('select * from auth.users')).rows, [])
    assert.deepEqual((await db.query('select * from profiles')).rows, [])
    const after = await snapshot(db)
    // Only the live link on the order is cleared; the name and amounts stay.
    assert.deepEqual(after.orders, [{ ...before.orders[0], opened_by: null }])
    assert.deepEqual({ ...after, orders: null }, { ...before, orders: null })
  } finally {
    await db.close()
  }
})

test('the history guards stay strict after the account links are gone', async () => {
  const db = await setup()
  try {
    await db.exec(read(MIGRATION))
    for (const table of ['employee_kpi_rules', 'employee_salary_rates', 'employee_salary_payments', 'expenses', 'order_payments']) {
      await assert.rejects(db.exec(`update ${table} set created_by = null`), undefined, `${table} must still reject edits`)
    }
  } finally {
    await db.close()
  }
})
