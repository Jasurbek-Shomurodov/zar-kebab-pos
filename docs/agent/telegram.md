# Telegram Menus, Targets, Notifications, and Delivery

## Entry points

- UI (read-only): `src/pages/TelegramMiniApp.jsx`, `src/lib/telegramWebApp.js`
- Notifications: `api/telegram/`
- Delivery: `api/telegram/_lib/`
- Polling: `bots/telegram-bot.js`
- Tests: `tests/teamDailyKpiDelivery.test.js`, `tests/employeePayrollImages.test.js`, `tests/telegramFetch.test.js`.

## Delivery retries

- Saved salary events (not initial setup) start `not_attempted`; then pending/sent/failed/skipped/confirmed; sent needs a message id.
- `telegramFetch.js` retries sends only if no connection was made; later drops (unknown outcome) throw with the network code.
- Destinations send independently, duplicate-safe. Salaries: 5 rows/page; unsent retry.
- `employee_` tokens: single use; `linkExistingEmployeeTelegram` refuses accounts of other active staff; else new hires (`248`). `297` unlinks.
- Salary ops: `api/telegram/employee-notification.js`; cleanup needs `ok:true` in 30s, a timeout keeps the record and errors.
- Deletes never remove Telegram messages: `replyTelegramRemovedNotice` replies `❌ … удалён` to the original (salary, order status, order KPI). Salary deletes mark private/Salary/Team first; failures block.

## Salary targets

- Salary payments: employee privately (with confirm button), Salary group (none).
- Salary group target is `salary_events`; env fallback never uses Team or completed-orders groups.
- Payment, accrued bonus, fine, absence, rate change notify employee + Salary group; automatic KPI uses combined summaries.
- Rate changes: old/new salary, date, KPI status.
- KPI changes notify Salary group from immutable rate/basis/account snapshots (`196`); no-op saves stay silent.

## Team events

- No backfill. Manual bonus/fine/absence notify Team; salary payments/rate changes: terminal skipped Team status.
- Team messages: amount, fine/absence detail, author (or system), never balance.
- Bonuses omit payment method; private manual bonuses/fines use RU long dates.

## Payroll privacy

- Private RU PNG calendars: MTD salary, KPI, bonuses, fines, absences from joining to the completed day, before payments. Dated `getSalaryBalance()` gives remaining pay and all-time payments (negative = advance). Ranges ≤62 days.
- Calendar `IMAGE_PROCESS_FAILED` → one JPEG retry; 08:00 watchdog resends failed, not pending, once KPI is final.
- Salary group: aggregate daily salary/KPI report, no per-employee KPI.
- Game Club paid revenue: own text/PNG bucket only.
- `180`: Game Club rounds send Team RU date, actor, menu, items, total, + paid daily income snapshot at send (Tashkent paid_at, created_at fallback; saved totals). Read errors queue; cron retries; unknown sends held. No costs/tenders.
- Daily/MTD cafe income: immutable `orders.total`. Cash/terminal: payment rows; QR is terminal; card/loyalty distinct.
- `daily-salary.js` pages MTD cafe income orders via `loadSalaryRows` (by `id`); unpaged reads cap at 1000 rows.
- Daily net profit: −4% paid-revenue soliq, −manual bonuses, +fines.
- Break-even `263`: album/watchdog (`task=break-even`) save once.
- Team KPI: one RU PNG per finalized date (all awards, total, date, system author); `181` claims dates; unknown sends held. No text/sales/rate/balance. Deletes edit it.

## Menu availability

- Authenticated availability, creation, archival and variant visibility (`256`) queue immutable Russian Team events; edits/restores send nothing.
- Unavailable snapshot: 08:00 (`295`); 09:00 retries alone. `295`: 07:35 Google replies, 07:47 menu sync.
- Public `/yandex-menu.yml` + `/yandex-photos` (JPEG): never empty, no tourist prices.
- `274`: real recipe saves → `tech_card_events` (БОЗОРлик, no fallback): before/after PNGs with prices (owner choice). Catalog sync silent.
- Non-empty: PNG (`menuAvailabilityImage.js`); 08:00 album: Team KPI, it, Google PNG. Empty: text; Google PNG alone.
- Exclude archived products/categories; keep exact sent snapshots.

## Investor

- Lifecycle `178`, name/role/start `250`, Remote `253`: immutable Russian Investor events.
- Ingredient `189`, month close/reopen `259`, menu price `270`, Inventory `277`, expense delete `307` share a queue; before/after, actor. No-op saves silent. `ingredient-events` → `salary_events`; unknown sends held.
- Order deletes need a reason (`184`); Investor alerts snapshot total, actor, tenders. Corrections/splits (`201`) notify Investor once (before/after); checkout never (`289`).
- New cash expenses (text) and Bazaar purchases (one localized PNG + caption, no text receipt) notify Investor via legacy `salary_events`.
- Investor daily album: yesterday’s financial/payroll, sales mix, live unpaid, uncancelled orders (place/id/time/status/total/items); RU labels/catalog names, saved-name fallback; renderer drops paid/cancelled. No Bazaar totals/Tech Card images, even on retry/manual send. Keep historical ledgers.
- Bazaar PNGs group numbered items by saved RU category: paid/normal prices, signed variance (red above, green below), total. Missing normal prices stay unset.
- Investor: image-only, retryable render errors, no text fallback; marked sent only after each photo’s message id.
- Employee meal daily aggregate (count formula) goes to Investor too.
- `307`: expense deletes (trigger) → Investor `Расход удалён`, deleter, month total.

## Status messages

- Group identical product/options/notes/price/unit rows, ignoring variant-note language.
- `Официант`: saved `waiter_name` across rounds; fallback `Не указан`, never closer.
- Sum `cashback_earned`; omit zero. After payment: `💳 [owner] · кешбэк + [amount] UZS`; escaped snapshot names or `Карта лояльности`.
- `185` first. `api/telegram/_lib/orderStatusDelivery.js` tracks new messages; order deletion marks combined messages removed, minute cron retries. Missing ones succeed; errors recorded.
- `197`/`198`: private paid-order estimates snapshot order/daily KPI. `203`/`213`: cuts use the opening cutoff on the Tashkent payment date; Salary events snapshot before/after times. `202` cancels queued and marks sent deleted-order notices removed (incl. orphans); minute `employee-order-kpi` cron retries; uncertain sends held. Migrations before sender/UI; prior estimates frozen. Tests: `tests/timeBasedKpi.test.js`.
- Morning watchdog retries unstarted/failed/skipped (incl. alerted) Investor albums after KPI finalization; needs a saved message ID, never replays sent/pending. Save alert ID/chat/error after confirmed send.
- `210`: see [salary orders](salary-orders.md).
