// Shared engine for festive dasturxon pages (New Year today; Navruz, Eid and other holidays next).
// A holiday is one event object: its route, example tables made of real menu dishes, copy in three
// languages and a short code for the Telegram bot. Everything here works for any event, so a new
// holiday is a content file plus one line in src/lib/festiveEvents.js.
//
// Event shape:
//   id, code            'new-year', 'ny' (code is the /start payload prefix: letters only, unique)
//   route, url          public path and absolute URL
//   guests              { min, max, default, presets }
//   tables              [{ id, dishes: [{ key, per }] }]  key = dish link key, one unit per `per` guests
//   copy                { ru, uz, en } with the same shape in every language
//   decor               name of the page ornament ('garland')
//   team                { emoji, title } heading of the request posted to the Team group (Russian)
//   serviceTypes        schema.org serviceType list
//   yearFor(now), daysUntil(now), inSeason(now)   inSeason: the home page shows the big invitation
import { isPublicMenuItem } from './menuItems.js'
import { getMenuItemLinkKey, getMenuItemPublicPath } from './menuLinks.js'
import { getMenuPricing } from './menuPricing.js'
import { PUBLIC_SITE_ORIGIN, localizedItemText } from './publicSeo.js'

export const FESTIVE_LANGS = ['ru', 'uz', 'en']

export function festiveCopy(event, lang) {
  return event.copy[lang] || event.copy.ru
}

export function festiveTable(event, tableId) {
  return event.tables.find(entry => entry.id === tableId) || null
}

export function clampFestiveGuests(event, value) {
  const guests = Math.round(Number(value))
  if (!Number.isFinite(guests)) return event.guests.default
  return Math.min(event.guests.max, Math.max(event.guests.min, guests))
}

// Rows and totals of one example table for a party size, at the menu's current prices.
// A dish that left the public menu, is switched off or has no price simply drops out.
export function buildFestiveTable(event, table, guests, items) {
  const count = clampFestiveGuests(event, guests)
  const byKey = new Map((items || []).filter(isPublicMenuItem).map(item => [getMenuItemLinkKey(item), item]))
  const rows = []
  for (const dish of table?.dishes || []) {
    const item = byKey.get(dish.key)
    if (!item || item.available === false) continue
    const { price } = getMenuPricing(item)
    if (!(price > 0)) continue
    const quantity = Math.ceil(count / dish.per)
    rows.push({ key: dish.key, item, quantity, price, total: price * quantity, path: getMenuItemPublicPath(item, '/menu') })
  }
  const total = rows.reduce((sum, row) => sum + row.total, 0)
  return { guests: count, rows, total, perGuest: rows.length ? Math.round(total / count) : 0 }
}

// The page hands the chosen table to the restaurant's Telegram bot as a /start payload
// (letters, digits and "_" only, as Telegram requires): <code>_<table>_<guests>_<lang>.
export function festiveStartPayload(event, { tableId, guests, lang }) {
  const table = festiveTable(event, tableId) || event.tables[0]
  return `${event.code}_${table.id}_${clampFestiveGuests(event, guests)}_${event.copy[lang] ? lang : 'ru'}`
}

// Reads a /start payload against a list of events; null when no event claims it.
export function parseFestiveStart(events, text) {
  const match = String(text || '').trim().match(/^\/start(?:@\w+)?\s+([a-z]+)_([a-z]+)_(\d{1,3})_(ru|uz|en)$/)
  const event = match && events.find(entry => entry.code === match[1])
  const table = event && festiveTable(event, match[2])
  if (!table) return null
  return { eventId: event.id, tableId: table.id, guests: clampFestiveGuests(event, match[3]), lang: match[4] }
}

// Opens the bot with the table attached; '' when the bot's username is not configured.
export function festiveBotUrl(event, botUsername, selection) {
  const name = String(botUsername || '').trim().replace(/^@/, '')
  return /^\w{5,32}$/.test(name) ? `https://t.me/${name}?start=${festiveStartPayload(event, selection)}` : ''
}

// The ready-made message a guest sends when the bot is not configured: only what they chose.
export function festiveRequestText(event, lang, { guests, tableTitle, rows = [] }) {
  const copy = festiveCopy(event, lang)
  const lines = rows.map(row => `• ${localizedItemText(row.item, 'name', lang)} × ${row.quantity}`)
  return [copy.request.greeting, `${copy.request.guests}: ${guests}`, `${copy.request.table}: ${tableTitle}`, ...lines, copy.request.date]
    .filter(Boolean).join('\n')
}

export function festiveSeo(event, lang = 'ru', now = Date.now()) {
  const copy = festiveCopy(event, lang)
  return {
    title: copy.seoTitle(event.yearFor(now)),
    description: copy.seoDescription,
    keywords: copy.seoKeywords,
    url: event.url,
  }
}

// Structured data for the static page: the page itself, its breadcrumb, the booking service with the
// example dishes (names and links only, never prices) and the FAQ in all three languages.
export function festiveJsonLd(event, { items = [], image = '', now = Date.now() } = {}) {
  const seo = festiveSeo(event, 'ru', now)
  const byKey = new Map(items.filter(isPublicMenuItem).map(item => [getMenuItemLinkKey(item), item]))
  const dishKeys = [...new Set(event.tables.flatMap(table => table.dishes.map(dish => dish.key)))]
  const dishes = dishKeys.map(key => byKey.get(key)).filter(Boolean)
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': `${event.url}#webpage`,
        url: event.url,
        name: seo.title,
        description: seo.description,
        inLanguage: FESTIVE_LANGS,
        isPartOf: { '@id': `${PUBLIC_SITE_ORIGIN}/#website` },
        about: { '@id': `${PUBLIC_SITE_ORIGIN}/#restaurant` },
        ...(image ? { primaryImageOfPage: image } : {}),
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Zar Kebab', item: `${PUBLIC_SITE_ORIGIN}/` },
          { '@type': 'ListItem', position: 2, name: event.copy.ru.title, item: event.url },
        ],
      },
      {
        '@type': 'Service',
        '@id': `${event.url}#service`,
        name: event.copy.ru.title,
        alternateName: [event.copy.uz.title, event.copy.en.title],
        serviceType: event.serviceTypes,
        description: seo.description,
        url: event.url,
        provider: { '@id': `${PUBLIC_SITE_ORIGIN}/#restaurant` },
        areaServed: { '@type': 'City', name: 'Tashkent' },
        availableChannel: {
          '@type': 'ServiceChannel',
          serviceUrl: 'https://t.me/zarkebab',
          servicePhone: { '@type': 'ContactPoint', telephone: '+998915095545', contactType: 'reservations', availableLanguage: FESTIVE_LANGS },
        },
        ...(dishes.length ? {
          hasOfferCatalog: {
            '@type': 'OfferCatalog',
            name: event.copy.ru.builderTitle,
            itemListElement: dishes.map(item => ({
              '@type': 'Offer',
              itemOffered: {
                '@type': 'MenuItem',
                name: localizedItemText(item, 'name', 'ru'),
                url: `${PUBLIC_SITE_ORIGIN}${getMenuItemPublicPath(item, '/menu')}`,
              },
            })),
          },
        } : {}),
      },
      {
        '@type': 'FAQPage',
        '@id': `${event.url}#faq`,
        inLanguage: FESTIVE_LANGS,
        mainEntity: FESTIVE_LANGS.flatMap(lang => event.copy[lang].faq.map(([question, answer]) => ({
          '@type': 'Question',
          name: question,
          inLanguage: lang,
          acceptedAnswer: { '@type': 'Answer', text: answer, inLanguage: lang },
        }))),
      },
    ],
  }
}
