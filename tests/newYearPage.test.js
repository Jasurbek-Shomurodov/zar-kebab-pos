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
  assert.match(html, /<section lang="ru">\s*<h1>Новогодний корпоратив и праздничный стол в Zar Kebab<\/h1>/)
  assert.match(html, /<section lang="uz">\s*<h2>Zar Kebab’da Yangi yil korporativi va bayram dasturxoni<\/h2>/)
  assert.match(html, /<section lang="en">\s*<h2>New Year corporate parties and festive tables at Zar Kebab<\/h2>/)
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
  const page = read('src/pages/NewYearPage.jsx')
  assert.match(page, /className="zk-lux public-page-enter min-h-screen"/)
  assert.match(page, /<LanguageSwitcher variant="lux" \/>/)
  assert.match(page, /from '\.\.\/lib\/newYearContent'/)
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
  assert.match(page, /buildNewYearTable\(table, guests, items\)/)
  // Every tap target is at least 44px.
  assert.doesNotMatch(page, /\bh-(8|9|10) w-(8|9|10)\b/)
})
