import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
  CATERING_COPY, CATERING_EVENT, CATERING_MAX_GUESTS, CATERING_MIN_GUESTS, CATERING_TABLES, CATERING_URL,
} from '../src/lib/cateringContent.js'
import {
  buildFestiveTable, clampFestiveGuests, festiveBotUrl, festiveDishQuantity, festiveJsonLd, festivePublicItems, festiveSeo, festiveStartPayload,
} from '../src/lib/festiveTables.js'
import { FESTIVE_EVENTS, TABLE_REQUEST_EVENTS, activeFestiveEvent, findFestiveEvent, parseFestiveStartCommand } from '../src/lib/festiveEvents.js'
import { NEW_YEAR_EVENT } from '../src/lib/newYearContent.js'
import { CORPORATE_SETS_COPY, CORPORATE_SETS_EVENT, CORPORATE_SETS_TABLES } from '../src/lib/corporateSetsContent.js'
import { buildFestiveTeamCaption as teamCaption, handleFestiveStart } from '../api/telegram/_lib/festiveRequest.js'
import { PUBLIC_LANGS, localizedPublicUrl, publicAlternates, publicLangFromSearch } from '../src/lib/publicSeo.js'
import { loadInitialLang, syncLangAddress } from '../src/store/reducerHelpers.js'
import { SECTION_PAGES, cateringBody, cateringDishes, renderPage, sectionSitemapUrls, sitemapXml } from '../scripts/prerender-public-seo.mjs'
import { parseAttendanceCheckinCommand } from '../src/lib/attendance.js'
import { parseEmployeeStartToken } from '../api/telegram/_lib/salaryMessages.js'
import { buildFestiveTeamCaption } from '../api/telegram/_lib/festiveRequest.js'

const root = path.resolve(import.meta.dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const template = read('index.html')

const SETS = ['MI-4NWCJP3CFX', 'MI-X4MW4ST7TX', 'MI-DNG3GWV64D']
const menu = [
  ...SETS.map((key, index) => ({ id: `s${index}`, external_id: key, name_ru: `Сет ${index + 1}`, name_uz: `Set ${index + 1}`, name_en: `Set ${index + 1}`, price: 45000, cost_price: 99999, image_url: `https://cdn.example/set${index}.webp` })),
]
const lunch = CATERING_TABLES.find(table => table.id === 'lunch')

test('catering copy is complete in three languages and fits search results', () => {
  // GIVEN the Russian copy as the reference shape
  const keys = Object.keys(CATERING_COPY.ru).sort()
  for (const lang of PUBLIC_LANGS) {
    const copy = CATERING_COPY[lang]
    // THEN every language has the same keys and list lengths
    assert.deepEqual(Object.keys(copy).sort(), keys, lang)
    for (const key of ['faq', 'steps', 'benefits', 'services']) assert.equal(copy[key].length, CATERING_COPY.ru[key].length, `${lang} ${key}`)
    for (const table of CATERING_TABLES) assert.equal(copy.tables[table.id]?.length, 2, `${lang} ${table.id}`)
    const seo = festiveSeo(CATERING_EVENT, lang)
    assert.ok(seo.title.length <= 60, `${lang} title is ${seo.title.length}`)
    assert.ok(seo.description.length <= 160, `${lang} description is ${seo.description.length}`)
    assert.match(seo.description, /\+998 91-509-55-45/)
    assert.match(seo.title, /Zar Kebab/)
  }
  // No price is written into the copy: every sum on the page comes from the live menu.
  assert.doesNotMatch(JSON.stringify(CATERING_COPY), /\d{2,3}[  ]?000/)
})

test('office lunches give every person exactly one set at menu prices', () => {
  // GIVEN the three corporate sets shared round-robin
  for (const guests of [10, 11, 20, 31, 300]) {
    // WHEN the table is built
    const built = buildFestiveTable(CATERING_EVENT, lunch, guests, menu)
    // THEN the sets add up to the headcount and the total is their menu price
    assert.equal(built.rows.reduce((sum, row) => sum + row.quantity, 0), guests, String(guests))
    assert.equal(built.total, guests * 45000)
    assert.equal(built.perGuest, 45000)
    for (const row of built.rows) assert.equal(row.path.startsWith('/corporate-sets'), true)
  }
  assert.equal(festiveDishQuantity({ share: [2, 3] }, 1), 0)
  assert.equal(festiveDishQuantity({ per: 4 }, 10), 3)
  assert.equal(clampFestiveGuests(CATERING_EVENT, 1), CATERING_MIN_GUESTS)
  assert.equal(clampFestiveGuests(CATERING_EVENT, 9999), CATERING_MAX_GUESTS)
})

test('a catering request reaches the bot with its own code and Team wording', () => {
  // GIVEN a chosen format
  assert.equal(festiveStartPayload(CATERING_EVENT, { tableId: 'lunch', guests: 20, lang: 'ru' }), 'ct_lunch_20_ru')
  assert.equal(festiveBotUrl(CATERING_EVENT, 'zarkebab_bot', { tableId: 'event', guests: 300, lang: 'en' }), 'https://t.me/zarkebab_bot?start=ct_event_300_en')
  // WHEN the bot reads it
  const parsed = parseFestiveStartCommand('/start ct_grill_50_uz')
  // THEN it is a catering request, not a holiday table or a staff command
  assert.equal(parsed.event?.id || parsed.eventId, 'catering')
  assert.equal(parsed.tableId, 'grill')
  assert.equal(parsed.guests, 50)
  assert.equal(parseAttendanceCheckinCommand('/start ct_lunch_20_ru'), null)
  assert.equal(parseEmployeeStartToken('/start ct_lunch_20_ru'), '')
  for (const table of CATERING_TABLES) assert.match(festiveStartPayload(CATERING_EVENT, { tableId: table.id, guests: 300, lang: 'en' }), /^[A-Za-z0-9_-]{1,64}$/)
  // Catering takes requests through the same bot but is never a holiday.
  assert.equal(new Set(TABLE_REQUEST_EVENTS.map(event => event.code)).size, TABLE_REQUEST_EVENTS.length)
  assert.equal(FESTIVE_EVENTS.includes(CATERING_EVENT), false)
  assert.equal(findFestiveEvent('catering'), CATERING_EVENT)
  assert.notEqual(activeFestiveEvent(Date.parse('2026-12-20T10:00:00Z')), CATERING_EVENT)
  assert.equal(CATERING_EVENT.inSeason(Date.parse('2026-12-20T10:00:00Z')), false)

  const caption = buildFestiveTeamCaption(buildFestiveTable(CATERING_EVENT, lunch, 20, menu), { eventId: 'catering', tableId: 'lunch', lang: 'uz', user: { id: 42, first_name: 'Ali' } })
  assert.match(caption, /^🍱 <b>Заявка на кейтеринг<\/b>\nФормат: /)
  assert.match(caption, /Итого по меню: 900\s000 UZS \(на гостя 45\s000 UZS\)/)
  assert.match(caption, /уточнить дату, время и адрес\.$/)
  assert.doesNotMatch(caption, /Дастархан|99999/)
})

test('addresses name their language and the app follows them without saving', () => {
  assert.equal(publicLangFromSearch('?lang=uz'), 'uz')
  assert.equal(publicLangFromSearch('?utm=1&lang=en&x=2'), 'en')
  for (const search of ['', '?lang=fr', '?language=uz', '?lang=uzb', undefined]) assert.equal(publicLangFromSearch(search), '')
  assert.equal(localizedPublicUrl(CATERING_URL, 'uz'), 'https://www.zarkebab.uz/catering?lang=uz')
  assert.equal(localizedPublicUrl(CATERING_URL, 'fr'), CATERING_URL)
  assert.deepEqual(publicAlternates(CATERING_URL).map(alternate => alternate.hreflang), ['ru', 'uz', 'en', 'x-default'])
  assert.equal(publicAlternates(CATERING_URL).at(-1).href, CATERING_URL)

  // GIVEN a visitor arriving from a search result in Uzbek
  const before = { location: globalThis.location, localStorage: globalThis.localStorage }
  const writes = []
  globalThis.location = { search: '?lang=uz', hostname: 'www.zarkebab.uz' }
  globalThis.localStorage = { getItem: () => 'ru', setItem: (...args) => writes.push(args) }
  try {
    // THEN the page opens in Uzbek and nothing is stored as their choice
    assert.equal(loadInitialLang(), 'uz')
    assert.deepEqual(writes, [])
  } finally {
    globalThis.location = before.location
    globalThis.localStorage = before.localStorage
  }

  // WHEN they pick another language the address follows, without a navigation
  const calls = []
  const history = { state: { key: 1 }, replaceState: (...args) => calls.push(args) }
  syncLangAddress('en', { pathname: '/catering', search: '?lang=uz&utm=1', hash: '#calculator' }, history)
  assert.deepEqual(calls, [[{ key: 1 }, '', '/catering?lang=en&utm=1#calculator']])
  // An address that names no language is left alone.
  syncLangAddress('en', { pathname: '/catering', search: '', hash: '' }, history)
  syncLangAddress('fr', { pathname: '/catering', search: '?lang=uz', hash: '' }, history)
  assert.equal(calls.length, 1)
  assert.match(read('src/store/settingsReducer.js'), /syncLangAddress\(action\.payload\)/)
  // Following the address is not a reload.
  assert.doesNotMatch(read('src/store/reducerHelpers.js'), /location\.(assign|replace|reload)\(|location\.href =/)
})

test('crawlers get one catering page per language with hreflang and structured data', () => {
  const page = SECTION_PAGES.find(section => section.route === '/catering')
  // GIVEN the language-neutral page
  const neutral = page.render(menu)
  const html = renderPage(template, { title: page.title, description: page.description, url: CATERING_URL, ...neutral })
  assert.match(html, /<link rel="canonical" href="https:\/\/www\.zarkebab\.uz\/catering" \/>/)
  for (const lang of PUBLIC_LANGS) assert.match(html, new RegExp(`<link rel="alternate" hreflang="${lang}" href="https://www\\.zarkebab\\.uz/catering\\?lang=${lang}" />`))
  assert.match(html, /hreflang="x-default" href="https:\/\/www\.zarkebab\.uz\/catering"/)
  for (const lang of PUBLIC_LANGS) assert.ok(neutral.body.includes(CATERING_COPY[lang].title), lang)

  for (const lang of PUBLIC_LANGS) {
    // WHEN a language page is rendered
    const localized = page.localized(lang, menu)
    const out = renderPage(template, localized)
    // THEN it is that language only, canonical to itself
    assert.match(out, new RegExp(`<html lang="${lang}"`))
    assert.ok(out.includes(`<link rel="canonical" href="https://www.zarkebab.uz/catering?lang=${lang}" />`), lang)
    assert.equal((out.match(/rel="alternate" hreflang=/g) || []).length, 4)
    assert.ok(out.includes(CATERING_COPY[lang].title))
    for (const other of PUBLIC_LANGS.filter(code => code !== lang)) assert.equal(localized.body.includes(CATERING_COPY[other].title), false, `${lang} page carries ${other}`)
    assert.ok(localized.title.includes('Zar Kebab'))
    // Prices change, so the static page names dishes and never a sum or a cost.
    assert.doesNotMatch(localized.body, /45[  ]?000|99999|cost_price/i)
    const graph = JSON.stringify(localized.jsonLd)
    assert.match(graph, /FoodService/)
    assert.match(graph, /FAQPage/)
    assert.ok(graph.includes(`https://www.zarkebab.uz/catering?lang=${lang}`))
    assert.doesNotMatch(graph, /99999|cost_price/)
  }
  assert.equal(cateringDishes(menu).length, 3)
  assert.equal(cateringBody([], 'ru').includes(CATERING_COPY.ru.title), true)
  assert.match(JSON.stringify(festiveJsonLd(NEW_YEAR_EVENT, { items: [], lang: 'uz' })), /new-year\?lang=uz/)
})

test('the sitemap and the host serve every language address', () => {
  const page = SECTION_PAGES.find(section => section.route === '/catering')
  const urls = sectionSitemapUrls(page)
  assert.deepEqual(urls.map(url => url.loc), [CATERING_URL, ...PUBLIC_LANGS.map(lang => `${CATERING_URL}?lang=${lang}`)])
  const xml = sitemapXml(urls, '2026-12-08')
  assert.match(xml, /xmlns:xhtml="http:\/\/www\.w3\.org\/1999\/xhtml"/)
  assert.equal((xml.match(/<xhtml:link rel="alternate"/g) || []).length, 16)
  assert.deepEqual(sectionSitemapUrls({ route: '/vacancies' }), [{ loc: 'https://www.zarkebab.uz/vacancies', priority: '0.7' }])

  const committed = read('public/sitemap.xml')
  const { rewrites } = JSON.parse(read('vercel.json'))
  for (const route of ['/catering', '/new-year']) {
    const plain = rewrites.findIndex(rewrite => rewrite.source === route && !rewrite.has)
    for (const lang of PUBLIC_LANGS) {
      assert.ok(committed.includes(`<loc>https://www.zarkebab.uz${route}?lang=${lang}</loc>`), `${route} ${lang}`)
      const index = rewrites.findIndex(rewrite => rewrite.source === route && rewrite.has?.[0]?.key === 'lang' && rewrite.has[0].value === lang)
      // The language rewrite must come first, or the plain one would answer for it.
      assert.ok(index >= 0 && index < plain, `${route} ${lang}`)
      assert.deepEqual(rewrites[index].has, [{ type: 'query', key: 'lang', value: lang }])
      assert.equal(rewrites[index].destination, `${route}.${lang}.html`)
    }
  }
  const llms = read('public/llms.txt')
  assert.match(llms, /## Catering at Zar Kebab/)
  assert.match(llms, /https:\/\/www\.zarkebab\.uz\/catering/)
})

test('the catering page and the site menu follow the public design rules', () => {
  const page = read('src/pages/CateringPage.jsx')
  const builder = read('src/components/FestiveTableBuilder.jsx')
  const siteMenu = read('src/components/PublicSiteMenu.jsx')
  const home = read('src/pages/PublicMenu.jsx')
  const seo = read('src/lib/usePublicPageSeo.js')

  assert.match(page, /<FestiveTableBuilder event=\{CATERING_EVENT\}/)
  assert.match(page, /id="calculator"/)
  assert.match(page, /<Link to="\/corporate-sets"/)
  // The calculator loads the public menu once; a language change never refetches it.
  assert.doesNotMatch(page, /supabase|get_public_menu_data/)
  assert.match(builder, /const loadMenu = useCallback\(async \(\) => \{[\s\S]*?\}, \[\]\)/)
  for (const source of [page, builder, siteMenu, seo]) {
    assert.doesNotMatch(source, /Loader2|animate-spin|alert\(|window\.confirm|console\.log/)
    assert.doesNotMatch(source, /toLocaleString|toFixed|Intl\.NumberFormat/)
    assert.doesNotMatch(source, /text-\[(7|8|9|10|11)px\]/)
    assert.doesNotMatch(source, /cost_price|recipe|salary/i)
  }
  // Colours come from the lux tokens; the one literal is the shared open-now green.
  assert.doesNotMatch(page + siteMenu.replace(/bg-\[#1d7a52\]/g, ''), /#[0-9A-Fa-f]{6}\b/)
  // The page head follows the language on screen, hreflang included.
  assert.match(seo, /rel', 'alternate'|rel="alternate"|hreflang/)
  assert.match(seo, /document\.documentElement\.lang/)

  // Phones and tablets open the sections, hours and contacts from one button.
  assert.match(home, /onClick=\{\(\) => setSiteMenuOpen\(true\)\}/)
  assert.match(home, /aria-haspopup="dialog"/)
  assert.match(home, /<PublicSiteMenuSheet\s+open=\{siteMenuOpen\}/)
  assert.match(home, /\{!premium && <PublicUtilityBar /)
  assert.match(siteMenu, /role="dialog"/)
  assert.match(siteMenu, /aria-modal="true"/)
  assert.match(siteMenu, /z-dialog/)
  // The panel opens under the button that opened it (top-left), solid over dish photos, never at the far end of the screen.
  assert.match(siteMenu, /fixed inset-0 z-dialog flex items-start justify-start/)
  assert.match(read('src/index.css'), /\.zk-lux \.lux-menu-panel \{ background: var\(--lux-page\);/)
  assert.match(siteMenu, /Escape/)
  assert.match(siteMenu, /useRestaurantOpen/)
  assert.match(siteMenu, /tel:|contacts\.phone/)
  assert.doesNotMatch(siteMenu, /\bh-(8|9|10) w-(8|9|10)\b/)
  // The holiday link shows only in season and comes from the event, not from a hard-coded route.
  assert.match(home, /\{festive && <a href=\{festive\.route\}[^\n]*lux-nav-link-accent/)
  assert.match(read('src/index.css'), /\.lux-nav-link-accent \{ color: var\(--lux-gold\); \}/)
})

test('calculators quote the prices the public menu shows, tourist prices included', async () => {
  // GIVEN the owner turned tourist prices on for the public site
  const on = { tourist_menu_enabled: true, public_tourist_prices: true }
  // WHEN the calculator prices the lunch sets
  const built = buildFestiveTable(CATERING_EVENT, lunch, 20, festivePublicItems(menu, on))
  // THEN every set costs what the menu card shows (45 000 becomes 54 000)
  assert.equal(built.perGuest, 54000)
  assert.equal(built.total, 20 * 54000)
  // Off, switched off as a whole, or unknown (the settings read failed): regular prices.
  for (const settings of [{ tourist_menu_enabled: true, public_tourist_prices: false }, { tourist_menu_enabled: false, public_tourist_prices: true }, null, undefined]) {
    assert.equal(buildFestiveTable(CATERING_EVENT, lunch, 20, festivePublicItems(menu, settings)).perGuest, 45000)
  }
  assert.deepEqual(festivePublicItems(null, on), [])
  // The stored menu rows are not changed.
  assert.equal(menu[0].price, 45000)

  // The page and the bot both read the setting next to the menu.
  const builder = read('src/components/FestiveTableBuilder.jsx')
  assert.match(builder, /supabase\.rpc\('public_menu_price_settings'\)/)
  assert.match(builder, /festivePublicItems\(\(data\?\.items \|\| \[\]\)\.filter\(isPublicMenuItem\), prices\.error \? null : prices\.data\)/)

  const calls = []
  const realFetch = globalThis.fetch
  const realToken = process.env.TELEGRAM_BOT_TOKEN
  process.env.TELEGRAM_BOT_TOKEN = 'test-token'
  globalThis.fetch = async (url, init) => {
    const body = init.body instanceof FormData ? Object.fromEntries([...init.body.entries()].map(([key, value]) => [key, typeof value === 'string' ? value : 'file'])) : JSON.parse(init.body)
    calls.push({ method: String(url).split('/').pop(), ...body })
    return new Response(JSON.stringify({ ok: true, result: { message_id: calls.length } }), { status: 200 })
  }
  const supabase = {
    rpc: async name => name === 'public_menu_price_settings' ? { data: on, error: null } : { data: { items: menu }, error: null },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { chat_id: '-100200', is_enabled: true }, error: null }) }) }) }),
  }
  try {
    const message = { chat: { id: 9001, type: 'private' }, from: { id: 9001, first_name: 'Office' } }
    const result = await handleFestiveStart(supabase, message, { eventId: 'catering', tableId: 'lunch', guests: 20, lang: 'ru' }, { fetchImpl: async () => new Response('', { status: 404 }) })
    assert.deepEqual(result, { sent: true, team: 'sent' })
    assert.match(calls[1].caption, /Итого по меню: 1\s080\s000 UZS \(на гостя 54\s000 UZS\)/)
  } finally {
    globalThis.fetch = realFetch
    if (realToken === undefined) delete process.env.TELEGRAM_BOT_TOKEN
    else process.env.TELEGRAM_BOT_TOKEN = realToken
  }
})

test('corporate sets have a team calculator that deals one set a person', () => {
  const sets = ['MI-4NWCJP3CFX', 'MI-UV92AKM7R7', 'MI-DNG3GWV64D', 'MI-WE28LPJ6LQ', 'MI-X4MW4ST7TX', 'MI-YR7DLX9ART', 'MI-9XFBLXN6KK', 'MI-TWBM5RUFCM', 'MI-84ZKRK4ZKL']
  const all = sets.map((key, index) => ({ id: `c${index}`, external_id: key, name_ru: `Сет ${index}`, name_uz: `Set ${index}`, name_en: `Set ${index}`, price: 45000 }))
  // GIVEN every selection and several team sizes
  for (const table of CORPORATE_SETS_TABLES) {
    assert.equal(new Set(table.dishes.map(dish => dish.key)).size, table.dishes.length)
    for (const dish of table.dishes) assert.ok(sets.includes(dish.key), dish.key)
    for (const guests of [1, 5, 10, 23, 300]) {
      // WHEN the order is built
      const built = buildFestiveTable(CORPORATE_SETS_EVENT, table, guests, all)
      // THEN the sets add up to the headcount, at menu prices, linking to the sets page
      assert.equal(built.rows.reduce((sum, row) => sum + row.quantity, 0), guests, `${table.id} ${guests}`)
      assert.equal(built.total, guests * 45000)
      for (const row of built.rows) assert.ok(row.path.startsWith('/corporate-sets/item/'))
    }
  }
  // Same copy shape in three languages; no price, minimum or fee is written.
  const keys = Object.keys(CORPORATE_SETS_COPY.ru).sort()
  for (const lang of PUBLIC_LANGS) {
    assert.deepEqual(Object.keys(CORPORATE_SETS_COPY[lang]).sort(), keys, lang)
    for (const table of CORPORATE_SETS_TABLES) assert.equal(CORPORATE_SETS_COPY[lang].tables[table.id]?.length, 2)
    assert.ok(CORPORATE_SETS_COPY[lang].seoDescription.length <= 160, lang)
  }
  assert.doesNotMatch(JSON.stringify(CORPORATE_SETS_COPY), /\d{2,3}[  ]?000|минимальн|minimum|minimal/i)

  // The bot knows the page by its own code and words the Team request for it.
  assert.equal(festiveStartPayload(CORPORATE_SETS_EVENT, { tableId: 'chicken', guests: 12, lang: 'uz' }), 'cs_chicken_12_uz')
  const parsed = parseFestiveStartCommand('/start cs_meat_30_ru')
  assert.equal(parsed.tableId, 'meat')
  assert.equal(parsed.guests, 30)
  assert.equal(parseAttendanceCheckinCommand('/start cs_mix_10_ru'), null)
  assert.equal(parseEmployeeStartToken('/start cs_mix_10_ru'), '')
  assert.equal(TABLE_REQUEST_EVENTS.includes(CORPORATE_SETS_EVENT), true)
  assert.equal(FESTIVE_EVENTS.includes(CORPORATE_SETS_EVENT), false)
  const caption = teamCaption(buildFestiveTable(CORPORATE_SETS_EVENT, CORPORATE_SETS_TABLES[0], 10, all), { eventId: 'corporate-sets', tableId: 'mix', lang: 'ru', user: { id: 7, first_name: 'Ali' } })
  assert.match(caption, /^🍱 <b>Заявка на корпоративные сеты<\/b>\nНабор: Ассорти сетов · 10 человек/)

  // The page keeps its menu cards and gains the hero and the calculator above them.
  const home = read('src/pages/PublicMenu.jsx')
  const intro = read('src/components/CorporateSetsIntro.jsx')
  assert.match(home, /\{corporateSets && \(\s*<CorporateSetsIntro/)
  assert.match(intro, /<FestiveTableBuilder event=\{CORPORATE_SETS_EVENT\}/)
  assert.match(intro, /<h1 /)
  assert.doesNotMatch(intro, /supabase|Loader2|animate-spin|alert\(|console\.log|toLocaleString|#[0-9A-Fa-f]{6}\b|text-\[(7|8|9|10|11)px\]/)
})
