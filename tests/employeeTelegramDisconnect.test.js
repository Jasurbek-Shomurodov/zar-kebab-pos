import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import {
  connectedTelegramLinks,
  isEmployeeTelegramConnected,
  isMissingTelegramDisconnectRpc,
} from '../src/lib/employeeTelegramRegistration.js'
import { linkExistingEmployeeTelegram } from '../api/telegram/_lib/employeeRegistration.js'

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')
const migration = read('../migrations/297_disconnect_employee_telegram.sql')
const employeesPage = read('../src/pages/Employees.jsx')
const salariesPage = read('../src/pages/Salaries.jsx')
const newEmployeeDialog = read('../src/components/NewEmployeeDialog.jsx')
const qrComponent = read('../src/components/TelegramLinkQr.jsx')

const P1 = '00000000-0000-0000-0000-0000000000a1'
const P2 = '00000000-0000-0000-0000-0000000000a2'

test('disconnect RPC removes the link for Accounting writers only, idempotently (297)', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create table public.employee_salary_telegram_links (
        salary_profile_id uuid primary key, telegram_user_id text unique, chat_id text unique,
        username text not null default '', linked_at timestamptz, link_token uuid
      );
      revoke all on public.employee_salary_telegram_links from public, anon, authenticated;
      create function public.current_staff_can_write(feature text) returns boolean language sql stable
        as $$ select feature = 'expenses' and current_setting('test.can_write', true) = 'yes' $$;
      grant execute on function public.current_staff_can_write(text) to authenticated;
      insert into public.employee_salary_telegram_links values
        ('${P1}', '555', '555', 'ali', now(), null),
        ('${P2}', '777', '777', 'vali', now(), null);
    `)
    await db.exec(migration)
    const call = async (role, canWrite, id) => {
      await db.exec(`reset role; select set_config('test.can_write', '${canWrite}', false); set role ${role};`)
      try {
        const { rows } = await db.query('select public.disconnect_employee_salary_telegram_link($1) as ok', [id])
        return rows[0].ok
      } finally {
        await db.exec('reset role')
      }
    }
    await assert.rejects(call('authenticated', 'no', P1), /Forbidden/)
    await assert.rejects(call('anon', 'yes', P1), /permission denied/)
    assert.equal(await call('authenticated', 'yes', P1), true)
    assert.equal(await call('authenticated', 'yes', P1), false)
    const { rows } = await db.query('select salary_profile_id from public.employee_salary_telegram_links')
    assert.deepEqual(rows.map(row => row.salary_profile_id), [P2])
  } finally {
    await db.close()
  }
})

test('only a link row with a bound Telegram account counts as connected', () => {
  assert.equal(isEmployeeTelegramConnected(null), false)
  // The row created when a connect token is issued is not a connection yet.
  assert.equal(isEmployeeTelegramConnected({ salary_profile_id: P1, telegram_user_id: null, linked_at: null }), false)
  assert.equal(isEmployeeTelegramConnected({ salary_profile_id: P1, telegram_user_id: '555', linked_at: null }), false)
  assert.equal(isEmployeeTelegramConnected({ salary_profile_id: P1, telegram_user_id: '555', linked_at: '2026-12-09T10:00:00Z' }), true)
  const map = connectedTelegramLinks([
    { salary_profile_id: P1, telegram_user_id: '555', linked_at: '2026-12-09T10:00:00Z' },
    { salary_profile_id: P2, telegram_user_id: null, linked_at: null },
  ])
  assert.deepEqual([...map.keys()], [P1])
  assert.equal(connectedTelegramLinks(null).size, 0)
  assert.equal(isMissingTelegramDisconnectRpc({ code: 'PGRST202' }), true)
  assert.equal(isMissingTelegramDisconnectRpc({ message: 'Could not find the function public.disconnect_employee_salary_telegram_link' }), true)
  assert.equal(isMissingTelegramDisconnectRpc({ message: 'Forbidden', code: '42501' }), false)
})

function fakeSupabase(rows) {
  return {
    from() {
      const query = { filters: [], patch: null, remove: false }
      const matches = () => rows.filter(row => query.filters.every(filter => filter(row)))
      const builder = {
        select() { return builder },
        update(patch) { query.patch = patch; return builder },
        delete() { query.remove = true; return builder },
        eq(column, value) { query.filters.push(row => row[column] === value); return builder },
        neq(column, value) { query.filters.push(row => row[column] !== value); return builder },
        gt(column, value) { query.filters.push(row => row[column] > value); return builder },
        async maybeSingle() {
          const row = matches()[0]
          if (!row) return { data: null, error: null }
          if (query.patch) Object.assign(row, query.patch)
          return { data: { ...row }, error: null }
        },
        then(resolve) {
          if (query.remove) for (const row of matches()) rows.splice(rows.indexOf(row), 1)
          resolve({ data: null, error: null })
        },
      }
      return builder
    },
  }
}

const TOKEN = '0f8fad5b-d9cb-469f-a165-70867728950e'
const NOW = new Date('2026-12-09T10:00:00Z')
const LATER = '2026-12-09T10:30:00.000Z'
const USER = { id: 555, username: 'ali' }
const CHAT = { id: 555 }

test('scanning an existing employee QR binds the account and clears the one-time token', async () => {
  const link = { salary_profile_id: P1, link_token: TOKEN, link_token_expires_at: LATER, telegram_user_id: null, chat_id: null }
  const rows = [link]
  assert.deepEqual(await linkExistingEmployeeTelegram(fakeSupabase(rows), { token: TOKEN, user: USER, chat: CHAT, now: NOW }), { status: 'linked', salaryProfileId: P1 })
  assert.equal(link.telegram_user_id, '555')
  assert.equal(link.chat_id, '555')
  assert.equal(link.username, 'ali')
  assert.equal(link.link_token, null)
  assert.equal(link.linked_at, NOW.toISOString())
  // Single use: the same token cannot bind again.
  assert.deepEqual(await linkExistingEmployeeTelegram(fakeSupabase(rows), { token: TOKEN, user: USER, chat: CHAT, now: NOW }), { status: 'not_found' })
})

test('scanning refuses an account that belongs to another active employee, and frees an archived one', async () => {
  const expired = [{ salary_profile_id: P1, link_token: TOKEN, link_token_expires_at: '2026-12-09T09:00:00.000Z' }]
  assert.deepEqual(await linkExistingEmployeeTelegram(fakeSupabase(expired), { token: TOKEN, user: USER, chat: CHAT, now: NOW }), { status: 'not_found' })

  const target = { salary_profile_id: P1, link_token: TOKEN, link_token_expires_at: LATER, telegram_user_id: null, chat_id: null }
  const active = [target, { salary_profile_id: P2, telegram_user_id: '555', chat_id: '555', salary_profile: { deleted_at: null } }]
  assert.deepEqual(await linkExistingEmployeeTelegram(fakeSupabase(active), { token: TOKEN, user: USER, chat: CHAT, now: NOW }), { status: 'already_linked' })
  assert.equal(target.telegram_user_id, null)
  assert.equal(target.link_token, TOKEN)

  const archived = [
    { salary_profile_id: P1, link_token: TOKEN, link_token_expires_at: LATER, telegram_user_id: null, chat_id: null },
    { salary_profile_id: P2, telegram_user_id: '555', chat_id: '555', salary_profile: { deleted_at: '2026-11-01T00:00:00Z' } },
  ]
  assert.equal((await linkExistingEmployeeTelegram(fakeSupabase(archived), { token: TOKEN, user: USER, chat: CHAT, now: NOW })).status, 'linked')
  assert.deepEqual(archived.map(row => row.salary_profile_id), [P1])
})

test('Employees connects with a QR, waits for Start, and disconnects through the RPC after an inline confirm', () => {
  assert.match(employeesPage, /rpc\('disconnect_employee_salary_telegram_link'/)
  assert.ok(!/window\.confirm|\balert\(/.test(employeesPage))
  const disconnect = employeesPage.slice(employeesPage.indexOf('async function disconnectEmployeeTelegram'), employeesPage.indexOf('async function copyEmployeeTelegramLink'))
  // First press only opens the confirmation.
  assert.ok(disconnect.indexOf('setTelegramDisconnect({ employeeId: employee.id, busy: false })') < disconnect.indexOf("rpc('disconnect_employee_salary_telegram_link'"))
  // The link row exists as soon as a token is issued; polling must wait for a bound account.
  assert.match(employeesPage, /if \(cancelled \|\| !isEmployeeTelegramConnected\(data\)\) return/)
  assert.match(employeesPage, /connectedTelegramLinks\(telegramLinkRes\.data\)/)
  assert.match(employeesPage, /<TelegramLinkQr url=\{telegramInvite\.url\}/)
  for (const key of ['telegramDisconnect', 'telegramDisconnectConfirm', 'telegramDisconnectYes', 'telegramDisconnectFailed', 'telegramDisconnectMigration', 'telegramAccountLinked']) {
    assert.equal(employeesPage.split(`${key}:`).length - 1, 3, key)
  }
})

test('every Telegram connect link is shown as a locally rendered QR code', () => {
  assert.match(salariesPage, /<TelegramLinkQr url=\{telegramInviteUrl\}/)
  assert.match(newEmployeeDialog, /<TelegramLinkQr url=\{registration\.url\}/)
  for (const source of [salariesPage, newEmployeeDialog]) {
    assert.equal(source.split('telegramQrAlt:').length - 1, 3)
  }
  assert.match(qrComponent, /import\('qrcode'\)/)
  assert.ok(!/https?:\/\/(?!t\.me)/.test(qrComponent.replace(/\/\/.*$/gm, '')))
  assert.match(qrComponent, /<Shimmer /)
})
