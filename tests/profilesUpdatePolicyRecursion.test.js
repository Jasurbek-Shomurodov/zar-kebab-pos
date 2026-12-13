import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

const readMigration = name => readFileSync(new URL(`../migrations/${name}`, import.meta.url), 'utf8')
const migration290 = readMigration('290_profiles_read_staff_only.sql')
const migration299 = readMigration('299_profiles_update_policy_recursion.sql')

const OWNER = '00000000-0000-0000-0000-000000000001'
const VIEWER = '00000000-0000-0000-0000-000000000002'
const GUEST = '00000000-0000-0000-0000-000000000003'

async function setup() {
  const db = new PGlite()
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth;
    grant usage on schema auth to authenticated;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create table public.profiles (id uuid primary key, email text, role text, status text, full_name text, feature_access text[]);
    alter table public.profiles enable row level security;
    create policy "Authenticated: read all profiles" on public.profiles for select using (auth.uid() is not null);
    create function public.is_owner() returns boolean language sql stable security definer set search_path = public as $$
      select exists (select 1 from public.profiles where id = auth.uid() and role = 'owner' and status = 'active')
    $$;
    create policy "Owner: update any profile" on public.profiles for update using (public.is_owner()) with check (public.is_owner());
    create policy "Users: update own safe fields" on public.profiles for update
      using (auth.uid() = id)
      with check (
        role   = (select role   from public.profiles where id = auth.uid()) and
        status = (select status from public.profiles where id = auth.uid())
      );
    grant select, update on public.profiles to authenticated;
    insert into public.profiles values
      ('${OWNER}', 'owner@x', 'owner', 'active', 'Owner', null),
      ('${VIEWER}', 'viewer@x', 'viewer', 'active', 'Viewer', array['dashboard']),
      ('${GUEST}', 'guest@x', 'guest', 'pending', 'Guest', null);
  `)
  await db.exec(migration290)
  return db
}

async function asUser(db, uid, sql) {
  await db.exec(`reset role; select set_config('test.uid', '${uid}', false); set role authenticated;`)
  try {
    return await db.query(sql)
  } finally {
    await db.exec('reset role')
  }
}

test('290 alone makes profile updates fail with policy recursion (the bug 299 fixes)', async () => {
  const db = await setup()
  try {
    await assert.rejects(
      asUser(db, OWNER, `update public.profiles set feature_access = array['dashboard','tables'] where id = '${VIEWER}' returning id`),
      /infinite recursion/,
    )
  } finally {
    await db.close()
  }
})

test('after 299 the owner saves feature access and users still cannot change their own role (299)', async () => {
  const db = await setup()
  try {
    await db.exec(migration299)

    const saved = await asUser(db, OWNER, `update public.profiles set feature_access = array['dashboard','tables'] where id = '${VIEWER}' returning feature_access`)
    assert.deepEqual(saved.rows, [{ feature_access: ['dashboard', 'tables'] }])

    const renamed = await asUser(db, VIEWER, `update public.profiles set full_name = 'New name' where id = '${VIEWER}' returning full_name`)
    assert.deepEqual(renamed.rows, [{ full_name: 'New name' }])

    await assert.rejects(
      asUser(db, VIEWER, `update public.profiles set role = 'owner' where id = '${VIEWER}'`),
      /row-level security/,
    )
    await assert.rejects(
      asUser(db, GUEST, `update public.profiles set status = 'active' where id = '${GUEST}'`),
      /row-level security/,
    )

    const guestSees = await asUser(db, GUEST, 'select email from public.profiles order by email')
    assert.deepEqual(guestSees.rows.map(row => row.email), ['guest@x'])
    const viewerSees = await asUser(db, VIEWER, 'select email from public.profiles order by email')
    assert.deepEqual(viewerSees.rows.map(row => row.email), ['guest@x', 'owner@x', 'viewer@x'])
  } finally {
    await db.close()
  }
})
