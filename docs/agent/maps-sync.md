# Maps Menu Sync (Yandex Maps, 2GIS, TripAdvisor) and Reviews

Yandex Business company `34684464035`. Yandex, 2GIS and TripAdvisor have no write API: cabinet work runs in the owner's signed-in Chrome (Claude in Chrome). Sign-in page or captcha: stop and ask; never sign in or solve it.

## Entry points

- Yandex feed (POS → YML, regular prices, Russian names): `api/yandex-menu/_lib/yandexFeed.js`; POS read: `api/_lib/posMenu.js`
- 2GIS CSV (from that YML): `api/_lib/twoGisMenu.js`; TripAdvisor PDF + JSON (from Supabase): `api/_lib/tripAdvisorMenu.js`
- Public routes (`vercel.json` → `api/google-reviews/run.js`): `/yandex-menu.yml`, `/2gis-menu.csv`, `/yandex-photos/<name>.jpg`
- Script: `scripts/maps-menu-sync.mjs` (`npm run maps:menu`; alias `yandex:menu`); entrance check `scripts/maps-location.mjs`; report image `api/telegram/_lib/mapsMenuSyncImage.js`
- Tests: `tests/yandexMenuFeed.test.js`, `tests/twoGisMenu.test.js`, `tests/tripAdvisorMenu.test.js`, `tests/mapsMenuSyncScript.test.js`, `tests/mapsLocation.test.js`
- Last uploads: `deliverables/yandex-menu-regular.yml`, `deliverables/2gis-menu.csv`, `deliverables/tripadvisor-menu.pdf` (+ `.json` baseline)
- Local scheduled tasks (`~/.claude/scheduled-tasks/`): `yandex-menu-sync` 09:00 Tashkent (sync; on change uploads to Yandex and edits the published TripAdvisor menu; Team report; commit); `yandex-5-star-replies` 08:00

## Cabinet pages

- Yandex price list `https://yandex.ru/sprav/34684464035/p/edit/price-lists/`; reviews `…/p/edit/reviews/` (20 a page, `?page=2`); posts: О компании → Публикации
- 2GIS `https://account.2gis.com/` → Товары и услуги
- TripAdvisor (location `34843209`, claimed 2026-12-11): `https://www.tripadvisor.com/menu?locationId=34843209`

## Menu sync

`npm run maps:menu` syncs every map in `PROVIDER_INFO`; a new map is an entry there and in `FILE_MAPS` (baseline file, parser) plus its builder. Google (api): the 04:20 cron publishes and records `menu.syncedAt` in `google_business_daily_digests`; the script skips Google if today's run succeeded, else triggers `/api/google-reviews/run?task=menu` with `CRON_SECRET`. Yandex (upload) and 2GIS (link) are built from the live feed; TripAdvisor (upload) reads Supabase (`.env.local` service key; English names are not in the feed), and a failed read skips only it. Each file is diffed against its committed copy; `deliverables/maps-sync-state.json` records each map's last menu hash, and a map already holding it is skipped. After uploading, `npm run maps:menu -- --uploaded --provider=<maps uploaded>` records the state and sends the Team group (`team_events`) one Russian PNG (a tile per map, Google review replies, `--note` lines). Commit the deliverables and the state file. Empty lists are refused (an upload replaces the whole list).

Listed: only archived dishes and categories leave. Stop-list, public-hidden and hidden-category dishes (Бизнес-ланч) stay (owner rule). Frozen-shop, Utensils, Corporate set never listed.

Prices: Yandex regular; Google, 2GIS, TripAdvisor tourist (`calculateUnitPrice(…, PRICE_MODE_TOURIST)`: ×1.2 to 1000, owner rule 2026-11-28).

Yandex: cabinet source **Вручную**. Descriptions over 250 characters are trimmed with `…`; fix names in the POS admin (`admin.zarkebab.uz/admin/menu/product/<id>`), not the file; variants are `<dish> (<label>)`. **Загрузить XLS/YML**, then `file_upload` to the hidden `UploadPriceListForm-HiddenInput`. Success (~15 s): "Прайс-лист успешно загружен, список товаров обновлен".

2GIS: same dishes minus Алкоголь (`TWO_GIS_EXCLUDED_CATEGORIES`). Columns `name;price;currencyId;measure;available;category;url;picture;vendor;id;description`, UTF-8; ids ≤20 letters/digits (long ones hashed), all-caps names recased, descriptions ≤500 without promo words or links. Org `70000001117461512` uses **По ссылке** `https://www.zarkebab.uz/2gis-menu.csv` (refetched daily); switching to a file upload deletes the list.

TripAdvisor: never re-upload (AI **Upload menu** garbles it into a self-publishing draft). Edit the one published menu **Zar Kebab – Main Menu** dish by dish from the dry-run diff, tourist prices, then Save & Publish; unmatched changes are skipped and reported (owner, 2026-12-12). The PDF + JSON stay the baseline: English (no English name → Russian; fix in the POS), tourist UZS, a line per public variant, alcohol kept. Profile: cuisines Barbecue/Central Asian/Uzbek (no Turkish), $5–$12; logo is the main photo.

Entrance: each sync (unless `--skip-location`) flags a Yandex/2GIS pin >10 m from `VENUE_ENTRANCE` (north side, Sayilgoh street), also on the report. 2GIS: fix via the firm page's "Нашли ошибку в данных?" → Вход в здание.

WebP menu photos go out as JPEG via `/yandex-photos/<name>.jpg`.

## Posts, photos, videos

Google: `npm run maps:content -- post|media|posts|photos|delete-post|delete-media` (`googleContent.js`); previews unless `--publish`; owner OKs first. Others: cabinet in Chrome. Google takes public media URLs (R2 `maps-content/`); Yandex posts are photo-only; 2GIS has no posts, videos 4 s–1 min.

## Review replies

Unanswered Yandex reviews, via `javascript_tool`:

```js
[...document.querySelectorAll('.Review')].map((r, i) => ({ i,
  stars: (r.querySelector('.StarsRating')?.className.match(/value_(\d+)/) || [])[1], // 10 = 5★, 4 = 2★
  unanswered: !!r.querySelector('.BusinessResponseDraft textarea'), text: r.innerText.slice(0, 500),
})).filter(r => r.unanswered)
```

"читать далее" expands long reviews; earlier replies set the tone.

House style (owner's rules):

- Reviewer's language and script; stars-only gets Russian. Always "Zar Kebab", never staff names. First name when real.
- Positive: 1–3 sentences, thank, name what they praised, invite back.
- Negative: thank, apologise, restate each complaint, say it was passed to the team and what will be checked, invite back ("Будем рады, если дадите нам ещё один шанс."). No discounts, refunds, prices, links, phones; never argue or promise the unverified.
- Leave reviews by the owner's family (Shomurodov / Шомуродов) untouched.
- The scheduled task answers 5★; 1–4★ wait for the owner.

Posting: click the textarea, type, click the round arrow at its right (not the chips). Success: toast "Ответ отправлен" and "Ответ компании" dated today.

## Posts and profile

Posts are Russian, no Акция without a real offer, each ending "К счёту добавляется обслуживание 15%". Earlier texts: `deliverables/yandex-posts-draft.md`. Hours, features, average bill mirror Google.
