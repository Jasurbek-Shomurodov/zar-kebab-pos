# Equipment Inventory

Register of the physical equipment the cafe owns (plates, spoons, forks), each with an optional photo and a count. This is not menu `stock_count`: nothing is consumed by orders and it has no cost, recipe, or reporting effect.

## Entry points

- Page: `src/pages/Inventory.jsx` at `/admin/inventory`, in the Kitchen & stock drawer group
- Helpers: `src/lib/inventory.js` (pure rules), `src/lib/inventoryPhoto.js` (browser photo handling)
- Database: `migrations/276_inventory_items.sql`; apply it before the frontend, because Team cannot save the `inventory` feature until its constraint allows it
- Investor alerts: `migrations/277_inventory_investor_notifications.sql`, `api/telegram/_lib/inventoryMessages.js`; deploy the sender before applying 277
- Tests: `tests/inventoryFeature.test.js`, `tests/inventoryNotifications.test.js`; SQL: `scripts/check-inventory-migration.mjs`

## Rules

- `inventory` is an independent Team feature: owner/admin holders edit, viewer holders read. Bazaar, Ingredients and Tech Cards access do not grant it, and no one but implicit owners has it until it is ticked in Team.
- RLS enforces this. There is no DELETE grant or policy: archive with `is_active`, restore by setting it back.
- One active item per name, case-insensitively (`23505` shows the duplicate message). Archived names may repeat.
- The `inventory_items_stamp` trigger owns `counted_at` and `counted_by_name`. They change only when `quantity` changes, so clients cannot forge them and retries do not move them.
- There is no count history: the card shows the last change only.
- A new active item or a real count change queues one immutable Investor event (`277`). Adds send the stored photo by URL; a photo Telegram refuses falls back to text. Name, photo and note edits, archive/restore, retries and service writes stay silent.
- Saves upsert with a client id chosen when the popup opens, so a retry cannot create a second row. A network failure reconciles against the row first.
- The page loads its own rows, pages past the PostgREST cap, and stays out of POS hydration and realtime. Failures are stored raw and localized on render.

## Photos

- Serverless functions are at the deployment limit, so photos reuse `api/menu-image/upload.js` and `api/menu-image/delete.js` with `?scope=inventory`. That scope needs `inventory` write access and can only touch keys under `menu/inventory/`; other scopes still need Manage Menu.
- Phone photos exceed the 4 MB upload limit, so the browser shrinks them to 1280px JPEG first. Menu media is never recompressed.
- A replaced photo is deleted only after the save succeeds. A photo uploaded in the popup is removed on cancel, unless the last save's outcome is unknown.

## Stock write-offs (`314`)

Goods that were lost, spoiled or broken: an ingredient (10 kg of meat) or a menu product (100 Coca-Cola). Unrelated to the equipment register above.

- Page: `src/pages/IngredientWriteOffs.jsx` at `/admin/ingredients/write-offs` (the Write-offs tab of Ingredients, `ingredients` access), body `src/components/StockWriteOffs.jsx`
- Helpers: `src/lib/stockWriteOffs.js` (pure rules, `profitAfterStockWriteOffs`, `menuItemStockSummary`), `src/lib/stockWriteOffsData.js` (RPC calls)
- Database: `migrations/314_stock_write_offs.sql`: table `stock_write_offs` (RPC-only, no grants), `write_off_stock`, `cancel_stock_write_off`, `get_stock_write_offs`, `get_stock_write_off_totals`
- Investor alerts: `api/telegram/_lib/stockWriteOffMessages.js` through the `189` queue; deploy the sender before applying 314
- Tests: `tests/stockWriteOffs.test.js` (database), `tests/stockWriteOffReports.test.js` (reports, Telegram, page rules)

Rules:

- Owners/admins with `ingredients` write and cancel. The totals RPC also answers Dashboard, Accounting, Reports and Financial analysis holders. Values are cost data: never send them to waiter, cashier or public payloads.
- The database prices every write-off and freezes it: ingredient = Daily Bazaar cost price, else the estimate; product = its variant cost, else its cost price.
- A counted product or variant (`stock_count` > 0) is lowered by the write-off, and a variant write-off lowers the product count as a sale does. More than the count is refused. A count of 0 means "not counted": the loss is recorded, no count changes. Ingredients have no on-hand count.
- A product with variants needs the variant. Piece products take whole numbers, kg products decimals.
- Date: today or up to 3 days back (Tashkent), never in a closed month. Rows are never deleted or edited: cancel keeps the row, restores the counts once and leaves the totals.
- The id is made by the client. The same id with the same data returns the saved row; a timed-out save is reconciled against the list before any retry.
- A write-off is never an `expenses` row. The purchase is already an expense, so cash figures (Accounting "Left", Reports net income, Monthly estimate, Plan, Where we stand, Owner profit) only mention write-offs and never subtract them.
- Figures built on the cost of what was sold subtract them once, through `profitAfterStockWriteOffs`: Dashboard net profit, Financial analysis gross profit (period KPI, statement and the Overall month rows), the assistant summary, the day profit in the completed-order Telegram message, and the daily Investor report (text and image). An unknown total (RPC missing or refused) is shown as no line, never as a made-up zero line.
- The daily Investor report is sent once: a write-off backdated after it went out reaches Investor only as its own queue message.
- The page keeps the client id across edits until a save is known to be stored; an id the database already holds with other data is refused (`alreadySaved`) instead of saved twice.
- Break-even snapshots store the profit before write-offs (`netProfitBeforeStockWriteOffs`), so the saved day still adds up from its listed costs.
- The admin menu card shows "Available: N" for a counted product and one badge per counted variant.
