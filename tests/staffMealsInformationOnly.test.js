import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

import { summarizeExpenses, summarizeExpenseCashflowFromIncome, getNetIncome, isEmployeeMealRow } from '../src/lib/expenses.js'
import { SPENDING_GROUPS, buildAccountingTrend, buildDailySpending, buildDayMoneyFlow, buildMonthlySpending } from '../src/lib/accountingAnalysis.js'
import { buildOwnerProfitMonths, normalizeOwnerProfitData } from '../src/lib/ownerProfit.js'
import { buildInvestorQueueMessage } from '../api/telegram/_lib/ingredientNotifications.js'

// Staff eat food bought through Daily Bazaar, and every Bazaar purchase is a
// recorded expense. The calculated meal total (rate x employees present) is
// therefore information in every money-based figure, never a second cost.

const migration = readFileSync(new URL('../migrations/296_staff_meals_information_only.sql', import.meta.url), 'utf8')
const bazaar = { id: 'b1', entry_type: 'expense', expense_date: '2026-11-03', category: 'products_bazaar', payment_method: 'cash', amount: 900 }
const meal = { id: 'employee-meals-2026-11-03', entry_type: 'expense', expense_date: '2026-11-03', category: 'employee_meals', payment_method: 'calculated', amount: 250, is_employee_meal_estimate: true }

test('expense totals leave calculated meals out and report them on their own', () => {
  const summary = summarizeExpenses([bazaar, meal])
  assert.equal(summary.total, 900)
  assert.equal(summary.count, 1)
  assert.deepEqual(summary.byCategory, { products_bazaar: 900 })
  assert.deepEqual(summary.byMethod, { cash: 900 })
  assert.equal(summary.employeeMeals, 250)
  assert.equal(isEmployeeMealRow({ category: 'employee_meals' }), true)
  assert.equal(isEmployeeMealRow(bazaar), false)
  assert.equal(getNetIncome(2_000, [bazaar, meal]), 1_100)
  assert.equal(summarizeExpenseCashflowFromIncome({ cash: 2_000 }, [bazaar, meal]).byMethod.cash.left, 1_100)
})

test('Financial analysis keeps meals out of spending totals, groups and payments', () => {
  assert.deepEqual(SPENDING_GROUPS, ['salaries', 'bazaar', 'other'])
  const [day] = buildDailySpending([bazaar, meal], '2026-11-03', '2026-11-03')
  assert.deepEqual({ total: day.total, bazaar: day.bazaar, meals: day.meals }, { total: 900, bazaar: 900, meals: 250 })
  const [bucket] = buildAccountingTrend([{ key: 'w', dateFrom: '2026-11-01', dateTo: '2026-11-07' }], { w: { cafeIncome: 2_000 } }, [bazaar, meal])
  assert.equal(bucket.spent, 900)
  assert.equal(bucket.left, 1_100)
  const flow = buildDayMoneyFlow({ cafe_income: 2_000 }, [bazaar, meal], '2026-11-03')
  assert.deepEqual(flow.payments.map(payment => payment.id), ['b1'])
  assert.deepEqual(flow.categories.map(category => category.key), ['products_bazaar'])
  // Before migration 296 the monthly breakdown RPC still sends meals.
  const monthly = buildMonthlySpending([
    { monthStart: '2026-11-01', category: 'products_bazaar', amount: 900 },
    { monthStart: '2026-11-01', category: 'employee_meals', amount: 250 },
  ], ['2026-11-01'])
  assert.equal(monthly.total, 900)
  assert.deepEqual(monthly.categories.map(category => category.key), ['products_bazaar'])
})

test('owner profit stops subtracting meals once the database reports the new basis', () => {
  const raw = {
    today: '2026-12-08',
    closes: [
      { month_start: '2026-09-01', cafe_income: 1_000, recorded_expenses: 400, employee_meals: 90, salary_earned: 300, owner_profit: 210, settled_amount: 210, meals_deducted: true },
    ],
    open_months: [
      { month_start: '2026-10-01', cafe_income: 2_000, recorded_expenses: 800, employee_meals: 100, meal_correction: 90 },
      { month_start: '2026-11-01', cafe_income: 3_000, recorded_expenses: 900, employee_meals: 80, meal_correction: 0 },
    ],
  }
  const before = normalizeOwnerProfitData(raw)
  assert.equal(before.mealsAreInformation, false)
  const legacyRows = buildOwnerProfitMonths({ ...before, today: before.today })
  // Until 296 is applied the preview matches what the old close would save.
  assert.equal(legacyRows[1].ownerProfit, 2_000 - 800 - 100)
  assert.equal(legacyRows[1].mealCorrection, 0)

  const after = normalizeOwnerProfitData({ ...raw, meal_basis: 'information' })
  assert.equal(after.mealsAreInformation, true)
  const rows = buildOwnerProfitMonths({ ...after, today: after.today })
  const [september, october, november] = rows
  // The closed month stays exactly as it was frozen.
  assert.equal(september.mealsDeducted, true)
  assert.equal(september.ownerProfit, 210)
  assert.equal(september.costs, 400 + 90 + 300)
  // The oldest open month takes back what the closed months subtracted.
  assert.equal(october.mealsDeducted, false)
  assert.equal(october.costs, 800)
  assert.equal(october.mealCorrection, 90)
  assert.equal(october.ownerProfit, 2_000 - 800 + 90)
  assert.equal(october.settledAmount, october.ownerProfit)
  assert.equal(october.employeeMeals, 100, 'still shown for information')
  assert.equal(november.ownerProfit, 3_000 - 900)
  // A close saved after 296 carries its own flags.
  const closed = normalizeOwnerProfitData({ closes: [{ month_start: '2026-10-01', cafe_income: 2_000, recorded_expenses: 800, employee_meals: 100, meals_deducted: false, meal_correction: 90, owner_profit: 1_290 }] }).closes[0]
  assert.equal(closed.mealsDeducted, false)
  assert.equal(buildOwnerProfitMonths({ closes: [closed] })[0].costs, 800)
})

test('Investor close message shows meals as information after 296 and the one-time correction', () => {
  const base = { event_type: 'month_closed', month_start: '2026-10-01', cafe_income: 2_000, other_income: 0, recorded_expenses: 800, legacy_paid_bonuses: 0, employee_meals: 100, salary_earned: 300, investor_support: 0, owner_profit: 990, settled_amount: 990, actor_name: 'Owner', changed_at: '2026-12-08T10:00:00Z' }
  const legacy = buildInvestorQueueMessage(base)
  assert.match(legacy, /Питание сотрудников: −100/)
  const current = buildInvestorQueueMessage({ ...base, meals_deducted: false, meal_correction: 90 })
  assert.doesNotMatch(current, /Питание сотрудников: −/)
  assert.match(current, /Возврат питания, вычтенного дважды в прошлых месяцах: \+90/)
  assert.match(current, /Питание сотрудников \(справочно, уже в расходах базара\): 100/)
})

test('migration 296 drops meals from the remainder, cash flow and breakdown but keeps the snapshots', () => {
  assert.match(migration, /'balance', cafe_income \+ recorded_income - recorded_expenses - salary_payments - legacy_paid_bonuses - owner_settled,/)
  assert.match(migration, /'employee_meals', employee_meals,/)
  const cashflow = migration.slice(migration.indexOf('function public.get_accounting_monthly_cashflow'), migration.indexOf('function public.get_accounting_monthly_breakdown'))
  assert.match(cashflow, /coalesce\(e\.recorded_expenses, 0\) \+ coalesce\(s\.salary_payments, 0\) \+ coalesce\(b\.legacy_paid_bonuses, 0\) as spent,/)
  assert.doesNotMatch(cashflow.replace(/^--.*$/gm, ''), /meal/)
  const breakdown = migration.slice(migration.indexOf('function public.get_accounting_monthly_breakdown'))
  assert.doesNotMatch(breakdown, /employee_daily_meal_expenses|employee_meals/)
  // Snapshots, their close lock and the recipe-based daily summary are untouched.
  assert.doesNotMatch(migration, /(alter|drop|delete from|update|truncate)\s+(table\s+)?public\.employee_daily_meal_expenses/i)
  assert.doesNotMatch(migration, /update public\.accounting_month_closes|delete from public\.accounting_month_closes/i)
  assert.match(migration, /raise exception 'meal_days_pending'/)
  assert.match(migration, /if not public\.is_owner\(\) then\s+raise exception 'owner_required'/)
})

test('migration 296 keeps closed months frozen and returns their meals once, in the next close', async () => {
  const db = new PGlite()
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth;
    create function auth.uid() returns uuid language sql as $$ select '00000000-0000-0000-0000-000000000001'::uuid $$;
    create table public.profiles (id uuid primary key, full_name text, email text);
    insert into public.profiles values ('00000000-0000-0000-0000-000000000001', 'Owner', 'o@example.test');
    create table public.employee_kpi_rules (effective_from date);
    create table public.employee_daily_kpi_runs (business_date date);
    create table public.employee_salary_profiles (joined_at date);
    create table public.employee_daily_meal_expenses (business_date date, total_amount bigint);
    create table public.expenses (expense_date date, amount numeric, entry_type text, category text);
    create function public.is_owner() returns boolean language sql as $$ select true $$;
    create function public.current_staff_can_access_any(text[]) returns boolean language sql as $$ select true $$;
    create function public.accounting_first_active_month() returns date language sql as $$ select '2026-08-01'::date $$;
    -- The closes table as migration 257 made it.
    create table public.accounting_month_closes (
      id uuid primary key default gen_random_uuid(),
      month_start date not null unique,
      cafe_income bigint not null, other_income bigint not null, investor_support bigint not null,
      recorded_expenses bigint not null, legacy_paid_bonuses bigint not null, employee_meals bigint not null,
      salary_earned bigint not null, salary_breakdown jsonb not null default '[]'::jsonb,
      owner_profit bigint not null, settled_amount bigint not null,
      request_id uuid not null unique, closed_by uuid, closed_by_name text, closed_at timestamptz not null default now()
    );
    insert into public.accounting_month_closes (month_start, cafe_income, other_income, investor_support, recorded_expenses, legacy_paid_bonuses, employee_meals, salary_earned, owner_profit, settled_amount, request_id) values
      ('2026-08-01', 1000, 0, 0, 400, 0, 60, 300, 240, 240, gen_random_uuid()),
      ('2026-09-01', 1000, 0, 0, 400, 0, 90, 300, 210, 210, gen_random_uuid());
    -- Live components for the open months: October has 100 of calculated meals.
    create function public.accounting_month_components(p_from date, p_to date)
    returns table (month_start date, cafe_income bigint, other_income bigint, investor_support bigint, recorded_expenses bigint, legacy_paid_bonuses bigint, employee_meals bigint)
    language sql as $$
      select m::date, 2000::bigint, 0::bigint, 50::bigint, 800::bigint, 0::bigint, 100::bigint
      from generate_series(p_from, p_to, interval '1 month') m
    $$;
  `)
  await db.exec(migration)

  const closes = async () => (await db.query('select month_start::text, owner_profit, settled_amount, meals_deducted, meal_correction from public.accounting_month_closes order by month_start')).rows
  assert.deepEqual(await closes(), [
    { month_start: '2026-08-01', owner_profit: 240, settled_amount: 240, meals_deducted: true, meal_correction: 0 },
    { month_start: '2026-09-01', owner_profit: 210, settled_amount: 210, meals_deducted: true, meal_correction: 0 },
  ])

  const correction = async month => Number((await db.query('select public.accounting_meal_correction($1::date) as value', [month])).rows[0].value)
  assert.equal(await correction('2026-10-01'), 150)
  assert.equal(await correction('2026-11-01'), 0)
  assert.equal(await correction('2026-09-01'), 0)

  const reader = (await db.query('select public.get_accounting_owner_profit() as data')).rows[0].data
  assert.equal(reader.meal_basis, 'information')
  assert.equal(reader.closes[1].meals_deducted, true)
  const october = reader.open_months.find(month => month.month_start === '2026-10-01')
  assert.equal(october.meal_correction, 150)
  assert.equal(reader.open_months.find(month => month.month_start === '2026-11-01').meal_correction, 0)

  const closed = (await db.query(`select public.close_accounting_month('2026-10-01', 300, '[{"earned": 300}]'::jsonb, gen_random_uuid()) as data`)).rows[0].data
  // 2000 income - 800 expenses - 300 salary + 150 returned; meals (100) not subtracted.
  assert.equal(closed.owner_profit, 1050)
  assert.equal(closed.settled_amount, 1100)
  assert.equal(closed.employee_meals, 100)
  assert.equal(closed.meals_deducted, false)
  assert.equal(closed.meal_correction, 150)
  // The correction is given once: it stays with October and never moves on.
  assert.equal(await correction('2026-10-01'), 150)
  assert.equal(await correction('2026-11-01'), 0)
  const november = (await db.query(`select public.close_accounting_month('2026-11-01', 300, '[{"earned": 300}]'::jsonb, gen_random_uuid()) as data`)).rows[0].data
  assert.equal(november.owner_profit, 900)
  assert.equal(november.meal_correction, 0)
  await db.close()
})
