# Reporting

## Entry points

- UI: `src/pages/AdminDashboard.jsx`, `src/pages/Reports.jsx`, `src/pages/AccountingAnalysis.jsx`, `src/pages/Expenses.jsx`, `src/pages/AccountingHistory.jsx`; modules: `src/components/reports/`, `src/components/analysis/`
- Shared logic: `src/lib/dashboardAnalytics.js`, `src/lib/monthlyIncome.js`, `src/lib/dishSales.js`, `src/lib/profit.js`, `src/lib/orderHistory.js`, `src/lib/accountingSummary.js`, `src/lib/closeout.js`
- Snapshot schema: migrations `114`, `147`, `157` and aggregate RPCs
- Tests: `tests/dashboardAnalytics.test.js`, `tests/monthlyIncomeSnapshots.test.js`, `tests/dishSales.test.js`, `tests/profit.test.js`, `tests/orderHistory.test.js`, `tests/financialHistorySnapshots.test.js`, `tests/sourceGuards.accounting-reporting.test.js`

## Loader boundaries

- POS hydration covers active/today’s paid orders only. Dashboard is today-only (`state.orders`); it fetches just yesterday for comparisons.
- Use bounded loaders, receipt order/session IDs and aggregate RPCs.

## Financial history

- Saved prices, costs, service rates, categories and paid state are immutable. Payment rows are saved inputs; the authorized migration `201` split correction preserves their combined total and audits before/after allocations. Reports use its confirmed rows, including merged sessions.
- Profit: paid revenue minus non-cancelled costs (`src/lib/profit.js`). Costs: `get_order_item_costs`; `315`: bazaar, 4-day lock.
- Missing historical cost: unavailable until backfilled; never use current cost. Archives keep lookups.
- Reports display the saved `orders.price_mode`.

## Snapshots

- `order_items.category_id_snapshot` is the sold-time category. `category_snapshot_captured` distinguishes intentional uncategorized from legacy missing coverage.
- Category reports prefer the snapshot over the product's current category.
- `employee_daily_meal_expenses` supplies frozen completed-day employee-meal values.
- KPI rules cannot be inserted into finalized periods; bounded recovery eventually fills older missing KPI/meal dates.
- Daily ingredient consumption: Tech Card usage from paid, uncancelled quantities and service-only `order_item_tech_card_ingredient_snapshots`, incl. nested components; kg, litres, counts; incompatible units never combined.
- Ingredient value uses saved Tech Card prices. Missing snapshots: uncovered sales, never today’s recipe.

## Dashboard

- Recent orders and receipt/delete controls live in Reports; `202` deletes only today's Tashkent payment date (creation fallback), owners too. Tests: `tests/orderDeletion.test.js`.
- Sales by Category lists every category sold today.
- Product Contribution ranks ten products by revenue: quantity, share, snapshot profit, margin; missing snapshots: no profit.
- Monthly Busy Hours (`192`–`193`): 12 two-hour buckets for the Tashkent month by `created_at`, no order details, ties highlighted.
- Charts: one kit (DESIGN.md › Charts), `src/components/charts/`, `src/lib/chartScale.js`; they only draw. Tests: `tests/chartKit.test.js`.
- Monthly/ten-day income charts: 12 months, zero labels hidden. Red dotted break-even per bar: average of its completed days' `260` targets (`breakEvenTarget.js`). Calculated (`263`, `dailyBreakEven.js`): cron saves each day once, dated that day; newest is current; Settings shows yesterday read-only. Past months: immutable snapshots; this month: completed days.
- `157` backfills history; a daily cron finalizes last month. Completed months are never rescanned.
- Daily income (`286`): per-day `payment_method_income`; `buildDailyIncome` stacks methods (rest = other), running avg
- `dashboardInsights.js`: hourly today vs yesterday to the hour, This month (needs Financial analysis: `286`, `261`, `260`; running avg), At a glance (Analysis, Reports); tests `dashboardInsights.test.js`
- Monthly avg: paid cafe income / calendar days; this month uses completed days (zero on day one)

## Accounting

- Small overview aggregates; details in reports/receipts.
- Uzum/Yandex/catering income (`summarizeEarnedIncome`, `earnedIncomeData.js`): own line, in profit everywhere, never in sales, orders or average check; no Investor support. Tests: `tests/earnedIncome.test.js`.
- Month forecasts use that month’s actual/expected costs, excluding prior arrears.
- Fines are payroll deductions, never cash expenses. Employee meal snapshots are information (`296`), never added to spending.
- Game Club (`game_club`) has a separate Dashboard/Reports revenue bucket. Immutable paid totals stay in Accounting, category, payment and range totals. Never reclassify historical take-away/delivery. Tests: `tests/gameClubOrders.test.js`.
- Ingredients movement (`186`): `get_ingredient_movement(date,date)`: purchases, paid-order recipe usage, amounts, bought−used per ingredient/unit, ≤366 Tashkent dates. `279`: sheet (`ingredientPurchaseSheet.js`). Missing snapshots are counted; `188` drops unmatched/unmanaged ingredients. Not an on-hand balance. g/kg, ml/l, pcs/piece normalize; packages stay separate. Raw snapshots remain service-only. `275`: one lookup per name.
- `187`–`188`: categories; movement only for added (`is_catalog_managed`) ingredients, archived ones with history included. Filters and sorting run locally, no refetch.
- Ten-day income (`190`–`191`): latest 20 periods (1–10, 11–20, 21–end) through a chosen month; ≤8 indexed months, no today/future, cached, empty months hidden, stable month colours. Tests: `tests/weeklyIncome.test.js`.
- Reports overview, item, dish and order-list data: SQL readers (`281`–`283`, `src/lib/reportsRpc.js`), Closeout included. Only Excel (`src/lib/sheetKit.js`) loads the full range.
- Dish Analysis: All dishes (`293` totals) ranks 30 direct sellers. Selection shows description, sources, hours/log. Add frozen `tech_card_component_snapshot` quantities × parent quantity; deduplicate orders. No inferred recipes/legacy contents or added set revenue. Tests: `tests/dishSales.test.js`, Excel `dishSalesExport.test.js`.
- Dish sales: loading/errors are never zero. Low sellers: 15, incl. unsold.
- Dish reconciliation helper keeps saved inputs and coverage/residual checks (no UI panel). Period remainder excludes calculated meals and opening balances. Closeout variance without counted balances is Not measured. Tests: `tests/closeout.test.js`.
- `210`: see [salary orders](salary-orders.md).
- Custom calendars: `src/components/CalendarPicker.jsx`; ISO values/bounds preserved. Tests: `tests/calendarPicker.test.js`.
