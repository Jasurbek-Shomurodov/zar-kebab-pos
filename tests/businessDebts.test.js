import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  DEBT_KINDS,
  closeBusinessDebt,
  debtMatchesSaved,
  isMissingBusinessDebtsRpc,
  loadBusinessDebts,
  normalizeBusinessDebts,
  parseDebtAmount,
  saveBusinessDebt,
  validateDebtDraft,
} from '../src/lib/businessDebts.js'
import { readPageSource } from './helpers/sourceGuard.js'

const migration = readFileSync(new URL('../migrations/301_business_debts.sql', import.meta.url), 'utf8')
const ID_A = '11111111-1111-4111-8111-111111111111'
const ID_B = '22222222-2222-4222-8222-222222222222'

test('debts are normalized, grouped by kind and totalled from the rows shown', () => {
  const debts = normalizeBusinessDebts({
    can_edit: true,
    total: 999,
    debts: [
      { id: ID_A, creditor: ' Meat supplier ', kind: 'supplier', amount: '12000000', due_date: '2026-12-20', note: 'November delivery' },
      { id: ID_B, creditor: 'Bank', kind: 'loan', amount: 50000000, due_date: null, note: null },
      { id: 'x', creditor: 'Gone', kind: 'mystery', amount: 3000000 },
      { id: 'zero', creditor: 'Nothing left', kind: 'other', amount: 0 },
      { creditor: 'No id', kind: 'other', amount: 5 },
    ],
  })
  assert.equal(debts.canEdit, true)
  assert.deepEqual(debts.debts.map(row => [row.creditor, row.kind, row.amount, row.dueDate, row.note]), [
    ['Meat supplier', 'supplier', 12000000, '2026-12-20', 'November delivery'],
    ['Bank', 'loan', 50000000, '', ''],
    ['Gone', 'other', 3000000, '', ''],
  ])
  assert.deepEqual(debts.byKind, { supplier: 12000000, loan: 50000000, other: 3000000 })
  assert.equal(debts.total, 65000000)
  assert.deepEqual(normalizeBusinessDebts(), { canEdit: false, debts: [], byKind: { supplier: 0, loan: 0, other: 0 }, total: 0 })
})

test('a debt form is checked before it is sent', () => {
  assert.equal(parseDebtAmount('12 000 000'), 12000000)
  assert.equal(parseDebtAmount('0'), null)
  assert.equal(parseDebtAmount(''), null)
  assert.equal(parseDebtAmount('-5'), null)
  assert.equal(parseDebtAmount('1.5'), null)
  assert.equal(parseDebtAmount('100000000001'), null)

  const ok = { creditor: ' Bank ', kind: 'loan', amount: '5000000', dueDate: '', note: ' ' }
  assert.deepEqual(validateDebtDraft(ok), { value: { creditor: 'Bank', kind: 'loan', amount: 5000000, dueDate: '', note: '' } })
  assert.equal(validateDebtDraft({ ...ok, creditor: '  ' }).error, 'creditor')
  assert.equal(validateDebtDraft({ ...ok, creditor: 'x'.repeat(121) }).error, 'creditor')
  assert.equal(validateDebtDraft({ ...ok, kind: 'gift' }).error, 'kind')
  assert.equal(validateDebtDraft({ ...ok, amount: '' }).error, 'amount')
  assert.equal(validateDebtDraft({ ...ok, dueDate: 'soon' }).error, 'dueDate')
  assert.equal(validateDebtDraft({ ...ok, note: 'n'.repeat(501) }).error, 'note')
})

test('saving, closing and loading call the debt functions and reconcile a lost answer', async () => {
  const calls = []
  const answer = { can_edit: true, debts: [{ id: ID_A, creditor: 'Bank', kind: 'loan', amount: 5000000, due_date: '2026-12-31', note: '' }] }
  const dbClient = { rpc: async (name, args) => { calls.push([name, args]); return { data: answer, error: null } } }
  const debt = { id: ID_A, creditor: ' Bank ', kind: 'loan', amount: '5 000 000', dueDate: '2026-12-31', note: '' }

  const saved = await saveBusinessDebt(debt, { dbClient })
  assert.equal(saved.total, 5000000)
  await closeBusinessDebt(ID_A, { dbClient })
  await loadBusinessDebts({ dbClient })
  assert.deepEqual(calls, [
    ['save_business_debt', { p_id: ID_A, p_creditor: 'Bank', p_kind: 'loan', p_amount: 5000000, p_due_date: '2026-12-31', p_note: '' }],
    ['close_business_debt', { p_id: ID_A }],
    ['get_business_debts', undefined],
  ])
  await assert.rejects(saveBusinessDebt({ ...debt, amount: '0' }, { dbClient }), /cannot be saved/)
  await assert.rejects(saveBusinessDebt({ ...debt, id: '' }, { dbClient }), /cannot be saved/)
  await assert.rejects(loadBusinessDebts({ dbClient: { rpc: async () => ({ data: null, error: { code: 'PGRST202', message: 'missing' } }) } }), { code: 'PGRST202' })

  // After a timeout the save counts only if the stored debt is the one sent.
  assert.equal(debtMatchesSaved(saved, debt), true)
  assert.equal(debtMatchesSaved(saved, { ...debt, amount: '4000000' }), false)
  assert.equal(debtMatchesSaved(saved, { ...debt, id: ID_B }), false)
  assert.equal(debtMatchesSaved(null, debt), false)

  assert.equal(isMissingBusinessDebtsRpc({ code: 'PGRST202' }), true)
  assert.equal(isMissingBusinessDebtsRpc({ message: 'Could not find the function public.get_business_debts' }), true)
  assert.equal(isMissingBusinessDebtsRpc({ code: '42501', message: 'Financial analysis access is required' }), false)
})

test('the debts section edits through the shared helper and never deletes', () => {
  const page = readPageSource('src/pages/AccountingAnalysis.jsx')
  const section = readFileSync(new URL('../src/components/analysis/AnalysisDebts.jsx', import.meta.url), 'utf8')
  // A lost answer is reconciled against the stored debts before it counts as failed.
  assert.match(page, /saved = await loadBusinessDebts\(\)\.catch\(\(\) => null\)\s+if \(!saved \|\| !debtMatchesSaved\(saved, debt\)\) throw error/)
  assert.match(page, /if \(!saved \|\| saved\.debts\.some\(row => row\.id === id\)\) throw error/)
  // Before migration 301 the position counts no other debts; a failed read leaves them unknown.
  assert.match(page, /debtsNow\.status === 'ready' \? debtsNow\.data : debtsNow\.status === 'missing' \? normalizeBusinessDebts\(\{\}\) : null/)
  assert.match(page, /otherDebts: debtsForPosition/)
  assert.match(section, /validateDebtDraft\(draft\)/)
  assert.match(section, /<textarea className="ws-input"/)
  assert.match(section, /CalendarPicker/)
  assert.doesNotMatch(section, /window\.confirm|alert\(|console\.log|type="date"/)
  assert.doesNotMatch(`${page}\n${section}`, /from\('business_debts'\)/)
  // Kinds match the migration's check, and nothing in it deletes a debt.
  const kinds = migration.match(/kind in \(([^)]*)\)/)[1].split(',').map(part => part.trim().replace(/'/g, ''))
  assert.deepEqual(kinds, DEBT_KINDS)
  assert.doesNotMatch(migration, /delete from/i)
  assert.match(migration.trimEnd(), /notify pgrst, 'reload schema';\n\ncommit;$/)
})

test('migration 301 keeps debts behind financial analysis access and its functions', async t => {
  const { PGlite } = await import('@electric-sql/pglite')
  const db = new PGlite(); t.after(() => db.close())
  await db.exec(`
    create role anon; create role authenticated; create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
    create function public.current_staff_can_access(text) returns boolean language sql as $$ select coalesce(current_setting('test.allowed', true), 'yes') = 'yes' $$;
  `)
  await db.exec(migration)
  await db.exec(migration)

  const read = result => normalizeBusinessDebts(result.rows[0].r)
  const get = async () => read(await db.query('select public.get_business_debts() r'))
  const save = (id, creditor, kind, amount, due = null, note = '') => db.query('select public.save_business_debt($1, $2, $3, $4, $5, $6) r', [id, creditor, kind, amount, due, note])
  const close = id => db.query('select public.close_business_debt($1) r', [id])

  assert.deepEqual((await get()).debts, [])
  assert.equal((await get()).canEdit, true)

  const first = read(await save(ID_A, '  Meat supplier ', 'supplier', 12000000, '2026-12-20', ' November delivery '))
  assert.deepEqual(first.debts.map(row => [row.creditor, row.amount, row.dueDate, row.note]), [['Meat supplier', 12000000, '2026-12-20', 'November delivery']])
  // The same save again (a retry) changes nothing, not even the change time.
  const stamp = async () => (await db.query('select changed_at::text t from public.business_debts where id = $1', [ID_A])).rows[0].t
  const before = await stamp()
  await save(ID_A, 'Meat supplier', 'supplier', 12000000, '2026-12-20', 'November delivery')
  assert.equal(await stamp(), before)
  assert.equal((await get()).debts.length, 1)

  // Paying part of it: the same row, a lower amount.
  await save(ID_A, 'Meat supplier', 'supplier', 7000000, '2026-12-20', 'November delivery')
  await save(ID_B, 'Bank', 'loan', 50000000)
  const both = await get()
  assert.deepEqual(both.byKind, { supplier: 7000000, loan: 50000000, other: 0 })
  assert.equal(both.total, 57000000)
  assert.equal((await db.query('select public.get_business_debts() r')).rows[0].r.total, 57000000)

  await assert.rejects(save(null, 'x', 'loan', 1), /id is required/)
  await assert.rejects(save(ID_B, '   ', 'loan', 1), /1 to 120 characters/)
  await assert.rejects(save(ID_B, 'x'.repeat(121), 'loan', 1), /1 to 120 characters/)
  await assert.rejects(save(ID_B, 'Bank', 'gift', 1), /supplier debt, a loan or other/)
  await assert.rejects(save(ID_B, 'Bank', 'loan', 0), /between 1 and/)
  await assert.rejects(save(ID_B, 'Bank', 'loan', null), /between 1 and/)
  await assert.rejects(save(ID_B, 'Bank', 'loan', 100000000001), /between 1 and/)
  await assert.rejects(save(ID_B, 'Bank', 'loan', 1, null, 'n'.repeat(501)), /at most 500/)

  // Paid off: gone from the list, kept in the table, and closing twice is harmless.
  const afterClose = read(await close(ID_A))
  assert.deepEqual(afterClose.debts.map(row => row.id), [ID_B])
  assert.deepEqual(read(await close(ID_A)).debts.map(row => row.id), [ID_B])
  assert.equal((await db.query('select count(*)::int n from public.business_debts')).rows[0].n, 2)
  await assert.rejects(save(ID_A, 'Meat supplier', 'supplier', 1), /paid-off debt cannot be changed/)
  await assert.rejects(close('33333333-3333-4333-8333-333333333333'), /not found/)
  await assert.rejects(close(null), /id is required/)

  await db.exec("set test.allowed = 'no'")
  await assert.rejects(get(), /access is required/)
  await assert.rejects(save(ID_B, 'Bank', 'loan', 1), /access is required/)
  await assert.rejects(close(ID_B), /access is required/)
  await db.exec("set test.allowed = 'yes'")

  const grants = (await db.query(`
    select grantee, privilege_type from information_schema.role_table_grants
    where table_name = 'business_debts' and grantee in ('anon', 'authenticated') order by 1, 2`)).rows
  assert.deepEqual(grants, [{ grantee: 'authenticated', privilege_type: 'SELECT' }])
  const execs = (await db.query(`
    select routine_name, grantee from information_schema.role_routine_grants
    where routine_name in ('get_business_debts', 'save_business_debt', 'close_business_debt') and grantee in ('anon', 'authenticated', 'PUBLIC') order by 1, 2`)).rows
  assert.deepEqual(execs.map(row => row.grantee), ['authenticated', 'authenticated', 'authenticated'])
})
