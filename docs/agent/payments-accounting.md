# Payments, Service, Accounting, Expenses, and Daily Bazaar

## Entry points

- UI: `src/pages/CashierBill.jsx`, `src/pages/Receipt.jsx`, `src/pages/Expenses.jsx`, `src/pages/AccountingHistory.jsx`, `src/pages/MonthlyEstimate.jsx`, `src/pages/DailyBazaar.jsx`
- Helpers: `src/lib/analytics.js`, `src/lib/cashierCheckout.js`, `src/lib/billHandoff.js`, `src/lib/accounting.js`, `src/lib/accountingSummary.js`, `src/lib/expenses.js`, `src/lib/monthlyEstimate.js`, `src/lib/bazaar.js`
- Database: `src/lib/db.js`; migrations `083`, `090`, `097`, `109`, `135`, `201`, `212`, `220`
- Tests: `tests/orderPayment.test.js`, `tests/atomicPaymentSettlement.test.js`, `tests/cashierCheckout.test.js`, `tests/accountingPages.test.js`, `tests/monthlyEstimate.test.js`, `tests/bazaar.test.js`, `tests/sourceGuards.payments-reporting.test.js`, `tests/sourceGuards.accounting-reporting.test.js`

## Payment math

- Use `normalizeServiceRatePct()`, `getOrderPaymentSummary()`, `getOrderPaymentFields()`; never hand-roll totals.
- Dine-in may include service; take-away, delivery and Game Club use none.
- Regular and Tourist service settings are separate; new dine-in orders snapshot the rate of authoritative `price_mode`.
- Reuse an unpaid order's service rate only if its price mode matches; stale Regular shells never leak service into Tourist orders.
- Active/paid orders and pending kitchen retries keep their rate snapshot after settings change.
- Shared loyalty/counter helpers. Reports use paid `orders.total`; unpaid bills use items.

## Bill item edits

- Deploy `212` before UI; reload clients. `update_bill_item_quantity` locks/edits/recalcs atomically; no fallback. `_billEditRequestId` receipts prevent replay; errors refresh. Paid items locked; waiter recall required. Emptied bills cancel terminally, freeing tables (`220`/`224`). Tests: `atomicBillItemEdits`, `cancelledOrderTerminal`.

## Split payments and corrections

- `201`: separate payment selectors; “Add second payment” in Reports.
- Delete completed orders access allows atomic non-loyalty tender fixes.
- Loyalty rows are visible but immutable without a wallet reversal workflow.
- Corrections keep amounts. Splits keep the sum, other payments, items, totals, paid state/time, loyalty, service, stock. Receipts audit/reconcile splits (`paidPaymentSplit`).
- Deletes need a reason (`184`) and today's Tashkent date (`202`); owners also delete old unpaid bills (`232`), empty ones after refresh; paid history protected. Corrections notify Investor.

## Receipt printing

- Grouping: Telegram guide; test `orderItemPresentation`.
- Auto-print: one-time cashier request, in-page receipt, no tabs. Manual print refreshes.
- Translate bill errors at render; language never refetches.

## Accounting

- Never show today-only POS orders as history; wait for expenses, orders, salary.
- KPIs use permission-checked aggregates, never full history. All-time cash omits unpaid salary.
- Order rows: reports, receipts, drilldowns.
- Accounting: recording, spending/salary KPIs (no method-balance panel). Analysis/Estimate: `financial_analysis` (needs `expenses`; `230`); `229` growth; `231`/`233` bundles.
- `278`: Gross profit; `buildSalesIndicators`; `salary_*`→`salaries`; dated fees → daily `__bank_fees__` estimates, not Accounting; cost>price alerts. Test: `financialAnalysisChecks`.
- `300` Plan and actual (`expensePlan.js`): payroll, Settings rent/utilities, else `set_monthly_expense_plan` (carries forward, 0 ends). Total used %: salary = planned − left. Staff debt skips deleted staff. Where we stand (`financialPosition.js`): cash − dues − `301` debts (`businessDebts.js`; RPC-only, closed not deleted) − unrecovered investment; unloaded = null. Tests: same names.
- Owner profit `257`–`259` (`ownerProfit.js`): month at zero, salary when earned. Owner closes oldest month from the 4th (KPI/meal days final) or reopens latest with reason; alerts Investor. Locks its expenses, meals, bonuses, fines; remainder − `settled_amount`. `296`: meals not subtracted; older closes frozen, their meals return once (`meal_correction`). Tests: `ownerProfit`, `staffMealsInformationOnly`.

## Expenses and estimates

- Expenses allow today or three prior Tashkent dates; UI/DB reject older. Income and unchanged history allowed. `322` (before UI): Uzum/Yandex/catering income is earned, not Investor; only money without a POS order. `308` switch lifts it for the owner only.
- Bonus display rows are projections: deletes target `employee_salary_bonuses.source_id`, not a display id.
- Overview can't delete salary rows or Bazaar totals.
- Monthly Estimate: month actuals plus expected salary, rent, utilities, bazaar/sales at completed-day pace; no older arrears. Last month compares salary cost.
- Salary operating cost is per employee; one advance or debt never distorts another. Fines cut liability, not cash.
- `business_settings.monthly_utilities_uzs` is the plan; recorded `utilities` rows are the actuals.
- `business_settings.average_daily_break_even_income_uzs` is a calculated chart target (`263`), not Accounting.

## Cash Telegram

- New cash expenses queue one Investor delivery: manual text or a Bazaar PNG receipt and caption.
- `307`/`309` announce deletes and amount/category edits (`ExpenseEditDialog`); not salary, bonus, meal or calculated rows.

## Daily Bazaar

Migrations `097`, `160`–`163`, `182`.

- Receipts: product, category, quantity, unit, amount; multiline notes.
- Snapshot buyer ID/name. New entries cash/card; keep historical terminal.
- New lines need active `bazaar_product_catalog` ingredients.
- `/admin/ingredients`: names, categories, units, normal prices, archive. `318`: only owners add/rename. `182`: owner renames keep catalog keys and snapshots; `240`: names start capitalized (`nameStart.js`).
- `186`: owners/admins with `ingredients` edit; viewers read. Bazaar/Tech Card access grants catalog reads only.
- Paid totals drive Accounting.
- Lines snapshot normal unit price, scaled total, variance (`paid - normal`, positive = above normal); UI/Investor show both.
- Catalog deletes archive; saved lines stay editable (`317`).
- Ingredient writes reconcile before retry.
- ISO dates; server totals. Retries reuse a request UUID. Agents add: `325`.
- Save/edit/delete atomically keeps one linked `products_bazaar` `expenses` row, never a duplicate.
- Normalize only g→kg, ml→l; never mix counts with weights/volumes.
- History loads only on `/admin/bazaar`.
- `210`: see [salary orders](salary-orders.md).

