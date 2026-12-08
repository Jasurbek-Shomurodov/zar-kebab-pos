import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
  NEW_YEAR_COPY,
  NEW_YEAR_MAX_GUESTS,
  NEW_YEAR_MIN_GUESTS,
  NEW_YEAR_TABLES,
  NEW_YEAR_URL,
  buildNewYearTable,
  clampNewYearGuests,
  daysUntilNewYear,
  newYearFor,
  newYearJsonLd,
  newYearRequestText,
  newYearSeo,
} from '../src/lib/newYearContent.js'
import { SECTION_PAGES, newYearBody, newYearDishes, renderPage } from '../scripts/prerender-public-seo.mjs'
import { newYearBotUrl, newYearStartPayload, parseNewYearStartCommand } from '../src/lib/newYearContent.js'
import { parseAttendanceCheckinCommand } from '../src/lib/attendance.js'
import { parseEmployeeStartToken } from '../api/telegram/_lib/salaryMessages.js'
import { FESTIVE_EVENTS, activeFestiveEvent, findFestiveEvent, parseFestiveStartCommand } from '../src/lib/festiveEvents.js'
import {
  buildFestiveContactMessage as buildNewYearContactMessage, buildFestiveTableImageSvg as buildNewYearTableImageSvg,
  buildFestiveTeamCaption as buildNewYearTeamCaption, claimTeamRequest,
  handleFestiveContact as handleNewYearContact, handleFestiveStart as handleNewYearStart,
  renderFestiveTableImage as renderNewYearTableImage,
} from '../api/telegram/_lib/festiveRequest.js'

const root = path.resolve(import.meta.dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const template = read('index.html')

const menu = [
  { id: 'a', external_id: 'MI-ZT9WTF9HUU', name_ru: 'Заркебаб ассорти', name_en: 'Zarkebab assorti', name_uz: 'Zarkebab assorti', price: 350000, image_url: 'https://cdn.example/assorti.webp', cost_price: 99999 },
  { id: 'b', external_id: 'MI-VVBHXAD4ZV', name_ru: 'Салат «Оливье»', name_en: 'Olivier Salad', name_uz: 'Olivye salati', price: 46000, old_price: 60000 },
  { id: 'c', external_id: 'MI-D61E433220', name_ru: 'Ачичук', name_en: 'Achichuk', name_uz: 'Achichuq', price: 25000, available: false },
  { id: 'd', external_id: 'MI-TCRNNQ2W88', name_ru: 'Хлебное ассорти', name_en: 'Assorted bread', name_uz: 'Non assorti', price: 0 },
  { id: 'e', external_id: 'MI-F2537BDB86', name_ru: 'Компот', name_en: 'Compote', name_uz: 'Kompot', price: 23000, public_hidden: true },
]
const grill = NEW_YEAR_TABLES.find(table => table.id === 'grill')

test('the celebrated year and the countdown follow Tashkent time', () => {
  assert.equal(newYearFor(Date.parse('2026-12-07T10:00:00Z')), 2027)
  // 31 December 19:00 UTC is already 1 January 00:00 in Tashkent.
  assert.equal(newYearFor(Date.parse('2026-12-31T18:59:00Z')), 2027)
  assert.equal(newYearFor(Date.parse('2026-12-31T19:00:00Z')), 2027)
  assert.equal(newYearFor(Date.parse('2027-01-20T10:00:00Z')), 2027)
  assert.equal(newYearFor(Date.parse('2027-02-01T10:00:00Z')), 2028)
  assert.equal(daysUntilNewYear(Date.parse('2026-12-30T19:00:00Z')), 1)
  assert.equal(daysUntilNewYear(Date.parse('2026-12-31T18:00:00Z')), 1)
  assert.equal(daysUntilNewYear(Date.parse('2026-12-31T19:00:00Z')), 0)
  assert.equal(daysUntilNewYear(Date.parse('2027-01-05T00:00:00Z')), 0)
  assert.equal(NEW_YEAR_COPY.ru.countdownDays(1), '1 день')
  assert.equal(NEW_YEAR_COPY.ru.countdownDays(3), '3 дня')
  assert.equal(NEW_YEAR_COPY.ru.countdownDays(11), '11 дней')
  assert.equal(NEW_YEAR_COPY.ru.countdownDays(24), '24 дня')
  assert.equal(NEW_YEAR_COPY.ru.guestsUnit(21), '21 гость')
  assert.equal(NEW_YEAR_COPY.en.countdownDays(1), '1 day')
  assert.equal(NEW_YEAR_COPY.en.guestsUnit(8), '8 guests')
  assert.equal(NEW_YEAR_COPY.uz.countdownDays(5), '5 kun')
})

test('an example table sums live menu prices and skips dishes that cannot be served', () => {
  const built = buildNewYearTable(grill, 8, menu)
  // Unavailable, zero-priced and hidden dishes and dishes missing from the menu drop out; the rest scale by guests.
  assert.deepEqual(built.rows.map(row => [row.key, row.quantity, row.total]), [
    ['MI-ZT9WTF9HUU', 2, 700000],
    ['MI-VVBHXAD4ZV', 4, 184000],
  ])
  assert.equal(built.total, 884000)
  assert.equal(built.perGuest, 110500)
  assert.equal(built.rows[0].path, '/menu/item/MI-ZT9WTF9HUU')
  // The discounted current price is used, never the old one, and never a cost.
  assert.equal(built.rows[1].price, 46000)
  // Quantities round up: nine guests need a third platter.
  assert.equal(buildNewYearTable(grill, 9, menu).rows[0].quantity, 3)
  assert.deepEqual(buildNewYearTable(grill, 8, []), { guests: 8, rows: [], total: 0, perGuest: 0 })
  assert.equal(buildNewYearTable(null, 8, menu).rows.length, 0)

  assert.equal(clampNewYearGuests(0), NEW_YEAR_MIN_GUESTS)
  assert.equal(clampNewYearGuests(999), NEW_YEAR_MAX_GUESTS)
  assert.equal(clampNewYearGuests('12'), 12)
  assert.equal(clampNewYearGuests('abc'), 8)
})

test('every example dish is a link key and every table is titled in three languages', () => {
  for (const table of NEW_YEAR_TABLES) {
    assert.ok(table.dishes.length >= 5, table.id)
    for (const dish of table.dishes) {
      assert.match(dish.key, /^MI-[A-Z0-9]+$/)
      assert.ok(dish.per >= 1)
    }
    for (const lang of ['ru', 'uz', 'en']) assert.equal(NEW_YEAR_COPY[lang].tables[table.id].length, 2, `${lang} ${table.id}`)
  }
})

test('copy has the same shape in Uzbek, Russian and English and fits search snippets', () => {
  const shape = value => {
    if (Array.isArray(value)) return value.map(shape)
    if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, shape(value[key])]))
    return typeof value
  }
  assert.deepEqual(shape(NEW_YEAR_COPY.uz), shape(NEW_YEAR_COPY.ru))
  assert.deepEqual(shape(NEW_YEAR_COPY.en), shape(NEW_YEAR_COPY.ru))
  const now = Date.parse('2026-12-07T10:00:00Z')
  for (const lang of ['ru', 'uz', 'en']) {
    const seo = newYearSeo(lang, now)
    assert.ok(seo.title.length <= 60, `${lang} title ${seo.title.length}`)
    assert.ok(seo.description.length <= 160, `${lang} description ${seo.description.length}`)
    assert.match(seo.title, /2027 — Zar Kebab$/)
    assert.match(seo.description, /\+998 91-509-55-45/)
    assert.equal(seo.url, 'https://www.zarkebab.uz/new-year')
  }
  assert.equal(newYearSeo('fr', now).title, newYearSeo('ru', now).title)
  assert.match(NEW_YEAR_COPY.ru.seoKeywords, /новогодний корпоратив Ташкент/)
  assert.match(NEW_YEAR_COPY.uz.seoKeywords, /Yangi yil korporativ Toshkent/)
  assert.match(NEW_YEAR_COPY.en.seoKeywords, /New Year corporate party Tashkent/)
})

test('the booking request carries only what the guest picked', () => {
  const built = buildNewYearTable(grill, 8, menu)
  const text = newYearRequestText('en', { guests: built.guests, tableTitle: 'From the grill', rows: built.rows })
  assert.equal(text, [
    'Hello! I would like to book a New Year table at Zar Kebab.',
    'Guests: 8',
    'Table: From the grill',
    '• Zarkebab assorti × 2',
    '• Olivier Salad × 4',
    'Date and time: ',
  ].join('\n'))
  assert.match(newYearRequestText('xx', { guests: 4, tableTitle: 'Стол' }), /^Здравствуйте!/)
})

test('structured data describes the page, the service and the visible FAQ without prices', () => {
  const data = newYearJsonLd({ items: menu, image: 'https://cdn.example/assorti.webp', now: Date.parse('2026-12-07T10:00:00Z') })
  const byType = Object.fromEntries(data['@graph'].map(node => [node['@type'], node]))
  assert.equal(byType.WebPage.url, NEW_YEAR_URL)
  assert.equal(byType.WebPage.primaryImageOfPage, 'https://cdn.example/assorti.webp')
  assert.deepEqual(byType.WebPage.about, { '@id': 'https://www.zarkebab.uz/#restaurant' })
  assert.equal(byType.BreadcrumbList.itemListElement.at(-1).item, NEW_YEAR_URL)
  assert.deepEqual(byType.Service.provider, { '@id': 'https://www.zarkebab.uz/#restaurant' })
  assert.equal(byType.Service.availableChannel.servicePhone.telephone, '+998915095545')
  assert.equal(byType.Service.hasOfferCatalog.itemListElement[0].itemOffered.url, 'https://www.zarkebab.uz/menu/item/MI-ZT9WTF9HUU')
  const faqCount = NEW_YEAR_COPY.ru.faq.length + NEW_YEAR_COPY.uz.faq.length + NEW_YEAR_COPY.en.faq.length
  assert.equal(byType.FAQPage.mainEntity.length, faqCount)
  assert.equal(byType.FAQPage.mainEntity[0].name, NEW_YEAR_COPY.ru.faq[0][0])
  assert.equal(byType.FAQPage.mainEntity[0].acceptedAnswer.text, NEW_YEAR_COPY.ru.faq[0][1])
  const json = JSON.stringify(data)
  assert.doesNotMatch(json, /350000|46000|99999|"price"/)
  // Without the menu the page still gets its page, breadcrumb, service and FAQ.
  const bare = newYearJsonLd()
  assert.equal(bare['@graph'].find(node => node['@type'] === 'Service').hasOfferCatalog, undefined)
  assert.equal(bare['@graph'].find(node => node['@type'] === 'WebPage').primaryImageOfPage, undefined)
})

test('the prerendered page is crawler-readable in three languages and leaks no prices or costs', () => {
  const page = SECTION_PAGES.find(entry => entry.route === '/new-year')
  assert.ok(page)
  assert.equal(page.priority, '0.9')
  const rendered = page.render(menu)
  assert.equal(rendered.image, 'https://cdn.example/assorti.webp')
  const html = renderPage(template, { title: page.title, description: page.description, url: NEW_YEAR_URL, ...rendered })
  assert.match(html, /<title>Новогодний корпоратив в Ташкенте \d{4} — Zar Kebab<\/title>/)
  assert.match(html, /<link rel="canonical" href="https:\/\/www\.zarkebab\.uz\/new-year" \/>/)
  assert.match(html, /<meta property="og:image" content="https:\/\/cdn\.example\/assorti\.webp" \/>/)
  assert.match(html, /<section lang="ru">\s*<h1>Новогодний дастархан и корпоратив в Zar Kebab<\/h1>/)
  assert.match(html, /<section lang="uz">\s*<h2>Zar Kebab’da Yangi yil dasturxoni va korporativ<\/h2>/)
  assert.match(html, /<section lang="en">\s*<h2>New Year dastarkhan and corporate parties at Zar Kebab<\/h2>/)
  assert.equal(html.match(/<h1>/g).length, 1)
  assert.match(html, /<a href="\/menu\/item\/MI-ZT9WTF9HUU">Заркебаб ассорти<\/a>/)
  assert.match(html, /<h3>Где отметить новогодний корпоратив в Ташкенте\?<\/h3>/)
  assert.match(html, /<h3>Is Zar Kebab open on 31 December and 1 January\?<\/h3>/)
  assert.match(html, /"@type":"FAQPage"/)
  assert.match(html, /href="tel:\+998915095545"/)
  assert.match(html, /<a href="\/new-year">Новый год и корпоративы<\/a>/)
  assert.doesNotMatch(html, /350000|350 000|99999/)
  // A dish hidden from the public menu never reaches the static page.
  assert.doesNotMatch(html, /MI-F2537BDB86/)
  assert.deepEqual(newYearDishes(menu).find(table => table.id === 'grill').items.map(item => item.id), ['a', 'b', 'c', 'd'])
  // No menu at build time: the copy and FAQ are still there, without dish lists or a custom image.
  const bare = page.render([])
  assert.equal(bare.image, '')
  assert.match(newYearBody([]), /Как забронировать стол на Новый год\?/)
  assert.doesNotMatch(newYearBody([]), /\/menu\/item\//)
})

test('the page is routed, linked, in the sitemap and described for AI assistants', () => {
  const app = read('src/App.jsx')
  assert.match(app, /<Route path="\/new-year" element=\{<NewYearPage \/>\} \/>/)
  assert.match(app, /<Route path="\/new-year"\s+element=\{adminHost \? <Navigate to="\/admin" replace \/> : <NewYearPage \/>\} \/>/)
  const vercel = JSON.parse(read('vercel.json'))
  const rewrite = vercel.rewrites.findIndex(rule => rule.source === '/new-year' && rule.destination === '/new-year.html')
  assert.ok(rewrite >= 0 && rewrite < vercel.rewrites.length - 1)
  // The page must stay indexable.
  assert.doesNotMatch(vercel.headers.find(rule => !rule.has).source, /new-year/)
  assert.match(read('public/sitemap.xml'), /<loc>https:\/\/www\.zarkebab\.uz\/new-year<\/loc>/)
  assert.match(template, /<a href="\/new-year">Новый год и корпоративы<\/a>/)
  assert.match(read('src/pages/PublicMenu.jsx'), /href="\/new-year" onClick=\{onOpenNewYear\}/)
  assert.match(read('src/components/PublicVisit.jsx'), /href="\/new-year" onClick=\{onOpenNewYear\}/)

  const llms = read('public/llms.txt')
  assert.match(llms, /^# Zar Kebab\n/)
  assert.match(llms, /https:\/\/www\.zarkebab\.uz\/new-year/)
  assert.match(llms, /\+998 91-509-55-45/)
  assert.match(llms, /08:00–23:30/)
})

test('the React page uses the lux kit, shared copy and live prices only', () => {
  // The table builder is its own component, shared with the catering page.
  const page = read('src/pages/FestivePage.jsx') + read('src/components/FestiveTableBuilder.jsx')
  assert.match(read('src/pages/FestivePage.jsx'), /<FestiveTableBuilder event=\{event\}/)
  assert.match(read('src/pages/NewYearPage.jsx'), /<FestivePage event=\{NEW_YEAR_EVENT\} \/>/)
  assert.match(page, /className="zk-lux public-page-enter min-h-screen"/)
  assert.match(page, /<LanguageSwitcher variant="lux" \/>/)
  assert.match(page, /from '\.\.\/lib\/festiveTables'/)
  // The festive page is its own thing, not a second catering page.
  assert.doesNotMatch(page, /\/catering|zarkebab-hero-kebab/)
  for (const lang of ['ru', 'uz', 'en']) assert.doesNotMatch(JSON.stringify(NEW_YEAR_COPY[lang]), /кейтеринг|keytering|catering/i)
  assert.match(page, /supabase\.rpc\('get_public_menu_data'\)/)
  assert.match(page, /\.filter\(isPublicMenuItem\)/)
  // Loading is a content-shaped shimmer and a failed load can be retried in place.
  assert.match(page, /menuStatus === 'loading' && <div className="mt-3"><TableShimmer \/><\/div>/)
  assert.match(page, /onClick=\{loadMenu\}/)
  assert.doesNotMatch(page, /Loader2|animate-spin|alert\(|window\.confirm|console\.log/)
  // Changing the language never refetches the menu.
  assert.match(page, /const loadMenu = useCallback\(async \(\) => \{[\s\S]*?\}, \[\]\)/)
  // No hard-coded dish photos, prices or page-local money maths.
  assert.doesNotMatch(page, /r2\.dev|\d{2,3}[  ]?000/)
  assert.doesNotMatch(page, /toLocaleString|toFixed|Intl\.NumberFormat/)
  assert.match(page, /buildFestiveTable\(event, table, guests, items\)/)
  // Every tap target is at least 44px.
  assert.doesNotMatch(page, /\bh-(8|9|10) w-(8|9|10)\b/)
})

test('the page hands the chosen table to the bot as a /start payload nothing else claims', () => {
  assert.equal(newYearStartPayload({ tableId: 'grill', guests: 8, lang: 'ru' }), 'ny_grill_8_ru')
  // Unknown tables and languages fall back; guests are clamped.
  assert.equal(newYearStartPayload({ tableId: 'nope', guests: 500, lang: 'fr' }), 'ny_grill_60_ru')
  assert.deepEqual(parseNewYearStartCommand('/start ny_east_12_uz'), { tableId: 'east', guests: 12, lang: 'uz' })
  assert.deepEqual(parseNewYearStartCommand('/start@zar_bot ny_grand_999_en'), { tableId: 'grand', guests: 60, lang: 'en' })
  for (const text of ['/start', '/start ny_grill_8', '/start ny_other_8_ru', '/start ny_grill_x_ru', '/start ny_grill_8_ru extra', 'ny_grill_8_ru', '/start checkin', undefined]) {
    assert.equal(parseNewYearStartCommand(text), null, String(text))
  }
  // Telegram allows only A-Z, a-z, 0-9, _ and - in a start parameter, 64 characters at most.
  for (const table of NEW_YEAR_TABLES) assert.match(newYearStartPayload({ tableId: table.id, guests: 60, lang: 'en' }), /^[A-Za-z0-9_-]{1,64}$/)
  // Staff check-in and employee links never read a guest's table as theirs.
  assert.equal(parseAttendanceCheckinCommand('/start ny_grill_8_ru'), null)
  assert.equal(parseEmployeeStartToken('/start ny_grill_8_ru'), '')
  assert.equal(newYearBotUrl('@zarkebab_bot', { tableId: 'east', guests: 12, lang: 'uz' }), 'https://t.me/zarkebab_bot?start=ny_east_12_uz')
  assert.equal(newYearBotUrl('', { tableId: 'east', guests: 12, lang: 'uz' }), '')
  assert.equal(newYearBotUrl('bad name', { tableId: 'east', guests: 12, lang: 'uz' }), '')

  const page = read('src/components/FestiveTableBuilder.jsx')
  assert.match(page, /festiveBotUrl\(event, import\.meta\.env\.VITE_TELEGRAM_BOT_USERNAME, \{ tableId: table\.id, guests: built\.guests, lang \}\)\n\s+\|\| `\$\{TELEGRAM_HREF\}\?text=/)
})

test('the table picture shows the guest count, dishes and live totals, never a cost', async () => {
  const built = buildNewYearTable(grill, 21, menu)
  const svg = buildNewYearTableImageSvg(built, { tableId: 'grill', lang: 'ru', photos: { 'MI-ZT9WTF9HUU': 'data:image/jpeg;base64,AAAA' }, now: Date.parse('2026-12-08T10:00:00Z') })
  assert.match(svg, /ZAR KEBAB · 2027/)
  assert.match(svg, />Новогодний дастархан</)
  assert.match(svg, />С мангала</)
  // The guest count is the largest thing on the card.
  assert.match(svg, /font-size="92" font-weight="800" fill="#D9A866">21</)
  assert.match(svg, />гость</)
  assert.match(svg, />Заркебаб ассорти</)
  // Digits are grouped with non-breaking spaces, as everywhere in the app.
  assert.match(svg, />6 × 350\u00a0000 сум</)
  assert.match(svg, />2\u00a0100\u00a0000 сум</)
  assert.match(svg, /<image href="data:image\/jpeg;base64,AAAA"/)
  // A dish without a photo keeps a plain tile.
  assert.match(svg, /<rect x="64" y="\d+" width="92" height="92" rx="20" fill="#2E241A"\/>/)
  assert.match(svg, /обслуживание 15%/)
  assert.doesNotMatch(svg, /99999|cost/)
  const english = buildNewYearTableImageSvg(built, { tableId: 'grill', lang: 'en' })
  assert.match(english, />New Year dastarkhan</)
  assert.match(english, />guests</)
  assert.match(english, />Zarkebab assorti</)
  // Markup in a dish name cannot break the picture.
  const odd = buildNewYearTable(grill, 4, [{ ...menu[0], name_ru: 'Ассорти <b>&"x"</b> ' + 'очень длинное название блюда '.repeat(4) }])
  const oddSvg = buildNewYearTableImageSvg(odd, { tableId: 'grill', lang: 'ru' })
  assert.match(oddSvg, /Ассорти &lt;b&gt;&amp;&quot;x&quot;&lt;\/b&gt;/)
  assert.match(oddSvg, /…</)

  const png = await renderNewYearTableImage(built, { tableId: 'grill', lang: 'ru' })
  assert.deepEqual([...png.subarray(1, 4)], [0x50, 0x4e, 0x47])
})

test('the Team request names the table, guests, totals and the guest, in Russian', () => {
  const built = buildNewYearTable(grill, 8, menu)
  const caption = buildNewYearTeamCaption(built, { tableId: 'grill', lang: 'uz', user: { id: 42, first_name: 'Ali <b>', username: 'ali' } })
  assert.equal(caption, [
    '🎄 <b>Заявка на новогодний дастархан</b>',
    'Дастархан: С мангала · 8 гостей',
    'Итого по меню: 884\u00a0000 UZS (на гостя 110\u00a0500 UZS)',
    'Гость: <a href="tg://user?id=42">Ali &lt;b&gt;</a> (@ali)',
    'Язык гостя: UZ',
    'Свяжитесь с гостем, чтобы уточнить дату и время.',
  ].join('\n'))
  assert.match(buildNewYearTeamCaption(built, { tableId: 'grill', lang: 'ru', user: { id: 7 } }), /Гость: <a href="tg:\/\/user\?id=7">Telegram 7<\/a>\n/)
  assert.equal(buildNewYearContactMessage({ from: { id: 42, first_name: 'Ali' }, contact: { phone_number: '+998901234567' } }), [
    '📞 <b>Гость оставил номер для заявки с сайта</b>',
    'Гость: <a href="tg://user?id=42">Ali</a>',
    'Телефон: +998901234567',
  ].join('\n'))

  const seen = new Map()
  const command = { tableId: 'grill', guests: 8 }
  assert.equal(claimTeamRequest(42, command, 1_000, seen), true)
  assert.equal(claimTeamRequest(42, command, 60_000, seen), false)
  assert.equal(claimTeamRequest(42, { tableId: 'grill', guests: 9 }, 60_000, seen), true)
  assert.equal(claimTeamRequest(43, command, 60_000, seen), true)
  // Ten minutes later the same guest can ask again.
  assert.equal(claimTeamRequest(42, command, 1_000 + 10 * 60_000 + 1, seen), true)
})

function fakeSupabase({ items = menu, menuError = null, prices = { tourist_menu_enabled: true, public_tourist_prices: false }, target = { chat_id: '-100200', is_enabled: true } } = {}) {
  return {
    rpc: async name => {
      // The bot reads the menu and the price mode the public menu shows, nothing else.
      if (name === 'public_menu_price_settings') return prices ? { data: prices, error: null } : { data: null, error: { message: 'down' } }
      assert.equal(name, 'get_public_menu_data')
      return menuError ? { data: null, error: menuError } : { data: { items }, error: null }
    },
    from: table => {
      assert.equal(table, 'telegram_notification_targets')
      return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: target, error: null }) }) }) }
    },
  }
}

async function withTelegram(run) {
  const calls = []
  const realFetch = globalThis.fetch
  const realToken = process.env.TELEGRAM_BOT_TOKEN
  process.env.TELEGRAM_BOT_TOKEN = 'test-token'
  globalThis.fetch = async (url, init) => {
    const method = String(url).split('/').pop()
    const body = init.body instanceof FormData ? Object.fromEntries([...init.body.entries()].map(([key, value]) => [key, typeof value === 'string' ? value : 'file'])) : JSON.parse(init.body)
    calls.push({ method, ...body })
    return new Response(JSON.stringify({ ok: true, result: { message_id: calls.length } }), { status: 200 })
  }
  try {
    await run(calls)
  } finally {
    globalThis.fetch = realFetch
    if (realToken === undefined) delete process.env.TELEGRAM_BOT_TOKEN
    else process.env.TELEGRAM_BOT_TOKEN = realToken
  }
}

const noPhotos = async () => new Response('', { status: 404 })

test('the bot sends the guest their table picture and the request to the Team group once', async () => {
  await withTelegram(async calls => {
    const message = { chat: { id: 501, type: 'private' }, from: { id: 501, first_name: 'Guest' } }
    const command = { tableId: 'grill', guests: 8, lang: 'en' }
    const first = await handleNewYearStart(fakeSupabase(), message, command, { fetchImpl: noPhotos })
    assert.deepEqual(first, { sent: true, team: 'sent' })
    assert.equal(calls.length, 2)
    assert.equal(calls[0].method, 'sendPhoto')
    assert.equal(calls[0].chat_id, '501')
    assert.equal(calls[0].photo, 'file')
    assert.match(calls[0].caption, /^Your New Year table at Zar Kebab\./)
    assert.deepEqual(JSON.parse(calls[0].reply_markup).keyboard, [[{ text: 'Send my phone number', request_contact: true }]])
    assert.equal(calls[1].chat_id, '-100200')
    assert.match(calls[1].caption, /Заявка на новогодний дастархан[\s\S]*8 гостей[\s\S]*Язык гостя: EN/)
    assert.equal(calls[1].reply_markup, undefined)

    // A second tap still answers the guest but does not post to the Team group again.
    const second = await handleNewYearStart(fakeSupabase(), message, command, { fetchImpl: noPhotos })
    assert.deepEqual(second, { sent: true, team: 'repeat' })
    assert.equal(calls.length, 3)
    assert.equal(calls[2].chat_id, '501')
  })
})

test('the bot stays polite when the menu or the Team group is unavailable', async () => {
  await withTelegram(async calls => {
    const message = { chat: { id: 601, type: 'private' }, from: { id: 601, first_name: 'Guest' } }
    const failed = await handleNewYearStart(fakeSupabase({ menuError: { message: 'down' } }), message, { tableId: 'east', guests: 4, lang: 'ru' }, { fetchImpl: noPhotos })
    assert.deepEqual(failed, { sent: false })
    assert.equal(calls[0].method, 'sendMessage')
    assert.match(calls[0].text, /Позвоните нам: \+998 91-509-55-45/)

    // The Team target is switched off: the guest still gets the picture, nothing is posted.
    const quiet = await handleNewYearStart(fakeSupabase({ target: { chat_id: '-1', is_enabled: false } }), message, { tableId: 'grill', guests: 4, lang: 'ru' }, { fetchImpl: noPhotos })
    assert.deepEqual(quiet, { sent: true, team: 'no_target' })
    assert.equal(calls.length, 2)
    assert.equal(calls[1].chat_id, '601')
  })
})

test('a shared phone number reaches the Team group and the guest is thanked', async () => {
  await withTelegram(async calls => {
    await handleNewYearContact(fakeSupabase(), {
      chat: { id: 701, type: 'private' },
      from: { id: 701, first_name: 'Guest', language_code: 'uz' },
      contact: { phone_number: '+998901234567', user_id: 701 },
    })
    assert.equal(calls.length, 2)
    assert.equal(calls[0].chat_id, '-100200')
    assert.match(calls[0].text, /Телефон: \+998901234567/)
    assert.equal(calls[1].chat_id, 701)
    assert.equal(calls[1].text, 'Rahmat! Raqamingizni oldik, tez orada bog‘lanamiz.')
    assert.deepEqual(calls[1].reply_markup, { remove_keyboard: true })
  })
})

test('the webhook routes a guest table before staff commands and ships the image runtime', () => {
  const webhook = read('api/telegram/webhook.js')
  assert.match(webhook, /const festiveCommand = parseFestiveStartCommand\(message\?\.text\)/)
  const guest = webhook.indexOf('isPrivateChat && festiveCommand')
  assert.ok(guest > 0 && guest < webhook.indexOf('isPrivateChat && attendanceCommand'))
  // Only a guest's own number, in a private chat, is passed on.
  assert.match(webhook, /isPrivateChat && message\.contact\?\.user_id === message\.from\.id\) \{\n\s+await handleFestiveContact/)
  const vercel = JSON.parse(read('vercel.json'))
  const config = vercel.functions['api/telegram/webhook.js']
  assert.match(config.includeFiles, /sharp-libvips-linux-x64/)
  assert.match(config.includeFiles, /NotoSans-\{Regular,Italic,SemiBold,Bold,ExtraBold\}\.ttf/)
})

test('every holiday is one event of the shared festive engine', () => {
  const codes = new Set()
  for (const event of FESTIVE_EVENTS) {
    assert.match(event.id, /^[a-z]+(-[a-z]+)*$/)
    // The bot payload prefix: letters only, unique, and never the staff check-in word.
    assert.match(event.code, /^[a-z]{2,8}$/)
    assert.notEqual(event.code, 'checkin')
    assert.ok(!codes.has(event.code), event.code)
    codes.add(event.code)
    assert.equal(event.url, `https://www.zarkebab.uz${event.route}`)
    assert.equal(findFestiveEvent(event.id), event)
    assert.ok(event.guests.min < event.guests.default && event.guests.default < event.guests.max)
    assert.ok(event.team.emoji && event.team.title)
    for (const lang of ['ru', 'uz', 'en']) {
      for (const table of event.tables) assert.equal(event.copy[lang].tables[table.id].length, 2, `${event.id} ${lang} ${table.id}`)
      for (const key of ['imageTitle', 'imageFooter', 'caption', 'sharePhone', 'thanks', 'unavailable']) assert.ok(event.copy[lang].bot[key], `${event.id} ${lang} ${key}`)
    }
    const table = event.tables[0]
    assert.deepEqual(parseFestiveStartCommand(`/start ${event.code}_${table.id}_${event.guests.default}_uz`), {
      eventId: event.id, tableId: table.id, guests: event.guests.default, lang: 'uz',
    })
  }
  assert.equal(findFestiveEvent('nope'), null)
  assert.equal(parseFestiveStartCommand('/start xx_grill_8_ru'), null)
  // The page, the bot and the webhook are written once for all holidays.
  assert.doesNotMatch(read('src/pages/FestivePage.jsx'), /newYear|NEW_YEAR/)
  assert.doesNotMatch(read('api/telegram/_lib/festiveRequest.js'), /newYear|NEW_YEAR/)
  assert.doesNotMatch(read('api/telegram/webhook.js'), /newYear|NEW_YEAR/)
})

test('the home page invites guests to the holiday in season and to nothing outside it', () => {
  const at = iso => Date.parse(iso)
  // Tashkent is UTC+5: the season opens on 15 November and closes after 10 January, local time.
  assert.equal(activeFestiveEvent(at('2026-11-14T18:59:00Z')), null)
  assert.equal(activeFestiveEvent(at('2026-11-14T19:00:00Z'))?.id, 'new-year')
  assert.equal(activeFestiveEvent(at('2026-12-08T08:00:00Z'))?.id, 'new-year')
  assert.equal(activeFestiveEvent(at('2027-01-10T18:59:00Z'))?.id, 'new-year')
  assert.equal(activeFestiveEvent(at('2027-01-10T19:00:00Z')), null)
  assert.equal(activeFestiveEvent(at('2027-03-21T08:00:00Z')), null)
  for (const event of FESTIVE_EVENTS) {
    for (const lang of ['ru', 'uz', 'en']) {
      assert.ok(event.copy[lang].promoTitle.length <= 24, `${event.id} ${lang} promo title`)
      assert.ok(event.copy[lang].promoText.length <= 110, `${event.id} ${lang} promo text`)
    }
  }

  const menu = read('src/pages/PublicMenu.jsx')
  assert.match(menu, /const festive = activeFestiveEvent\(\)/)
  assert.match(menu, /\{festive && <FestivePromo event=\{festive\} lang=\{lang\} onOpen=\{click => onOpenFestive\(click, festive\.route\)\}/)
  const promo = read('src/components/FestivePromo.jsx')
  // One real link to the holiday page, written for any event: no holiday names, prices or animation.
  assert.match(promo, /href=\{event\.route\}/)
  assert.doesNotMatch(promo, /newYear|NEW_YEAR|animate-|\d{2,3}[ \u00a0]?000/)
  assert.match(read('src/pages/FestivePage.jsx'), /FESTIVE_DECOR\[event\.decor\]/)
})
