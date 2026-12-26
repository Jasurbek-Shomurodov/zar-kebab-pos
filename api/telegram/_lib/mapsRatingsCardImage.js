import sharp from 'sharp'
import { configurePayrollFonts } from './payrollReportImage.js'
import { drawableText } from '../../../src/lib/drawableText.js'

// The daily maps overview for the Team group: ONE Russian image sent after the daily maps task has answered
// every review (docs/agent/maps-sync.md "Daily map reports"; owner rule 2026-12-24): new reviews since the
// last card, each map's rating, counts and menu status, and the overall totals. Reviews and our replies are
// NOT drawn here: they go as their own text messages. Public map numbers only.
export const RATING_CARD_MAPS = [
  { key: 'google', label: 'Google' },
  { key: 'yandex', label: 'Яндекс' },
  { key: '2gis', label: '2ГИС' },
  { key: 'tripadvisor', label: 'TripAdvisor' },
]
export const DAILY_REVIEW_GOAL = 2

// DESIGN.md "Ember" dark tokens: warm neutrals, one brand orange, no other hues.
const BACKGROUND = '#131110'
const CARD = '#1c1917'
const MUTED_BG = '#181513'
const HOVER = '#3b342e'
const BORDER = '#342d28'
const INK = '#f3eee9'
const MUTED = '#aba197'
const ORANGE = '#ff5a00'
const ORANGE_INK = '#ff8f52'
const ACCENT_BG = '#3a2315'
const ACCENT_LINE = '#6b3a1c'

const WIDTH = 1080
const X = 60
const INNER = WIDTH - 2 * X

const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c])
export const formatRating = value => Number(value).toFixed(1).replace('.', ',')

export function plural(n, one, few, many) {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return one
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return few
  return many
}

// A map's stats are usable when it has a rating and a count; anything else shows as "нет данных".
export function validStats(stats) {
  const rating = Number(stats?.rating)
  const ratings = Number(stats?.ratings)
  if (!(rating > 0 && rating <= 5) || !(ratings > 0)) return null
  const reviews = Number(stats.reviews)
  const fresh = Number(stats.new)
  return {
    rating,
    ratings: Math.round(ratings),
    reviews: Number.isFinite(reviews) && reviews >= 0 ? Math.round(reviews) : Math.round(ratings),
    new: Number.isFinite(fresh) && fresh > 0 ? Math.round(fresh) : 0,
  }
}

// Totals over the maps that have numbers; the average is weighted by each map's number of ratings.
export function ratingTotals(statsByMap = {}) {
  const rows = RATING_CARD_MAPS.map(map => validStats(statsByMap[map.key])).filter(Boolean)
  const ratings = rows.reduce((sum, row) => sum + row.ratings, 0)
  return {
    maps: rows.length,
    ratings,
    reviews: rows.reduce((sum, row) => sum + row.reviews, 0),
    new: rows.reduce((sum, row) => sum + row.new, 0),
    average: ratings ? rows.reduce((sum, row) => sum + row.rating * row.ratings, 0) / ratings : null,
  }
}

export function ratingCardCaption(statsByMap = {}, date = '') {
  const totals = ratingTotals(statsByMap)
  const fresh = RATING_CARD_MAPS
    .map(map => [map.label, validStats(statsByMap[map.key])?.new || 0])
    .filter(([, n]) => n > 0).map(([label, n]) => `${label} +${n}`)
  const head = `⭐ Zar Kebab: отзывы на картах${date ? ` · ${date}` : ''}.`
  const news = totals.new ? `Новых: +${totals.new} (${fresh.join(', ')}).` : 'Новых отзывов пока нет.'
  const overall = totals.average === null ? '' : ` Средний рейтинг ${formatRating(totals.average)} · ${totals.ratings} ${plural(totals.ratings, 'оценка', 'оценки', 'оценок')}.`
  return `${head} ${news}${overall} Цель на сегодня: +${DAILY_REVIEW_GOAL} ${plural(DAILY_REVIEW_GOAL, 'отзыв', 'отзыва', 'отзывов')}!`
}

function starPoints(cx, cy, r) {
  return Array.from({ length: 10 }, (_, k) => {
    const angle = (Math.PI / 5) * k - Math.PI / 2
    const radius = k % 2 ? r * 0.45 : r
    return `${(cx + radius * Math.cos(angle)).toFixed(1)},${(cy + radius * Math.sin(angle)).toFixed(1)}`
  }).join(' ')
}

// Noto Sans is about 0.56 em per character on average (Latin and Cyrillic), so lines are cut by length.
export function wrapText(value, size, width, maxLines = 6) {
  const words = String(value ?? '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean)
  const perLine = Math.max(10, Math.floor(width / (size * 0.56)))
  const lines = []
  let line = ''
  for (let word of words) {
    while (word.length > perLine) {
      if (line) { lines.push(line); line = '' }
      lines.push(word.slice(0, perLine))
      word = word.slice(perLine)
    }
    if (!line) line = word
    else if (`${line} ${word}`.length <= perLine) line = `${line} ${word}`
    else { lines.push(line); line = word }
  }
  if (line) lines.push(line)
  if (lines.length <= maxLines) return lines
  const kept = lines.slice(0, maxLines)
  kept[maxLines - 1] = `${kept[maxLines - 1].slice(0, perLine - 1).replace(/\s+$/, '')}…`
  return kept
}

// The section is titled "Меню на картах", so each line drops its "Меню: " prefix.
const menuStatus = (menu = '') => {
  const rest = String(menu || 'не проверялось').replace(/^Меню:\s*/, '')
  return rest.charAt(0).toUpperCase() + rest.slice(1)
}

export function buildMapsRatingsCardSvg({ stats = {}, date = '', maps = null } = {}) {
  const parts = []
  // Written out so the deployment font check sees each weight.
  const weights = { 400: 'font-weight="400"', 700: 'font-weight="700"', 800: 'font-weight="800"' }
  const text = (x, y, value, size, fill = INK, weight = 400, anchor = 'start', extra = '') =>
    parts.push(`<text x="${x}" y="${y}" font-size="${size}" ${weights[weight]} fill="${fill}" text-anchor="${anchor}"${extra ? ` ${extra}` : ''}>${escape(value)}</text>`)
  const rect = (x, y, w, h, r, fill, stroke = 'none') =>
    parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`)
  const rows = RATING_CARD_MAPS.map(map => ({ ...map, stats: validStats(stats[map.key]) }))
  const totals = ratingTotals(stats)

  let y = 90
  parts.push(`<rect x="${X}" y="${y - 30}" width="8" height="38" rx="4" fill="${ORANGE}"/>`)
  text(X + 24, y, 'Zar Kebab · отзывы на картах', 30, INK, 700)
  if (date) {
    rect(WIDTH - X - 250, y - 38, 250, 52, 26, ACCENT_BG, ACCENT_LINE)
    text(WIDTH - X - 125, y - 3, date, 24, ORANGE_INK, 700, 'middle')
  }

  y += 40
  rect(X, y, INNER, 250, 24, CARD, BORDER)
  text(X + 30, y + 50, 'Новые отзывы за сутки', 26, INK, 700)
  const tileWidth = (INNER - 60 - 3 * 16) / 4
  rows.forEach((row, index) => {
    const tx = X + 30 + index * (tileWidth + 16)
    const ty = y + 75
    const fresh = row.stats?.new || 0
    rect(tx, ty, tileWidth, 145, 18, fresh ? ACCENT_BG : MUTED_BG, fresh ? ORANGE : BORDER)
    text(tx + 20, ty + 38, row.label, 24, INK, 700)
    text(tx + 20, ty + 100, fresh ? `+${fresh}` : row.stats ? '0' : '—', 58, fresh ? ORANGE : INK, 800)
    text(tx + 20, ty + 130, fresh ? `${fresh} ${plural(fresh, 'новый', 'новых', 'новых')}` : row.stats ? 'пока без новых' : 'нет данных', 19, MUTED)
  })

  y += 330
  text(X, y, totals.new ? `Сегодня +${totals.new} ${plural(totals.new, 'отзыв', 'отзыва', 'отзывов')}!` : 'Сегодня пока без новых отзывов', 56, INK, 800)
  y += 68
  text(X, y, 'Каждый отзыв поднимает нас выше на картах.', 30, ORANGE_INK, 700)
  y += 46
  text(X, y, totals.new ? 'Отличная работа! Продолжаем в том же духе.' : 'Сегодня всё в наших руках: попросим гостей оценить нас.', 26, MUTED)

  y += 70
  text(X, y, 'Рейтинг на картах', 26, INK, 700)
  y += 25
  for (const row of rows) {
    const rowHeight = 78
    rect(X, y, INNER, rowHeight, 18, CARD, BORDER)
    parts.push(`<circle cx="${X + 38}" cy="${y + 39}" r="11" fill="${ORANGE}"/>`)
    text(X + 64, y + 48, row.label, 30, INK, 700)
    const s = row.stats
    if (!s) {
      text(X + 330, y + 48, 'нет данных сегодня', 22, MUTED)
    } else {
      const counts = s.reviews !== s.ratings
        ? `${s.ratings} ${plural(s.ratings, 'оценка', 'оценки', 'оценок')} · ${s.reviews} ${plural(s.reviews, 'отзыв', 'отзыва', 'отзывов')}`
        : `${s.ratings} ${plural(s.ratings, 'отзыв', 'отзыва', 'отзывов')}`
      text(X + 330, y + 48, counts, 22, MUTED)
      for (let star = 0; star < 5; star += 1) {
        const fill = s.rating >= star + 0.75 ? 1 : s.rating >= star + 0.25 ? 0.5 : 0
        parts.push(`<polygon points="${starPoints(WIDTH - X - 300 + star * 30, y + 39, 13)}" fill="${fill ? ORANGE : HOVER}" opacity="${fill === 0.5 ? 0.55 : 1}"/>`)
      }
      text(WIDTH - X - 30, y + 52, formatRating(s.rating), 40, INK, 800, 'end')
    }
    y += rowHeight + 14
  }

  y += 30
  rect(X, y, INNER, 180, 24, ACCENT_BG, ACCENT_LINE)
  text(X + 30, y + 50, 'Общая статистика', 26, INK, 700)
  text(X + 30, y + 110, totals.average === null ? '—' : formatRating(totals.average), 64, ORANGE, 800)
  text(X + 150, y + 110, 'средний рейтинг', 22, MUTED)
  text(X + 30, y + 150, `по ${totals.maps} ${plural(totals.maps, 'карте', 'картам', 'картам')}, с учётом числа оценок`, 20, MUTED)
  text(WIDTH - X - 30, y + 110, String(totals.ratings), 64, ORANGE, 800, 'end')
  text(WIDTH - X - 30, y + 150, `${plural(totals.ratings, 'оценка', 'оценки', 'оценок')} · ${totals.reviews} ${plural(totals.reviews, 'отзыв', 'отзыва', 'отзывов')} с текстом`, 20, MUTED, 400, 'end')
  y += 250

  text(X, y, `Цель на сегодня: +${DAILY_REVIEW_GOAL} ${plural(DAILY_REVIEW_GOAL, 'отзыв', 'отзыва', 'отзывов')}`, 32, INK, 800)
  y += 20
  for (const [plain, bold] of [
    ['Попросите гостя оценить нас ', 'при оплате'],
    ['Вкусно, чисто и быстро = ', '5 звёзд'],
    ['Гость доволен? ', 'Самое время попросить отзыв'],
  ]) {
    y += 62
    parts.push(`<circle cx="${X + 18}" cy="${y - 9}" r="7" fill="${ORANGE}"/>`)
    parts.push(`<text x="${X + 44}" y="${y}" font-size="26" fill="${MUTED}">${escape(plain)}<tspan font-weight="800" fill="${INK}">${escape(bold)}</tspan></text>`)
    parts.push(`<line x1="${X + 44}" y1="${y + 22}" x2="${WIDTH - X}" y2="${y + 22}" stroke="${BORDER}" stroke-width="2"/>`)
  }
  y += 100
  text(X, y, 'Вместе сделаем Zar Kebab №1 на картах!', 34, ORANGE_INK, 800)

  // Owner rule 2026-12-24: the menu status of each map closes the card (changes in orange).
  if (maps) {
    y += 90
    text(X, y, 'Меню на картах', 26, INK, 700)
    y += 25
    for (const row of rows) {
      const day = maps[row.key]
      const lines = (!day ? [['Не проверено: нет данных за сегодня', ORANGE_INK]] : [
        [menuStatus(day.menu), day.menuChanged ? ORANGE_INK : MUTED],
        ...(day.menuLines || []).slice(0, 4).map(line => [`· ${line}`, MUTED]),
        ...((day.menuLines || []).length > 4 ? [[`…и ещё ${day.menuLines.length - 4}`, MUTED]] : []),
        ...(day.blocked ? [[`Не удалось проверить: ${day.blocked}`, ORANGE_INK]] : []),
      ]).flatMap(([line, fill]) => wrapText(line, 22, INNER - 300, 2).map(part => [part, fill]))
      const boxHeight = 34 + lines.length * 32
      rect(X, y, INNER, boxHeight, 18, CARD, BORDER)
      text(X + 30, y + 44, row.label, 24, INK, 700)
      lines.forEach(([line, fill], index) => text(X + 240, y + 44 + index * 32, line, 22, fill))
      y += boxHeight + 12
    }
    y += 10
  }
  const height = y + 60

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}">
  <rect width="${WIDTH}" height="${height}" fill="${BACKGROUND}"/>
  <rect x="20" y="20" width="${WIDTH - 40}" height="${height - 40}" rx="36" fill="none" stroke="${BORDER}" stroke-width="2"/>
  <g font-family="Noto Sans">
  ${parts.join('\n  ')}
  </g></svg>`
}

export async function renderMapsRatingsCard(input) {
  configurePayrollFonts()
  return sharp(Buffer.from(drawableText(buildMapsRatingsCardSvg(input)))).png().toBuffer()
}
