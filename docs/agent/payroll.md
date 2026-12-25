# Employees, Payroll, KPI, Absence, Employee Meals

- `194`/`206`/`237`: display-only job_function (required, owner-editable, EN/RU/UZ); no permission/pay effect. Test: `tests/employeeJobFunctions.test.js`.

## Entry points

- UI: `src/pages/Salaries.jsx`, `src/pages/Employees.jsx`, `src/pages/EmployeeSalaryHistory.jsx`
- Shared logic: `src/lib/salaryTransactions.js`, `src/lib/salaryHistory.js`, `src/lib/dailyKpi.js`, `src/lib/teamProfiles.js`, `src/lib/expenses.js`
- Finalization: `api/telegram/employee-notification.js`, `api/telegram/daily-salary.js`
- Schema: migrations `129`, `169`–`172`, `195`–`203`, `244`.
- Tests: `tests/salaryTransactions.test.js`, `tests/salaryHistory.test.js`, `tests/dailyKpi.test.js`, `tests/dailyKpiUi.test.js`, `tests/dailyKpiBonuses.test.js`, `tests/dailySalaryWatchdog.test.js`, `tests/telegramSalaryMessages.test.js`

- `207`: rate dates ≥ Tashkent today − 3 days; older rates immutable. Test: `tests/salaryRateDateWindow.test.js`.

- Dates: Tashkent.
- `243`/`245`/`247`/`273` check-in, late fines: [attendance](attendance.md).

- `208`: rate insert/update/delete audits; history labels creator/deleter. `209`: owner-only rate deletion; refresh balances/history, keep audits. Test: `tests/salaryRateHistory.test.js`.

- Employees: hiring (`NewEmployeeDialog.jsx`), salary/KPI edits: `tests/employeeEditDialog.test.js`.

## Ledger

- Separate payments, bonuses, fines, absences, rates.
- `getSalaryBalance()`: signed ledger: base salary plus accruing manual/KPI bonuses, minus payments and fines; excess carries negative.
- `getSalaryDue()`: one employee's nonnegative liability; `getTotalSalaryDue()` sums it per employee.
- `302`: payment ≤ `getSalaryPaymentLimit()` (UI); more = Avans (`payment_kind`). Test: `tests/salaryPaymentKind.test.js`.
- Notes ≥5 words, except plain payments (`isSalaryEntryNoteRequired`).
- History: effective date, newest `created_at`.
- Page payroll ledgers via `src/lib/salaryData.js`; include accrued bonuses and remove deleted bonuses from balance state. Test: `tests/salaryBalanceConsistency.test.js`.

## Adjustments

- A fine needs employee, date, amount > 0 and reason; it cuts liability, never a cash expense.
- `294`: ex-staff: final pay only; DB rejects new fines/manual bonuses. Test: `tests/payrollInactiveEntryGuard.test.js`.
- Bonuses after `169` accrue into salary liability; cash expense only via a later salary payment. Legacy bonuses stay immediately-paid expenses.
- Salary writes: Accounting access + audits.
- Undo today's absence only for an active employee's exact current-Tashkent-date row.
- Undo absence: confirm, exact delete by absence/profile id + date; 0 rows errors.
- History deletion first marks employee/Salary/Team Telegram messages removed (failure keeps the source); deleted bonus/fine/absence/rate events drop delivery records so nothing retries.
- Deactivation/reactivation boundaries are inclusive; only dates between become absences. Archived `deleted_at` is exclusive after the last working date.
- Employee create/activate/deactivate queue immutable Russian Investor events (`216`: created shows salary). Retry-safe.
- `248`: hire needs Telegram (gated RPC, deferred trigger). `297`: QR connect, RPC disconnect; token-only row = unlinked. Tests: `tests/employeeTelegramRegistration.test.js`, `tests/employeeTelegramDisconnect.test.js`.

## KPI

- `195`/`196`: from `2026-09-16` rules use own opened orders or all dine-in sales. Base: paid subtotal + service, no loyalty. Own rules need `order_opener_profile_id` or payroll `profile_id`.
- `203`/`226`: rule `start_time` gated `paid_at` (before 2026-10-16); `226` drops `213`. Shared `employee_kpi_sales_base`. Tests: `tests/timeBasedKpi.test.js`, `tests/closedOrderKpiDay.test.js`.
- `215`/`217`: same-day table rows inherit the opener.
- `226`: absences no longer skip KPI. Employment boundaries still do.
- `244`: from 2026-10-14 shifts end 04:00 (`kpi_business_date`); cron 08:00 (`295`); finalized shifts block bill deletes. Test: `tests/kpiDayCutoff.test.js`.
- `254`: from 2026-10-16 KPI starts at QR check-in (`employee_kpi_start_time`); none = `skipped_absent`; remote = whole shift. `269`: from 10-15 none = absence. Test: `tests/kpiCheckinStart.test.js`.
- Runs/results are immutable; only service-role finalization creates `daily_kpi` bonuses (`200`: creator repair). `202` forbids deleting previous-day orders (`232`: owners may delete unpaid ones); today's deletions reduce bases before finalization.
- Bonuses accrue into salary; formula/settlement immutable; payments record cash expense.
- Deleted generated bonuses void their result; never recreated.
- KPI changes only via the Employees dialog (upsert by date; stop = disabled rule); `removeKpiRulePreservingHistory` has no UI.
- Cards show today’s rule. KPI dropdown: active POS profiles, saves opener, retryable errors.
- KPI rate/status/basis/account changes snapshot before/after and queue Salary delivery; no-op saves silent; no backfill.
- Salary History splits manual/KPI bonuses; each counted once.
- History calendar (`getSalaryHistoryWorkStatus`, display only): absence = absent; QR check-in = worked + time; past on-site day with neither from `ATTENDANCE_START_DATE` = no check-in; earlier/remote = worked; not employed/future = none.
- Effective dates cannot enter finalized periods. Recovery scans missing older dates in bounded batches.

## Notifications

- Private/Salary rate messages show effective KPI percentage/status.
- KPI rule changes notify only the Salary group (employee, old/new KPI, effective date, actor); Employee/Team terminally skipped.
- Delivery, private PNG calendars: `docs/agent/telegram.md`. Private/Salary-group KPI events skipped; Team gets one daily image (`181`).
- Cron repairs missing KPI delivery rows before Team delivery; `172` restores the queue trigger.
- A failed KPI finalization defers the daily salary summary.

## Meals

- `average_daily_employee_meal_uzs` is per present employee per day, not one restaurant total.
- `employee_daily_meal_expenses` freezes completed-day rate, present count and total; reports use it, never today's setting. One-time backfill, never recalculated.
- Absences/employment dates set attendance; no future dates.
- Cron repairs meal dates in bounded batches.
- `296`: info only in money figures (food is in Bazaar); recipe-based daily summary/break-even subtract.

- `210`: [salary orders](salary-orders.md).

- Calendars: `CalendarPicker.jsx`. Test: `tests/calendarPicker.test.js`.
