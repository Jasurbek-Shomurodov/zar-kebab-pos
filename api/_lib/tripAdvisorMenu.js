import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { calculateUnitPrice, PRICE_MODE_TOURIST } from '../../src/lib/priceModes.js'
import { gramsLabel, kcalLabel, millilitresLabel, servesLabel } from '../../src/lib/nutrition.js'
import { bySortOrder, clean, excludedCategoryNames, localizedText, publicVariants } from './posMenu.js'

// TripAdvisor menu (docs/agent/maps-sync.md): TripAdvisor has no write API, so the owner uploads a PDF on
// https://www.tripadvisor.com/menu?locationId=34843209 → Upload menu, which TripAdvisor's AI turns into a
// draft menu. Tourist-facing like Google Maps and 2GIS: English names and tourist prices (owner rule).
// Alcohol stays (TripAdvisor allows it). Public data only: never costs or recipes.
export const TRIPADVISOR_MENU_NAME = 'Zar Kebab – Main Menu'
export const TRIPADVISOR_LOCATION_ID = '34843209'
export const TRIPADVISOR_MENU_URL = `https://www.tripadvisor.com/menu?locationId=${TRIPADVISOR_LOCATION_ID}`
const MAX_DESCRIPTION = 180

const en = (row, key) => localizedText(row, key, 'en')

function shortText(text, max = MAX_DESCRIPTION) {
  const chars = [...clean(text)]
  if (chars.length <= max) return chars.join('')
  const cut = chars.slice(0, max - 1).join('')
  const space = cut.lastIndexOf(' ')
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,.;:—–-]+$/u, '')}…`
}

// One line per dish, or per variant ("Coca-Cola 1L"; a bare "Kazy" label gets the dish name in front),
// with the same ids as the Yandex offers so a rename or reprice is one change.
function itemRows(item) {
  const variants = publicVariants(item)
  const name = en(item, 'name')
  if (!variants.length) return [{ id: String(item.id), name, price: item.price }]
  return variants.map(variant => {
    const label = en(variant, 'label')
    const sameStart = label.slice(0, 4).toLowerCase() === name.slice(0, 4).toLowerCase()
    return { id: `${item.id}-${variant.id || variant.label_en}`, name: sameStart ? label : `${name} (${label})`, price: variant.price }
  })
}

function itemDescription(item) {
  // Variants are usually bottle sizes: the parent's volume would mislabel the other sizes.
  const volume = publicVariants(item).length ? '' : millilitresLabel(item)
  const facts = [gramsLabel(item, 'en') || volume, kcalLabel(item, 'en'), servesLabel(item, 'en')].filter(Boolean).join(' · ')
  // English only: a Russian description would confuse a tourist menu more than none.
  return shortText([facts, clean(item.description_en)].filter(Boolean).join(' — '))
}

// Pure: POS categories/items -> { name, currency, priceMode, sections: [{ name, items: [{ id, name, description, price }] }] }.
// What stays listed matches the other maps: loadPosMenu (publicMenuOnly) already drops archived,
// hidden and cashier-only dishes and hidden categories (rows that still carry deleted_at are skipped
// too), Frozen-shop never arrives, and the excluded categories (Utensils, Corporate set) are never listed.
export function buildTripAdvisorMenu(categories, items, options = {}) {
  const excluded = options.excludedCategories || excludedCategoryNames()
  const sections = []
  for (const category of [...categories].sort(bySortOrder)) {
    if (category.deleted_at || category.frozen_shop) continue
    if (excluded.has(clean(category.name_en).toLowerCase())) continue
    const rows = []
    for (const item of items.filter(row => row.category_id === category.id && !row.deleted_at).sort(bySortOrder)) {
      if (!en(item, 'name')) continue
      const description = itemDescription(item)
      for (const row of itemRows(item)) {
        const price = calculateUnitPrice(row.price, PRICE_MODE_TOURIST)
        if (!(price > 0)) continue
        rows.push({ id: row.id, name: row.name.slice(0, 120), ...(description ? { description } : {}), price })
      }
    }
    if (rows.length) sections.push({ name: en(category, 'name'), items: rows })
  }
  return { name: TRIPADVISOR_MENU_NAME, currency: 'UZS', priceMode: PRICE_MODE_TOURIST, sections }
}

export function tripAdvisorOfferCount(menu) {
  return (menu?.sections || []).reduce((sum, section) => sum + section.items.length, 0)
}

// The committed JSON baseline the sync diffs against; no build date, so an unchanged menu hashes the same.
export function tripAdvisorMenuJson(menu) {
  return `${JSON.stringify(menu, null, 2)}\n`
}

// {id, name, price} rows for the shared diff.
export function tripAdvisorOffers(json) {
  let menu
  try {
    menu = typeof json === 'string' ? JSON.parse(json || '{}') : json
  } catch {
    return []
  }
  return (menu?.sections || []).flatMap(section => section.items.map(item => ({ id: item.id, name: item.name, price: Number(item.price) || 0 })))
}

export function formatUzs(value) {
  return `${Math.round(Number(value) || 0).toLocaleString('en-US').replace(/,/g, ' ')} UZS`
}

function loadFont(file) {
  const require = createRequire(import.meta.url)
  return readFileSync(require.resolve(`notosans-fontface/fonts/${file}`)).toString('base64')
}

// A4 PDF for the Upload menu dialog: a heading per category, then name … price with a grey description line.
// Plain text layout (no photos) so TripAdvisor's reader picks up every name and price.
export async function buildTripAdvisorMenuPdf(menu, { hoursLine = 'Open daily 08:00–23:30' } = {}) {
  if (!tripAdvisorOfferCount(menu)) throw new Error('The TripAdvisor menu has no dishes; refusing to build it.')
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true })
  doc.addFileToVFS('NotoSans-Regular.ttf', loadFont('NotoSans-Regular.ttf'))
  doc.addFont('NotoSans-Regular.ttf', 'NotoSans', 'normal')
  doc.addFileToVFS('NotoSans-Bold.ttf', loadFont('NotoSans-Bold.ttf'))
  doc.addFont('NotoSans-Bold.ttf', 'NotoSans', 'bold')
  doc.setProperties({ title: menu.name, author: 'Zar Kebab', subject: 'Menu' })

  const page = { width: 210, height: 297, margin: 16 }
  const right = page.width - page.margin
  const priceWidth = 34
  const nameWidth = right - page.margin - priceWidth
  const ink = [42, 29, 20]
  const muted = [110, 96, 84]
  const accent = [139, 30, 30]
  let y = page.margin

  const footer = () => {
    doc.setFont('NotoSans', 'normal').setFontSize(8).setTextColor(...muted)
    doc.text(`Zar Kebab · Tashkent · zarkebab.uz · Prices in Uzbek som (UZS)`, page.margin, page.height - 8)
    doc.text(String(doc.getNumberOfPages()), right, page.height - 8, { align: 'right' })
  }
  const ensure = height => {
    if (y + height <= page.height - 16) return
    footer()
    doc.addPage()
    y = page.margin
  }

  doc.setFont('NotoSans', 'bold').setFontSize(26).setTextColor(...accent)
  doc.text('ZAR KEBAB', page.width / 2, y + 8, { align: 'center' })
  doc.setFont('NotoSans', 'normal').setFontSize(13).setTextColor(...ink)
  doc.text('Main Menu', page.width / 2, y + 16, { align: 'center' })
  doc.setFontSize(9).setTextColor(...muted)
  doc.text(`Uzbek and Turkish grill · ${hoursLine} · Prices in Uzbek som (UZS)`, page.width / 2, y + 22, { align: 'center' })
  y += 32

  for (const section of menu.sections) {
    ensure(22)
    doc.setFont('NotoSans', 'bold').setFontSize(14).setTextColor(...accent)
    doc.text(section.name.toUpperCase(), page.margin, y)
    doc.setDrawColor(...accent).setLineWidth(0.4).line(page.margin, y + 2, right, y + 2)
    y += 9
    for (const item of section.items) {
      doc.setFont('NotoSans', 'bold').setFontSize(10.5)
      const nameLines = doc.splitTextToSize(item.name, nameWidth)
      doc.setFont('NotoSans', 'normal').setFontSize(8.5)
      const descLines = item.description ? doc.splitTextToSize(item.description, nameWidth) : []
      ensure(nameLines.length * 4.6 + descLines.length * 3.8 + 3)
      doc.setFont('NotoSans', 'bold').setFontSize(10.5).setTextColor(...ink)
      doc.text(nameLines, page.margin, y)
      doc.text(formatUzs(item.price), right, y, { align: 'right' })
      y += nameLines.length * 4.6
      if (descLines.length) {
        doc.setFont('NotoSans', 'normal').setFontSize(8.5).setTextColor(...muted)
        doc.text(descLines, page.margin, y - 0.6)
        y += descLines.length * 3.8
      }
      y += 2.4
    }
    y += 4
  }
  footer()
  return new Uint8Array(doc.output('arraybuffer'))
}
