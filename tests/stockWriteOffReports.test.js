import test from 'node:test'
import assert from 'node:assert/strict'
import {
  earliestWriteOffDate,
  isMissingStockWriteOffRpc,
  menuItemStockSummary,
  menuItemStockVariants,
  normalizeStockWriteOffTotals,
  normalizeStockWriteOffs,
  parseWriteOffQuantity,
  profitAfterStockWriteOffs,
  stockWriteOffErrorCode,
  stockWriteOffsByMonth,
  stockWriteOffMatchesSaved,
  stockWriteOffName,
  validateWriteOffDraft,
  writeOffReasonLabel,
} from '../src/lib/stockWriteOffs.js'
import { cancelStockWriteOff, loadStockWriteOffTotals, loadStockWriteOffs, saveStockWriteOff } from '../src/lib/stockWriteOffsData.js'
import { buildAccountingProfitAndLoss } from '../src/lib/accountingAnalysis.js'
import { buildDailyBreakEvenSnapshotRow, normalizeDailyBreakEvenSnapshot } from '../src/lib/dailyBreakEven.js'
import { buildDailyPayrollGroupMessage, getDailyPayrollGroupSummary } from '../api/telegram/_lib/salaryMessages.js'
import { buildDailyPayrollGroupReportSvg } from '../api/telegram/_lib/payrollReportImage.js'
import { buildInvestorQueueMessage } from '../api/telegram/_lib/ingredientNotifications.js'
import { loadDailyStockWriteOffTotal } from '../api/telegram/daily-salary.js'
import { applyDayStockWriteOffs } from '../api/telegram/order-status.js'
import { buildMonthlyProfitRows, buildPeriodTotals } from '../src/lib/accountingAnalysis.js'
import { summaryTable } from '../src/lib/assistant/datasets.js'
import { readPageSource } from './helpers/sourceGuard.js'

// Stock write-offs (314) in the money reports: subtracted once from figures
// built on the cost of what was sold, and never from cash figures, where the
// purchase is already an expense.

const ROW = {
  id: '11111111-1111-4111-8111-111111111111', write_off_date: '2026-12-24', kind: 'product', menu_item_id: 'fanta',
  variant_group_id: 'variants', variant_option_id: 'half', item_names: { uz: 'Fanta', ru: 'Фанта', en: 'Fanta' },
  variant_names: { uz: '0.5 L', ru: '0.5 л', en: '0.5 L' }, quantity: 40, unit: 'piece', unit_cost: 6000, total_value: 240000,
  cost_source: 'variant', reason: 'missing', note: 'count <b>', stock_deducted: 40, parent_stock_deducted: 30,
  created_by_name: 'Admin', created_at: '2026-12-24T10:00:00Z', cancelled_at: null,
}

test('profit built on sold cost subtracts write-offs once; unknown stays unknown', () => {
  assert.equal(profitAfterStockWriteOffs(1_000_000, 240_000), 760_000)
  assert.equal(profitAfterStockWriteOffs(100_000, 240_000), -140_000)
  assert.equal(profitAfterStockWriteOffs(1_000_000, null), 1_000_000)
  assert.equal(profitAfterStockWriteOffs(1_000_000, -5), 1_000_000)
  assert.equal(profitAfterStockWriteOffs(null, 240_000), null)
  assert.equal(profitAfterStockWriteOffs('x', 240_000), null)
})

test('Financial analysis: gross profit drops by the write-offs, the cash result does not', () => {
  const input = { cafeIncome: 10_000_000, salesCost: 4_000_000, incomeByCategory: {}, expenseByCategory: { products_bazaar: 5_000_000, rent: 1_000_000 } }
  const without = buildAccountingProfitAndLoss(input)
  const withLoss = buildAccountingProfitAndLoss({ ...input, stockWriteOffs: 240_000 })
  assert.equal(without.gross.profit, 6_000_000)
  assert.equal(without.gross.writeOffs, 0)
  assert.equal(withLoss.gross.profit, 5_760_000)
  assert.equal(withLoss.gross.writeOffs, 240_000)
  assert.equal(withLoss.gross.marginPct, 57.6)
  // Cash view: the purchase is already in products_bazaar, so nothing changes.
  assert.equal(withLoss.net, without.net)
  assert.equal(withLoss.expenseTotal, without.expenseTotal)
  assert.equal(withLoss.net, 4_000_000)
})

test('daily Investor report subtracts the day’s write-offs once and lists them', () => {
  const options = { cafeIncome: 1_000_000, regularDineInIncome: 1_000_000, grossProfit: 600_000 }
  const plain = getDailyPayrollGroupSummary([], [], '2026-12-24', options)
  const withLoss = getDailyPayrollGroupSummary([], [], '2026-12-24', { ...options, stockWriteOffTotal: 240_000 })
  // 600 000 − 40 000 soliq
  assert.equal(plain.netProfit, 560_000)
  assert.equal(plain.stockWriteOffTotal, 0)
  assert.equal(withLoss.netProfitBeforeStockWriteOffs, 560_000)
  assert.equal(withLoss.netProfit, 320_000)
  assert.equal(withLoss.cafeNetProfit, 600_000)

  const text = buildDailyPayrollGroupMessage(withLoss, '2026-12-24', 'ru')
  assert.match(text, /Списания товаров:<\/b> 240\s000/)
  assert.doesNotMatch(buildDailyPayrollGroupMessage(plain, '2026-12-24', 'ru'), /Списания/)

  const svg = buildDailyPayrollGroupReportSvg(withLoss, '2026-12-24')
  const plainSvg = buildDailyPayrollGroupReportSvg(plain, '2026-12-24')
  assert.match(svg, /Списания товаров/)
  assert.doesNotMatch(plainSvg, /Списания/)
  const height = text => Number(text.match(/<svg[^>]* height="(\d+)"/)[1])
  assert.equal(height(svg) - height(plainSvg), 58)
  // ОБЩИЙ РАСХОД: 40 000 soliq + 240\s000 write-offs.
  assert.match(svg, /ОБЩИЙ РАСХОД · 280\s000/)

  // Unknown cost coverage stays unknown.
  const unknown = getDailyPayrollGroupSummary([], [], '2026-12-24', { cafeIncome: 1_000_000, grossProfit: Number.NaN, stockWriteOffTotal: 240_000 })
  assert.equal(unknown.netProfit, null)
})

test('break-even snapshots keep the profit before write-offs, so nothing is mislabelled', () => {
  const summary = getDailyPayrollGroupSummary([], [], '2026-12-24', { cafeIncome: 1_000_000, grossProfit: 600_000, stockWriteOffTotal: 240_000 })
  const row = buildDailyBreakEvenSnapshotRow(summary, '2026-12-24')
  assert.equal(row.net_profit_uzs, 560_000)
  const plainRow = buildDailyBreakEvenSnapshotRow(getDailyPayrollGroupSummary([], [], '2026-12-24', { cafeIncome: 1_000_000, grossProfit: 600_000 }), '2026-12-24')
  assert.deepEqual(row, plainRow)
  // The stored row explains its profit by the listed costs alone: no phantom bonuses.
  const { business_date: date, ...rest } = row
  const snapshot = normalizeDailyBreakEvenSnapshot({ business_date: date, ...rest })
  assert.equal(JSON.stringify(snapshot).includes('240000'), false)
})

test('the day’s write-off total for Telegram pages past the row cap, leaves cancelled rows out and tolerates a missing table', async () => {
  const calls = []
  const client = rows => ({
    from(table) {
      calls.push(table)
      const query = {
        select() { return query }, eq(column, value) { calls.push(`${column}=${value}`); return query },
        order() { return query },
        range() { return Promise.resolve(rows) },
      }
      return query
    },
  })
  assert.equal(await loadDailyStockWriteOffTotal(client({ data: [{ id: 'a', total_value: 240000 }, { id: 'b', total_value: '10000' }, { id: 'c', total_value: 7000, cancelled_at: '2026-12-24T11:00:00Z' }], error: null }), '2026-12-24'), 250000)
  assert.deepEqual(calls, ['stock_write_offs', 'write_off_date=2026-12-24'])
  assert.equal(await loadDailyStockWriteOffTotal(client({ data: null, error: { code: '42P01', message: 'relation "public.stock_write_offs" does not exist' } }), '2026-12-24'), 0)
  assert.equal(await loadDailyStockWriteOffTotal(client({ data: null, error: { code: 'PGRST205', message: "Could not find the table 'public.stock_write_offs' in the schema cache" } }), '2026-12-24'), 0)
  await assert.rejects(loadDailyStockWriteOffTotal(client({ data: null, error: { code: '57014', message: 'timeout' } }), '2026-12-24'))
})

test('Investor messages for a write-off and its cancellation are built from the snapshot and escaped', () => {
  const written = buildInvestorQueueMessage({ ...ROW, event_type: 'stock_written_off', actor_name: 'Admin', month_total: 240000 })
  assert.match(written, /<b>Списание<\/b>/)
  assert.match(written, /Сумма: <b>240\s000 UZS<\/b>/)
  assert.match(written, /Позиция меню: Фанта · 0\.5 л/)
  assert.match(written, /Количество: 40 шт × 6\s000 UZS/)
  assert.match(written, /Причина: Недостача/)
  assert.match(written, /count &lt;b&gt;/)
  assert.match(written, /Наличие уменьшено на 40/)
  assert.match(written, /Списания за месяц: <b>240\s000 UZS<\/b>/)

  const cancelled = buildInvestorQueueMessage({
    ...ROW, kind: 'ingredient', variant_names: {}, item_names: { ru: 'Гўшт' }, unit: 'kg', quantity: 10.5, stock_deducted: 0, parent_stock_deducted: 0,
    event_type: 'stock_write_off_cancelled', cancelled_at: '2026-12-24T11:00:00Z', cancel_note: 'нашли', actor_name: 'Owner', month_total: 0,
  })
  assert.match(cancelled, /<b>Списание отменено<\/b>/)
  assert.match(cancelled, /Ингредиент: Гўшт/)
  assert.match(cancelled, /10\.5 кг/)
  assert.match(cancelled, /Записал\(а\): Admin/)
  assert.match(cancelled, /Отменил\(а\): Owner/)
  assert.match(cancelled, /Причина отмены: нашли/)
  assert.doesNotMatch(cancelled, /Наличие|Возвращено/)
})

test('rows and totals are normalized; cancelled rows stay listed but leave the total', () => {
  const list = normalizeStockWriteOffs({ total: 1, write_offs: [ROW, { ...ROW, id: '2', cancelled_at: '2026-12-24T11:00:00Z', total_value: 5000 }, { id: '' }] })
  assert.equal(list.writeOffs.length, 2)
  assert.equal(list.total, 240000)
  assert.equal(list.writeOffs[1].cancelled, true)
  assert.equal(stockWriteOffName(list.writeOffs[0], 'en'), 'Fanta · 0.5 L')
  assert.equal(stockWriteOffName({ itemNames: { uz: '', ru: 'Чай', en: '' }, variantNames: { uz: '', ru: '', en: '' } }, 'uz'), 'Чай')
  assert.equal(writeOffReasonLabel('spoiled', 'ru'), 'Испорчено')
  assert.equal(writeOffReasonLabel('nope', 'xx'), 'Other')

  const totals = normalizeStockWriteOffTotals({ total: 9, count: 3, days: [{ date: '2026-12-23', total: 1000 }, { date: '2026-12-24', total: '240000' }, { date: '', total: 5 }] })
  assert.equal(totals.total, 241000)
  assert.equal(totals.count, 3)
  assert.equal(totals.byDate['2026-12-24'], 240000)
  assert.deepEqual(normalizeStockWriteOffTotals(), { total: 0, count: 0, byDate: {} })
})

test('the form is checked before it is sent', () => {
  const today = '2026-12-24'
  const base = { kind: 'product', menuItemId: 'fanta', variantGroupId: 'variants', variantOptionId: 'half', quantity: '40', date: today, reason: 'missing', note: ' x ' }
  const ok = validateWriteOffDraft(base, { today, stock: 47, wholeOnly: true, needsVariant: true })
  assert.deepEqual(ok.value, { kind: 'product', date: today, quantity: 40, reason: 'missing', note: 'x', productKey: '', menuItemId: 'fanta', variantGroupId: 'variants', variantOptionId: 'half' })
  assert.deepEqual(validateWriteOffDraft({ ...base, quantity: '48' }, { today, stock: 47, wholeOnly: true }), { error: 'exceedsStock', stock: 47 })
  assert.equal(validateWriteOffDraft({ ...base, quantity: '100' }, { today, stock: 0, wholeOnly: true }).value.quantity, 100)
  assert.equal(validateWriteOffDraft({ ...base, quantity: '1,5' }, { today, wholeOnly: true }).error, 'quantityWhole')
  assert.equal(validateWriteOffDraft({ ...base, variantOptionId: '' }, { today, needsVariant: true }).error, 'variant')
  assert.equal(validateWriteOffDraft({ ...base, menuItemId: '' }, { today }).error, 'item')
  assert.equal(validateWriteOffDraft({ ...base, kind: 'x' }, { today }).error, 'item')
  assert.equal(validateWriteOffDraft({ ...base, date: '2026-12-25' }, { today }).error, 'date')
  assert.equal(validateWriteOffDraft({ ...base, date: '2026-12-20' }, { today }).error, 'date')
  assert.equal(validateWriteOffDraft({ ...base, date: '2026-12-21' }, { today }).value.date, '2026-12-21')
  assert.equal(validateWriteOffDraft({ ...base, reason: 'x' }, { today }).error, 'reason')
  assert.equal(validateWriteOffDraft({ ...base, note: 'x'.repeat(501) }, { today }).error, 'note')
  const ingredient = validateWriteOffDraft({ kind: 'ingredient', productKey: 'gosht', quantity: '10,5', date: today, reason: 'spoiled', menuItemId: 'ignored', variantOptionId: 'ignored' }, { today })
  assert.deepEqual(ingredient.value, { kind: 'ingredient', date: today, quantity: 10.5, reason: 'spoiled', note: '', productKey: 'gosht', menuItemId: '', variantGroupId: '', variantOptionId: '' })
  assert.equal(validateWriteOffDraft({ kind: 'ingredient', productKey: 'gosht', quantity: '0', date: today, reason: 'spoiled' }, { today }).error, 'quantity')

  assert.equal(earliestWriteOffDate('2026-12-02'), '2026-11-29')
  assert.equal(earliestWriteOffDate(''), '')
  assert.equal(parseWriteOffQuantity('1 000,25'), 1000.25)
  assert.equal(parseWriteOffQuantity('1.2345'), null)
  assert.equal(parseWriteOffQuantity('-1'), null)
  assert.equal(parseWriteOffQuantity('1000001'), null)
})

test('database refusals become codes the page translates', () => {
  assert.deepEqual(stockWriteOffErrorCode({ hint: 'WRITE_OFF_EXCEEDS_STOCK', details: '47' }), { error: 'exceedsStock', stock: 47 })
  assert.equal(stockWriteOffErrorCode({ hint: 'WRITE_OFF_DATE_OUT_OF_RANGE' }).error, 'date')
  assert.equal(stockWriteOffErrorCode({ message: 'accounting_month_closed: 2026-11 is closed' }).error, 'monthClosed')
  assert.equal(stockWriteOffErrorCode({ hint: 'WRITE_OFF_VARIANT_REQUIRED' }).error, 'variant')
  assert.equal(stockWriteOffErrorCode({ hint: 'WRITE_OFF_ITEM_NOT_FOUND' }).error, 'itemGone')
  assert.equal(stockWriteOffErrorCode({ hint: 'WRITE_OFF_QUANTITY_INVALID' }).error, 'quantity')
  assert.equal(stockWriteOffErrorCode({ code: '42501' }).error, 'forbidden')
  assert.equal(stockWriteOffErrorCode({ code: 'PGRST202' }).error, 'migrationMissing')
  assert.equal(stockWriteOffErrorCode(new Error('network')).error, 'failed')
  assert.equal(isMissingStockWriteOffRpc({ message: 'Could not find the function public.get_stock_write_off_totals' }), true)
  assert.equal(isMissingStockWriteOffRpc({ message: 'timeout' }), false)
})

test('a lost answer counts as saved only when the stored write-off is the one sent', () => {
  const saved = normalizeStockWriteOffs({ write_offs: [ROW] })
  const sent = { kind: 'product', date: '2026-12-24', quantity: 40, reason: 'missing', productKey: '', menuItemId: 'fanta', variantOptionId: 'half' }
  assert.equal(stockWriteOffMatchesSaved(saved, ROW.id, sent), true)
  assert.equal(stockWriteOffMatchesSaved(saved, ROW.id, { ...sent, quantity: 41 }), false)
  assert.equal(stockWriteOffMatchesSaved(saved, 'other', sent), false)
  assert.equal(stockWriteOffMatchesSaved(null, ROW.id, sent), false)
})

test('the admin menu shows the product count and each counted variant', () => {
  const fanta = {
    stock_count: 30,
    option_groups: [{ id: 'variants', options: [
      { id: 'half', label_ru: '0.5 л', label_en: '0.5 L', stock_count: 47, waiter_hidden: true },
      { id: 'litre', label_ru: '1 л', label_en: '1 L', stock_count: 0 },
      { id: 'two', label: '2 L', stockCount: '93' },
      { id: '', label: 'broken', stock_count: 5 },
    ] }],
  }
  const summary = menuItemStockSummary(fanta, 'en')
  assert.equal(summary.product, 30)
  assert.deepEqual(summary.variants.map(variant => [variant.label, variant.stock]), [['0.5 L', 47], ['2 L', 93]])
  assert.equal(summary.counted, true)
  assert.equal(menuItemStockVariants(fanta, 'ru').length, 3)
  assert.deepEqual(menuItemStockSummary({ stock_count: 0, option_groups: '[]' }), { product: 0, variants: [], counted: false })
  assert.deepEqual(menuItemStockSummary({ optionGroups: 'not json' }).variants, [])

  const adminMenu = readPageSource('src/pages/AdminMenu.jsx')
  assert.match(adminMenu, /menuItemStockSummary\(item, lang\)/)
  assert.match(adminMenu, /stockSummary\.variants\.map/)
})

test('the app calls the four RPCs with the caller-made id and hides a missing migration', async () => {
  const calls = []
  const client = answers => ({ rpc(name, params) { calls.push([name, params]); return Promise.resolve(answers[name] || { data: null, error: null }) } })
  const sent = { kind: 'product', date: '2026-12-24', quantity: 40, reason: 'missing', note: '', productKey: '', menuItemId: 'fanta', variantGroupId: 'variants', variantOptionId: 'half' }
  const row = await saveStockWriteOff(ROW.id, sent, { dbClient: client({ write_off_stock: { data: ROW, error: null } }) })
  assert.equal(row.totalValue, 240000)
  assert.deepEqual(calls[0], ['write_off_stock', {
    p_id: ROW.id, p_kind: 'product', p_write_off_date: '2026-12-24', p_quantity: 40, p_reason: 'missing', p_note: '',
    p_product_key: null, p_menu_item_id: 'fanta', p_variant_group_id: 'variants', p_variant_option_id: 'half',
  }])
  await saveStockWriteOff('i', { ...sent, kind: 'ingredient', productKey: 'gosht', menuItemId: '', variantGroupId: '', variantOptionId: '' }, { dbClient: client({}) })
  assert.equal(calls[1][1].p_product_key, 'gosht')
  assert.equal(calls[1][1].p_menu_item_id, null)

  const cancelled = await cancelStockWriteOff(ROW.id, 'found', { dbClient: client({ cancel_stock_write_off: { data: { ...ROW, cancelled_at: 'x' }, error: null } }) })
  assert.equal(cancelled.cancelled, true)
  assert.deepEqual(calls[2], ['cancel_stock_write_off', { p_id: ROW.id, p_note: 'found' }])

  const list = await loadStockWriteOffs('2026-12-01', '2026-12-24', { dbClient: client({ get_stock_write_offs: { data: { write_offs: [ROW] }, error: null } }) })
  assert.equal(list.total, 240000)
  await assert.rejects(loadStockWriteOffs('a', 'b', { dbClient: client({ get_stock_write_offs: { data: null, error: { code: '42501' } } }) }))
  await assert.rejects(saveStockWriteOff('x', sent, { dbClient: client({ write_off_stock: { data: null, error: { hint: 'WRITE_OFF_EXCEEDS_STOCK' } } }) }))

  const totals = await loadStockWriteOffTotals('2026-12-23', '2026-12-24', { dbClient: client({ get_stock_write_off_totals: { data: { days: [{ date: '2026-12-24', total: 240000 }] }, error: null } }) })
  assert.equal(totals.total, 240000)
  // Not set up yet or not allowed: unknown, never a printed zero.
  assert.equal(await loadStockWriteOffTotals('a', 'b', { dbClient: client({ get_stock_write_off_totals: { data: null, error: { code: 'PGRST202' } } }) }), null)
  assert.equal(await loadStockWriteOffTotals('a', 'b', { dbClient: client({ get_stock_write_off_totals: { data: null, error: { code: '42501' } } }) }), null)
})

test('money pages apply the rule: sold-cost profit subtracts, cash figures only mention', () => {
  const dashboard = readPageSource('src/pages/AdminDashboard.jsx')
  assert.match(dashboard, /profitAfterStockWriteOffs\(getOrdersNetProfit\(todayPaidOrders, menuItemMap\), todayWriteOffs\)/)
  assert.match(dashboard, /profitAfterStockWriteOffs\(getOrdersNetProfit\(yesterdayPaidOrders, menuItemMap\), yesterdayWriteOffs\)/)
  const analysis = readPageSource('src/pages/AccountingAnalysis.jsx')
  assert.match(analysis, /profitAfterStockWriteOffs\(accountingSummary\?\.netProfit \|\| 0, stockWriteOffTotal\)/)
  assert.match(analysis, /stockWriteOffs: stockWriteOffTotal/)
  // Accounting "Left" is cash: it loads the total for a note and never subtracts it.
  const accounting = readPageSource('src/pages/Expenses.jsx')
  assert.match(accounting, /loadStockWriteOffTotals\(dateFrom, dateTo\)/)
  assert.doesNotMatch(accounting, /profitAfterStockWriteOffs/)
  assert.doesNotMatch(accounting, /netIncome\s*-\s*stockWriteOffTotal/)
  // A write-off is never stored as an expense.
  const migration = readPageSource('migrations/314_stock_write_offs.sql')
  assert.doesNotMatch(migration, /insert into public\.expenses/)
})

test('Overall month rows, the assistant summary and the order message subtract write-offs the same way', () => {
  const months = [
    { monthStart: '2026-11-01', cafeIncome: 1000, otherIncome: 0, orderCount: 10, salesCost: 400, spent: 700, salaries: 100, investorSupport: 0 },
    { monthStart: '2026-12-01', cafeIncome: 2000, otherIncome: 0, orderCount: 20, salesCost: 800, spent: 900, salaries: 100, investorSupport: 0 },
  ]
  const byMonth = stockWriteOffsByMonth({ '2026-12-03': 150, '2026-12-24': '50', '2026-11-30': 0, bad: 9 })
  assert.deepEqual(byMonth, { '2026-12': 200 })
  const plain = buildMonthlyProfitRows(months, '2026-12-24')
  const rows = buildMonthlyProfitRows(months, '2026-12-24', byMonth)
  assert.deepEqual(rows.map(row => [row.grossProfit, row.stockWriteOffs, row.grossMarginPct]), [[600, 0, 60], [1000, 200, 50]])
  assert.equal(plain[1].grossProfit, 1200)
  // The cash result is untouched.
  assert.deepEqual(rows.map(row => row.left), plain.map(row => row.left))
  assert.equal(buildPeriodTotals(rows).grossProfit, 1600)
  assert.equal(buildPeriodTotals(rows).left, buildPeriodTotals(plain).left)

  const value = (table, key) => table.rows.find(row => row.metric === key)?.value
  const summary = { cafeIncome: 2000 }
  const withLoss = summaryTable(summary, { orderCount: 20, costTotal: 800 }, 200)
  const unknown = summaryTable(summary, { orderCount: 20, costTotal: 800 })
  assert.equal(value(withLoss, 'stockWriteOffs'), 200)
  assert.equal(value(withLoss, 'grossProfit'), 1000)
  assert.equal(value(withLoss, 'grossMarginPct'), 50)
  assert.equal(value(unknown, 'stockWriteOffs'), undefined)
  assert.equal(value(unknown, 'grossProfit'), 1200)

  const day = { revenueTotal: 2_000_000, loyaltyIncomeTotal: 0, netProfitTotal: 1_200_000, profitMarginPct: 60 }
  assert.deepEqual(applyDayStockWriteOffs(day, 400_000), { ...day, netProfitTotal: 800_000, profitMarginPct: 40 })
  assert.equal(applyDayStockWriteOffs(day, 0), day)
  const uncovered = { ...day, netProfitTotal: null, profitMarginPct: null }
  assert.equal(applyDayStockWriteOffs(uncovered, 400_000), uncovered)
})

test('a save is never doubled: the id survives edits and a stored earlier attempt is refused', () => {
  assert.equal(stockWriteOffErrorCode({ code: '22023', message: 'This write-off id was already used for another write-off' }).error, 'alreadySaved')
  const page = readPageSource('src/components/StockWriteOffs.jsx')
  const setter = page.match(/const set = patch => \{[^\n]*\}/)[0]
  assert.doesNotMatch(setter, /requestId/)
  assert.match(page, /failed\.error === 'alreadySaved'/)
  for (const lang of ['uz', 'ru', 'en']) assert.ok(page.split('alreadySaved:').length - 1 === 3, lang)
})
