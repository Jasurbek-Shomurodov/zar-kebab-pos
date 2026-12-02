import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const migration = readFileSync(new URL('../migrations/294_payroll_inactive_entry_guard.sql', import.meta.url), 'utf8')

async function setup() {
  const { PGlite } = await import('@electric-sql/pglite')
  const db = new PGlite()
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated;
    CREATE TABLE public.employee_salary_profiles (
      id integer PRIMARY KEY, is_active boolean NOT NULL DEFAULT true, ended_at date, deleted_at timestamptz
    );
    CREATE TABLE public.employee_salary_fines (
      id serial PRIMARY KEY, salary_profile_id integer, fine_date date, amount integer, source_type text
    );
    CREATE TABLE public.employee_salary_bonuses (
      id serial PRIMARY KEY, salary_profile_id integer, bonus_date date, amount integer, source_type text NOT NULL DEFAULT 'manual'
    );
    INSERT INTO public.employee_salary_profiles VALUES
      (1, true, NULL, NULL),
      (2, false, '2026-11-27', NULL),
      (3, false, '2026-07-12', '2026-07-12 19:00:00+00');
    INSERT INTO public.employee_salary_fines (salary_profile_id, fine_date, amount) VALUES (2, '2026-11-28', 20000);
  `)
  await db.exec(migration)
  return db
}

test('fines and manual bonuses need an active employee; history stays', async () => {
  const db = await setup()
  try {
    await db.query("INSERT INTO employee_salary_fines (salary_profile_id, fine_date, amount) VALUES (1, '2026-12-02', 20000)")
    await db.query("INSERT INTO employee_salary_bonuses (salary_profile_id, bonus_date, amount) VALUES (1, '2026-12-02', 50000)")
    await assert.rejects(db.query("INSERT INTO employee_salary_fines (salary_profile_id, fine_date, amount) VALUES (2, '2026-11-20', 20000)"), /salary_profile_inactive/)
    await assert.rejects(db.query("INSERT INTO employee_salary_bonuses (salary_profile_id, bonus_date, amount) VALUES (2, '2026-11-20', 50000)"), /salary_profile_inactive/)
    await assert.rejects(db.query("INSERT INTO employee_salary_fines (salary_profile_id, fine_date, amount, source_type) VALUES (3, '2026-07-10', 20000, 'late_checkin')"), /salary_profile_archived/)
    assert.equal((await db.query('SELECT count(*)::int AS n FROM employee_salary_fines WHERE salary_profile_id = 2')).rows[0].n, 1)
  } finally {
    await db.close()
  }
})

test('automatic KPI bonuses and late fines still land up to the last working day', async () => {
  const db = await setup()
  try {
    await db.query("INSERT INTO employee_salary_bonuses (salary_profile_id, bonus_date, amount, source_type) VALUES (2, '2026-11-27', 30000, 'daily_kpi')")
    await db.query("INSERT INTO employee_salary_fines (salary_profile_id, fine_date, amount, source_type) VALUES (2, '2026-11-27', 20000, 'late_checkin')")
    await assert.rejects(db.query("INSERT INTO employee_salary_bonuses (salary_profile_id, bonus_date, amount, source_type) VALUES (2, '2026-11-28', 30000, 'daily_kpi')"), /salary_entry_after_employment/)
  } finally {
    await db.close()
  }
})
