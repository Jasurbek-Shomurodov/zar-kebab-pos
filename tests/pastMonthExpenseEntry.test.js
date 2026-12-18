import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DEFAULT_SETTINGS } from '../src/store/reducerHelpers.js'
import { settingsReducer } from '../src/store/settingsReducer.js'

function source(path) {
  return readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
}

async function withDb(run) {
  const { PGlite } = await import('@electric-sql/pglite')
  const db = new PGlite()
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated;
      CREATE FUNCTION public.is_owner() RETURNS boolean LANGUAGE sql STABLE
        AS $$ SELECT coalesce(current_setting('test.owner', true), '') = 'on' $$;
      CREATE TABLE public.business_settings (id text PRIMARY KEY, monthly_rent_uzs bigint, updated_at timestamptz);
      INSERT INTO public.business_settings (id) VALUES ('default');
      CREATE TABLE public.expenses (id serial PRIMARY KEY, entry_type text NOT NULL, expense_date date NOT NULL);
    `)
    await db.exec(source('migrations/166_expense_backdate_limit.sql'))
    await db.exec(source('migrations/308_owner_past_month_expense_entry.sql'))
    await run(db)
  } finally {
    await db.close()
  }
}

const asOwner = db => db.exec("SET test.owner = 'on'")
const asStaff = db => db.exec("SET test.owner = 'off'")
const oldDate = "(timezone('Asia/Tashkent', now()))::date - 40"
const insertOld = (db, type = 'expense') => db.exec(`INSERT INTO public.expenses (entry_type, expense_date) VALUES ('${type}', ${oldDate})`)

test('the switch is off by default and only the owner can change it', async () => {
  assert.equal(DEFAULT_SETTINGS.pastMonthExpenseEntry, false)
  await withDb(async db => {
    const flag = async () => (await db.query("SELECT past_month_expense_entry AS v FROM public.business_settings WHERE id = 'default'")).rows[0].v
    assert.equal(await flag(), false)

    await asStaff(db)
    await assert.rejects(db.query('SELECT public.set_past_month_expense_entry(true)'), /owner_required/)
    await assert.rejects(db.exec("UPDATE public.business_settings SET past_month_expense_entry = true WHERE id = 'default'"), /owner_required/)
    // Other settings still save for non-owners.
    await db.exec("UPDATE public.business_settings SET monthly_rent_uzs = 1 WHERE id = 'default'")
    assert.equal(await flag(), false)

    await asOwner(db)
    await db.query('SELECT public.set_past_month_expense_entry(true)')
    assert.equal(await flag(), true)
    await db.query('SELECT public.set_past_month_expense_entry(false)')
    assert.equal(await flag(), false)
  })
})

test('the owner can backdate expenses only while the switch is on; staff never can', async () => {
  await withDb(async db => {
    await asOwner(db)
    await assert.rejects(insertOld(db), /Expense date must be on or after/)
    await db.query('SELECT public.set_past_month_expense_entry(true)')
    await insertOld(db)

    await asStaff(db)
    await assert.rejects(insertOld(db), /Expense date must be on or after/)
    await insertOld(db, 'income')

    await asOwner(db)
    await db.query('SELECT public.set_past_month_expense_entry(false)')
    await assert.rejects(insertOld(db), /Expense date must be on or after/)
  })
})

test('closed months stay guarded and the UI follows the owner switch', () => {
  const migration = source('migrations/308_owner_past_month_expense_entry.sql')
  assert.doesNotMatch(migration, /(function|trigger)( if exists)? (public\.)?guard_closed_accounting_month/i, '308 must not touch the closed-month guard')

  globalThis.localStorage ??= { setItem() {} }
  const next = settingsReducer({ settings: { ...DEFAULT_SETTINGS } }, { type: 'SET_PAST_MONTH_EXPENSE_ENTRY', payload: true })
  assert.equal(next.settings.pastMonthExpenseEntry, true)

  assert.match(source('src/lib/db.js'), /pastMonthExpenseEntry: row\.past_month_expense_entry === true/)
  assert.match(source('src/lib/db.js'), /rpc\('set_past_month_expense_entry', \{ p_enabled: action\.payload === true \}\)/)
  const expenses = source('src/pages/Expenses.jsx')
  assert.match(expenses, /pastMonthExpenseEntryOpen = role === 'owner' && state\.settings\?\.pastMonthExpenseEntry === true/)
  assert.match(expenses, /expenseEntryMinDate = pastMonthExpenseEntryOpen \? undefined : getExpenseEntryMinDate\(\)/)
  const bazaar = source('src/pages/DailyBazaar.jsx')
  assert.match(bazaar, /pastMonthExpenseEntryOpen = String\(role\)\.toLowerCase\(\) === 'owner' && state\.settings\?\.pastMonthExpenseEntry === true/)
  // The entry form is a child component, so the flag must be passed down as a prop (a missing prop crashed the page).
  assert.match(bazaar, /pastMonthExpenseEntryOpen=\{pastMonthExpenseEntryOpen\}/)
  assert.match(bazaar, /expenseEntryMinDate,\n  pastMonthExpenseEntryOpen,\n/)
  assert.match(bazaar, /!form\.id && !isExpenseEntryDateAllowed\(form\.purchase_date\) && !pastMonthExpenseEntryOpen/)
  const settingsPage = source('src/pages/AdminSettings.jsx')
  assert.match(settingsPage, /\{isOwner && \(\s*<Section title=\{l\.expenseEntrySection\}>/)
})
