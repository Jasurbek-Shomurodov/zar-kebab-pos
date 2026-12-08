// Shared engine for festive dasturxon pages (New Year today; Navruz, Eid and other holidays next)
// and for the catering calculator (src/lib/cateringContent.js), which is the same kind of event.
// A holiday is one event object: its route, example tables made of real menu dishes, copy in three
// languages and a short code for the Telegram bot. Everything here works for any event, so a new
// holiday is a content file plus one line in src/lib/festiveEvents.js.
//
// Event shape:
//   id, code            'new-year', 'ny' (code is the /start payload prefix: letters only, unique)
//   route, url          public path and absolute URL
//   guests              { min, max, default, presets }
//   tables              [{ id, dishes: [{ key, per }] }]  key = dish link key, one unit per `per` guests;
//                       { key, share: [index, of] } instead deals one unit to every `of`-th guest, so
//                       dishes that share the same `of` add up to exactly one unit a guest (lunch boxes);
//                       `base` is the dish's public section when it is not the main menu
//   copy                { ru, uz, en } with the same shape in every language
//   decor               name of the page ornament ('garland')
//   team                { emoji, title, tableLabel?, followUp? } the request posted to the Team group (Russian)
//   serviceTypes        schema.org serviceType list; serviceSchemaType overrides the Service @type
//   yearFor(now), daysUntil(now), inSeason(now)   inSeason: the home page shows the big invitation
import { isPublicMenuItem } from './menuItems.js'
import { getMenuItemLinkKey, getMenuItemPublicPath } from './menuLinks.js'
import { getMenuPricing } from './menuPricing.js'
import { PRICE_MODE_TOURIST, getMenuItemForPriceMode } from './priceModes.js'
import { PUBLIC_SITE_ORIGIN, localizedItemText, localizedPublicUrl } from './publicSeo.js'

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

// The public menu can show tourist prices to every visitor (the `public_menu_price_settings` RPC row).
// The calculator and the bot quote what the menu shows, so they price the dishes the same way.
// A missing row (the RPC failed) means regular prices, as on the menu.
export function festivePublicItems(items, priceSettings) {
  const tourist = priceSettings?.tourist_menu_enabled !== false && priceSettings?.public_tourist_prices === true
  return tourist ? (items || []).map(item => getMenuItemForPriceMode(item, PRICE_MODE_TOURIST)) : (items || [])
}

// Units of one dish for a party: one per `per` guests, or this dish's turn among `of` shared dishes.
export function festiveDishQuantity(dish, guests) {
  if (Array.isArray(dish.share)) {
    const [index, of] = dish.share
    return Math.floor((guests + of - 1 - index) / of)
  }
  return Math.ceil(guests / dish.per)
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
    const quantity = festiveDishQuantity(dish, count)
    if (!(quantity > 0)) continue
    rows.push({ key: dish.key, item, quantity, price, total: price * quantity, path: getMenuItemPublicPath(item, dish.base || '/menu') })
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
    title: typeof copy.seoTitle === 'function' ? copy.seoTitle(event.yearFor(now)) : copy.seoTitle,
    description: copy.seoDescription,
    keywords: copy.seoKeywords,
    url: event.url,
  }
}

// Structured data for the static page: the page itself, its breadcrumb, the service with the
// example dishes (names and links only, never prices) and the FAQ. Without `lang` it describes the
// language-neutral URL with the FAQ in all three languages; with `lang`, that language's own page.
export function festiveJsonLd(event, { items = [], image = '', now = Date.now(), lang = '' } = {}) {
  const main = event.copy[lang] ? lang : 'ru'
  const langs = event.copy[lang] ? [lang] : FESTIVE_LANGS
  const seo = festiveSeo(event, main, now)
  const url = localizedPublicUrl(event.url, event.copy[lang] ? lang : '')
  const copy = event.copy[main]
  const byKey = new Map(items.filter(isPublicMenuItem).map(item => [getMenuItemLinkKey(item), item]))
  const baseByKey = new Map(event.tables.flatMap(table => table.dishes.map(dish => [dish.key, dish.base || '/menu'])))
  const dishes = [...baseByKey.keys()].map(key => byKey.get(key)).filter(Boolean)
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': `${url}#webpage`,
        url,
        name: seo.title,
        description: seo.description,
        inLanguage: langs,
        isPartOf: { '@id': `${PUBLIC_SITE_ORIGIN}/#website` },
        about: { '@id': `${PUBLIC_SITE_ORIGIN}/#restaurant` },
        ...(image ? { primaryImageOfPage: image } : {}),
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Zar Kebab', item: `${PUBLIC_SITE_ORIGIN}/` },
          { '@type': 'ListItem', position: 2, name: copy.title, item: url },
        ],
      },
      {
        '@type': event.serviceSchemaType || 'Service',
        '@id': `${event.url}#service`,
        name: copy.title,
        alternateName: FESTIVE_LANGS.filter(code => code !== main).map(code => event.copy[code].title),
        serviceType: event.serviceTypes,
        description: seo.description,
        url,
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
            name: copy.builderTitle,
            itemListElement: dishes.map(item => ({
              '@type': 'Offer',
              itemOffered: {
                '@type': 'MenuItem',
                name: localizedItemText(item, 'name', main),
                url: `${PUBLIC_SITE_ORIGIN}${getMenuItemPublicPath(item, baseByKey.get(getMenuItemLinkKey(item)))}`,
              },
            })),
          },
        } : {}),
      },
      {
        '@type': 'FAQPage',
        '@id': `${url}#faq`,
        inLanguage: langs,
        mainEntity: langs.flatMap(code => event.copy[code].faq.map(([question, answer]) => ({
          '@type': 'Question',
          name: question,
          inLanguage: code,
          acceptedAnswer: { '@type': 'Answer', text: answer, inLanguage: code },
        }))),
      },
    ],
  }
}
