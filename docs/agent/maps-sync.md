# Maps Menu Sync (Yandex Maps, 2GIS, TripAdvisor) and Reviews

Yandex Business company `34684464035`. Yandex, 2GIS, TripAdvisor: no write API; use the owner's signed-in Chrome. Sign-in or captcha: stop, ask.

## Entry points

- Yandex feed (POS → YML, regular prices, Russian names): `api/yandex-menu/_lib/yandexFeed.js`; POS read: `api/_lib/posMenu.js`
- 2GIS CSV (from that YML): `api/_lib/twoGisMenu.js`; TripAdvisor PDF + JSON (from Supabase): `api/_lib/tripAdvisorMenu.js`
- Public routes (`vercel.json` → `api/google-reviews/run.js`): `/yandex-menu.yml`, `/2gis-menu.csv`, `/yandex-photos/<name>.jpg`
- Script: `scripts/maps-menu-sync.mjs` (`npm run maps:menu`; alias `yandex:menu`); entrance check `scripts/maps-location.mjs`; report image `api/telegram/_lib/mapsMenuSyncImage.js`
- Tests (`tests/`): `yandexMenuFeed`, `twoGisMenu`, `tripAdvisorMenu`, `mapsMenuSyncScript`, `mapsLocation`, `mapsReport`, `mapsRatingsCardImage` (`.test.js`)
- Last uploads: `deliverables/yandex-menu-regular.yml`, `deliverables/2gis-menu.csv`, `deliverables/tripadvisor-menu.pdf` (+ `.json` baseline)
- Task `~/.claude/scheduled-tasks/yandex-menu-sync` (11:00; the only maps sync, no Google cron since `306`) runs `maps/<map>.md` per map: menu, reviews, report; then commit. `yandex-5-star-replies` (manual): Pixel only

## Daily map reports

After replies, `npm run maps:report -- --all --dir=/tmp` (`scripts/maps-report.mjs`) reads `/tmp/zar-maps-<map>.json` and sends ONE daily Team message (menu, replies, what to improve), then the ratings card (`mapsRatingsCardImage.js`; `--no-card`): day-file `stats` `{rating, ratings, reviews}` (Google: API); new = rise since `~/.zar-kebab/maps-ratings-state.json`. Ad-hoc: `--provider=<map>`. New map: runbook, task row, `MAP_REPORTS`, here.

## Cabinet pages

- Yandex price list `https://yandex.ru/sprav/34684464035/p/edit/price-lists/`; reviews `…/p/edit/reviews/` (20 a page, `?page=2`); posts: О компании → Публикации
- 2GIS `account.2gis.com` → Товары и услуги
- TripAdvisor (location `34843209`): `https://www.tripadvisor.com/menu?locationId=34843209`

## Menu sync

`npm run maps:menu` syncs every map in `PROVIDER_INFO`; a new map is an entry there and in `FILE_MAPS` (baseline file, parser) plus its builder. Google (api): published from this Mac (`runGoogleMenuSync`, `GOOGLE_BUSINESS_*`). Yandex (upload) and 2GIS (link) are built from the live feed; TripAdvisor reads Supabase (service key; English names are not in the feed); a failed read skips only it. Each file is diffed against its committed copy; `deliverables/maps-sync-state.json` holds each map's last menu hash (a map holding it is skipped). After uploading, `npm run maps:menu -- --uploaded --provider=<maps uploaded>` records the state and sends the menu-diff PNG to Team. Commit the deliverables and state. Empty lists are refused (an upload replaces the list).

Only archived dishes and categories leave; stop-list, public-hidden and Бизнес-ланч stay (owner rule). Frozen-shop, Utensils, Corporate set never listed.

Prices: Yandex regular; Google, 2GIS, TripAdvisor tourist (`calculateUnitPrice(…, PRICE_MODE_TOURIST)`: ×1.2 to 1000, owner rule 2026-11-28).

Yandex: cabinet source **Вручную**. Descriptions >250 trimmed with `…`; fix names in the POS admin (`admin.zarkebab.uz/admin/menu/product/<id>`), not the file; variants are `<dish> (<label>)`. **Загрузить XLS/YML**, then `file_upload` to the hidden `UploadPriceListForm-HiddenInput`. Success (~15 s): "Прайс-лист успешно загружен".

2GIS: same dishes minus Алкоголь (`TWO_GIS_EXCLUDED_CATEGORIES`). Columns `name;price;currencyId;measure;available;category;url;picture;vendor;id;description`, UTF-8; ids ≤20 letters/digits (long ones hashed), all-caps names recased, descriptions ≤500 without promo words or links. Org `70000001117461512` uses **По ссылке** `https://www.zarkebab.uz/2gis-menu.csv` (refetched daily); switching to a file upload deletes the list.

TripAdvisor: never re-upload (AI **Upload menu** garbles it into a self-publishing draft). Edit the one published menu **Zar Kebab – Main Menu** dish by dish from the dry-run diff, tourist prices, then Save & Publish; unmatched changes are skipped and reported (owner, 2026-12-12). The PDF + JSON stay the baseline: English (no English name → Russian; fix in the POS), tourist UZS, a line per public variant, alcohol kept. Profile: cuisines Barbecue/Central Asian/Uzbek (no Turkish), $5–$12; logo is the main photo.

Entrance: each sync (unless `--skip-location`) flags a Yandex/2GIS pin >10 m from `VENUE_ENTRANCE`, also on the report. 2GIS: fix via the firm page's "Нашли ошибку в данных?" → Вход в здание. WebP menu photos go out as JPEG via `/yandex-photos/<name>.jpg`.

## Posts, photos, videos

Google: `npm run maps:content -- post|media|posts|photos|delete-post|delete-media` (`googleContent.js`); previews unless `--publish`; owner OKs first. Others: cabinet in Chrome. Google takes public URLs (R2 `maps-content/`); Yandex posts photo-only; 2GIS no posts.

## Review replies

Yandex: `.Review`; stars `.StarsRating` `value_N` in half-stars (10 = 5★); unanswered has `.BusinessResponseDraft textarea`. Post: click it, type, the round arrow (not chips). Success: "Ответ отправлен".

2GIS: `account.2gis.com/orgs/<org>/reviews`, **Без ответа**, source 2GIS only; stars `.rating__front-…` width/90px; Ответить → Опубликовать (never Предложить ответ).

TripAdvisor: `…/reviews?locationId=34843209`, **No response**; stars are the `svg title` "N of 5 bubbles". Chevron → "Your response" → **Submit**. Success: it leaves No response (replies are moderated).

House style (owner's rules):

- Reviewer's language and script; stars-only gets Russian. Always "Zar Kebab", never staff names. First name when real.
- Positive: 1–3 sentences, thank, name what they praised, invite back.
- Negative: thank, apologise, restate each complaint; prices: maps/website menus may have been out of sync; service/food: passed to the team, we'll improve; invite back ("Будем рады, если дадите нам ещё один шанс."). No discounts, refunds, prices, links, phones; never argue or promise the unverified.
- Leave reviews by the owner's family (Shomurodov / Шомуродов) untouched.
- The task answers every review, any rating (Google: `npm run maps:google-reviews -- list|reply`).

## Posts and profile

Posts: Russian, no Акция without a real offer, ending "К счёту добавляется обслуживание 15%". Earlier texts: `deliverables/yandex-posts-draft.md`. Hours, features, bill as Google.
