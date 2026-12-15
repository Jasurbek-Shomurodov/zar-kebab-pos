import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { buildSalaryHistoryCalendar, isWorkingRemotelyOn } from '../src/lib/salaryHistory.js'

const sql = name => readFileSync(new URL(`../migrations/${name}`, import.meta.url), 'utf8')
const id = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`

// A QR/Remote switch counts from its Tashkent date, never on earlier days.
test('work mode switches are effective-dated and repair past remote days', async t => {
  const db = new PGlite(); t.after(() => db.close())
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create or replace function pg_catalog.now() returns timestamptz language sql stable as
      $$select current_setting('test.now')::timestamptz$$;
    select set_config('test.now','2026-12-15T03:00:00Z',false);
    create function current_staff_can_access(text) returns boolean language sql as $$select true$$;
    create table employee_salary_profiles(id uuid primary key,joined_at date,ended_at date,deleted_at timestamptz,is_active boolean default true,works_remotely boolean default false);
    create table employee_salary_absences(id uuid primary key default gen_random_uuid(),salary_profile_id uuid not null,absence_date date not null,note text not null default '',created_by uuid,created_by_name text not null default '',created_at timestamptz default now());
    create unique index on employee_salary_absences(salary_profile_id,absence_date);
    create table employee_attendance_checkins(salary_profile_id uuid,business_date date,checked_in_at timestamptz);
    create table employee_profile_change_investor_notification_deliveries(salary_profile_id uuid,works_remotely_before boolean,works_remotely_after boolean,created_at timestamptz);
  `)
  await db.exec(sql('269_missing_checkin_absences.sql'))
  // Javoxirbek: remote from 2026-10-27 evening, back on QR 2026-12-14 06:22 Tashkent.
  await db.query(`insert into employee_salary_profiles(id,joined_at,works_remotely) values ($1,'2026-05-22',false),($2,'2026-05-22',false)`, [id(1), id(2)])
  await db.query(`insert into employee_profile_change_investor_notification_deliveries values
    ($1,false,true,'2026-10-27T16:20:05Z'),($1,true,false,'2026-12-14T01:22:05Z'),
    ($2,false,true,'2026-12-07T09:13:47Z'),($2,true,false,'2026-12-07T09:14:02Z'),($2,false,true,'2026-12-07T09:14:12Z')`, [id(1), id(2)])
  // The wrong absences the old cron recorded, plus a manual one that must stay.
  await db.query(`insert into employee_salary_absences(salary_profile_id,absence_date,note,created_by) values
    ($1,'2026-12-10','No QR check-in',null),($1,'2026-12-14','No QR check-in',null),
    ($1,'2026-12-11','Sick',$3),($2,'2026-12-07','No QR check-in',null),($2,'2026-12-06','No QR check-in',null)`, [id(1), id(2), id(99)])

  await db.exec(sql('305_employee_work_mode_history.sql'))
  const remoteOn = async (profile, date) => (await db.query('select employee_works_remotely_on($1,$2) as r', [profile, date])).rows[0].r
  const absences = async profile => (await db.query(
    "select to_char(absence_date,'YYYY-MM-DD') as d, note from employee_salary_absences where salary_profile_id=$1 order by absence_date", [profile])).rows

  await t.test('the seeded history answers the mode of each date', async () => {
    assert.equal(await remoteOn(id(1), '2026-10-26'), false)
    assert.equal(await remoteOn(id(1), '2026-10-27'), true)
    assert.equal(await remoteOn(id(1), '2026-12-13'), true)
    assert.equal(await remoteOn(id(1), '2026-12-14'), false)
    // Several toggles on one day: the last one wins for that day.
    assert.equal(await remoteOn(id(2), '2026-12-06'), false)
    assert.equal(await remoteOn(id(2), '2026-12-07'), true)
  })

  await t.test('automatic absences on remote days are restored; others stay', async () => {
    assert.deepEqual(await absences(id(1)), [
      { d: '2026-12-11', note: 'Sick' },
      { d: '2026-12-14', note: 'No QR check-in' },
    ])
    assert.deepEqual(await absences(id(2)), [{ d: '2026-12-06', note: 'No QR check-in' }])
  })

  await t.test('a re-run of past days uses that day\'s mode, not today\'s flag', async () => {
    const rows = (await db.query('select * from record_missing_checkin_absences($1)', ['2026-12-12'])).rows
    assert.deepEqual(rows.map(row => row.salary_profile_id), [])
    const onSite = (await db.query('select * from record_missing_checkin_absences($1)', ['2026-12-13'])).rows
    assert.deepEqual(onSite, [])
  })

  await t.test('a new switch starts on its Tashkent date only', async () => {
    await db.query("select set_config('test.now','2026-12-20T05:00:00Z',false)")
    await db.query('update employee_salary_profiles set works_remotely = true where id = $1', [id(1)])
    assert.equal(await remoteOn(id(1), '2026-12-19'), false)
    assert.equal(await remoteOn(id(1), '2026-12-20'), true)
    const rows = (await db.query('select * from record_missing_checkin_absences($1)', ['2026-12-19'])).rows
    // Still on QR on 2026-12-19; the other employee stays remote.
    assert.deepEqual(rows.map(row => row.salary_profile_id), [id(1)])
  })

  await t.test('staff can only read the history', async () => {
    const grants = (await db.query(`select privilege_type from information_schema.role_table_grants
      where table_name='employee_work_mode_changes' and grantee='authenticated'`)).rows.map(row => row.privilege_type)
    assert.deepEqual(grants, ['SELECT'])
  })
})

test('the salary calendar applies each switch from its date', () => {
  const changes = [
    { effective_date: '2026-10-27', works_remotely_before: false, works_remotely: true },
    { effective_date: '2026-12-14', works_remotely_before: true, works_remotely: false },
  ]
  assert.equal(isWorkingRemotelyOn('2026-10-26', changes, false), false)
  assert.equal(isWorkingRemotelyOn('2026-12-13', changes, false), true)
  assert.equal(isWorkingRemotelyOn('2026-12-14', changes, false), false)
  assert.equal(isWorkingRemotelyOn('2026-12-13', [], true), true)

  const days = buildSalaryHistoryCalendar('2026-12', [], '2026-12-15', {
    joinedAt: '2026-05-22', worksRemotely: false, remoteChanges: changes, checkins: new Map(),
  })
  const status = date => days.find(day => day.date === date).workStatus
  assert.equal(status('2026-12-13'), 'worked')
  assert.equal(status('2026-12-14'), 'noCheckin')
})
