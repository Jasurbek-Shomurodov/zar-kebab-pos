# Menu, Inventory, and Tech Cards

## Entry points

- Pages: `src/pages/AdminMenu.jsx` (modules: `src/components/adminMenu/`), `src/pages/TechCards.jsx`, `src/pages/PublicMenu.jsx`, `src/pages/TelegramMiniApp.jsx`
- Helpers: `src/lib/menuItems.js`, `src/lib/menuPricing.js`, `src/lib/menuMedia.js`, `src/lib/menuItemCosts.js`, `src/lib/techCards.js`
- Database: `src/lib/db.js`, migrations `139`, `149`–`151`, `154`–`156`, `223`, `241`, `242`, `285`
- Focused tests: `tests/menuItems.test.js`, `tests/menuArchiveSafety.test.js`, `tests/menuStock.test.js`, `tests/menuMedia.test.js`, `tests/techCards.test.js`, `tests/techCardsFeature.test.js`, `tests/sourceGuards.menu.test.js`, `tests/sourceGuards.public-menu.test.js`, `tests/menuNameValidation.test.js`
- Product/category names (uz/ru/en) start with a capital or digit; Admin Menu blocks saving (`src/lib/menuItemText.js`). Cards: `LuxMenuCard` (`MenuProductCards.jsx`).

## Visibility

- Public order: Corporate Sets (`c1789462941735`), Deals, others; card follows All.
- `frozen_shop` (`272`): `/frozen-meals` only; POS sells.
- `menu_items.available` affects waiter orderability only. Public/Telegram still show active unavailable meals.
- `public_hidden` is owner-controlled; non-owner saves preserve it; new products visible.
- Manage Menu may create unavailable products, toggle availability (DB).
- `cashier_only`, schedules, category/option visibility and `deleted_at` are separate controls.
- Schedules gate waiter ordering only; public/Telegram list scheduled rows all day with a time label (`isPublicMenu*`, `241`).
- Category `visible_weekdays` (`285`) + time = `isWithinMenuSchedule`.
- `deleted_at` is the archive boundary; availability never brings archived products/categories back.
- Archive/restore requires Manage Menu (any role; `223`). Telegram says archived, not deleted.
- `stock_count` is shelf stock, never visibility/orderability.

## Product costs and history

- Normal/cashier-quick products require positive protected parent cost.
- Create product + cost atomically (media-aware RPC); never insert the public product first.
- Protected costs: `menu_item_costs` (variants: `variant_costs`). Public options: names, prices only.
- `order_items.cost_price` is a sale-time snapshot; reporting never falls back to today's cost.
- Price/cost edits affect future order items only; never rewrite paid revenue, profit, saved costs.
- Catalog deletion is archival; physical deletion rejected (reports).
- Margin `(price-cost)/price`.

## Availability notifications

- Availability changes, creation, archival queue immutable Russian Team events (snapshots).
- Edits/restoration send nothing; archival keeps `available`; saves share the DB event.
- Daily 08:00 snapshot of unavailable active products: `telegram.md`.

## Public SEO

- `scripts/prerender-public-seo.mjs` (see header): static, `?lang=` pages, sitemap. Copy `src/lib/publicSeo.js`, `src/lib/festiveEvents.js`; no prices/costs.

## Inventory

- Payment deducts non-cancelled piece quantities once, in the atomic unpaid-to-paid transition.
- Parent and selected-variant stock clamp at zero; `orders.stock_deducted_at` prevents double deduction.
- Weight stock is decimal.
- Old paid orders never re-deduct.

## Media and text

- `media_urls[0]` is the cover and stays synchronized with `image_url`.
- Gallery: image/GIF/MP4/WebM; new products need a still (`222`).
- Delete old R2 media after save, temp uploads on cancel.
- Upload errors render in `ImageUploadField`, not `SortableItemCard`.
- Trim localized text at editor/write/display/DB edges; keep inner spaces/breaks.
- `estimated_prep_minutes`: 1–180 (default 15), not an order promise. `serves` (`271`): 0–100.
- Archive: in-app dialog; Restore clears `deleted_at`, items after their category; restored categories stay hidden.

## Tech Cards

- Exclude Alcohol, Utensils, Carbonated Drinks. Row prices are DB-set from the same-name ingredient (`227`), unit-converted (`228`; `239` `pieces_per_unit` per piece): `313` cost price (`cost_unit_price`/`cost_price_date`, latest Bazaar line, DB-only) else estimate (`normal_unit_price`); Bazaar saves skip `280` (`bazaarIngredientCostPrice` test).
- Each active product has one protected base recipe and one recipe per eligible variant; empty `variant_option_id` means base.
- Ingredient and included-product rows belong to the exact product-and-variant recipe. Portion cost = batch ingredient cost / `portion_count` + component cost.
- Batch output = read-only `calculateTechCardBatchOutput` (ingredient kg; ml as g; no pieces).
- Save the card and complete ingredient list atomically with `save_menu_item_tech_card(payload jsonb)`. `183`/`236`: one sync per save for changed dishes and their includers; unchanged costs skipped, stops at convergence.
- `tech_cards` permission: route/read; Manage Menu: writes.
- Ingredient prices/recipes never enter public, waiter, cashier, order or receipt payloads; Telegram only via `274` (owner-approved).
- `280`: cost ≤ price (DB), `TechCardCostOverrunList`.
- `303`: audited fix of 2 paid costs. `315`: sales cost the day's bazaar price, locked after 4d (undo: `scripts/one-off/`); 2 meats as Go'sht.
- Saving a base recipe syncs the protected parent cost; a variant recipe syncs that option in protected `variant_costs`. Preserve order-item cost snapshots.
- Copied/scaled variant recipes: explicit destination/portion count.
- Components use `selected_options` for variants; empty means base.
- Included quantities: positive, fractional ok.
- Variant cost uses protected variant cost, falling back to protected parent cost. Changing parent selection clears stale options.
- `order_items.tech_card_component_snapshot` freezes chosen options. Payment deducts whole piece components once. Fractional components add proportional cost, never rounded stock movements.
- New orders freeze direct/nested ingredient quantities, units, prices in service-only `order_item_tech_card_ingredient_snapshots`; daily consumption uses paid, non-cancelled quantities. Never expose or backfill them.
- Repeat parents only per distinct variant.
- `186`: `/admin/ingredients` Team access, movement totals (see reporting); canonical snapshot keys.
- Used dishes/ingredients can't archive: `242` dialog (ids, `?variant=&ingredient=`); `304` DB hint, `parseTechCardPartInUse`.
- PDF: `TechCardPdfDownload.jsx`.
- `205`: Take Away/Delivery/Game Club schedule overrides (`always_visible_*`).
- Prune stale staff picks; translate errors on render.
