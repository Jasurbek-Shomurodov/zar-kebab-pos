import sharp from 'sharp'
import { configurePayrollFonts } from './payrollReportImage.js'

// Russian Team-group card sent after the daily maps task has answered every review
// (docs/agent/maps-sync.md "Daily map reports"): new reviews since the last card, each map's
// rating and counts, and the overall totals. Public map numbers only.
export const RATING_CARD_MAPS = [
  { key: 'google', label: 'Google', bg: '#16264f', stroke: '#3f63c9' },
  { key: 'yandex', label: 'Яндекс', bg: '#3a1824', stroke: '#c4475e' },
  { key: '2gis', label: '2ГИС', bg: '#13361f', stroke: '#3da35a' },
  { key: 'tripadvisor', label: 'TripAdvisor', bg: '#123634', stroke: '#34b39a' },
]
export const DAILY_REVIEW_GOAL = 2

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

export function buildMapsRatingsCardSvg({ stats = {}, date = '' } = {}) {
  const parts = []
  // Written out so the deployment font check sees each weight.
  const weights = { 400: 'font-weight="400"', 700: 'font-weight="700"', 800: 'font-weight="800"' }
  const text = (x, y, value, size, fill = '#e8eeff', weight = 400, anchor = 'start', extra = '') =>
    parts.push(`<text x="${x}" y="${y}" font-size="${size}" ${weights[weight]} fill="${fill}" text-anchor="${anchor}"${extra ? ` ${extra}` : ''}>${escape(value)}</text>`)
  const rect = (x, y, w, h, r, fill, stroke = 'none') =>
    parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`)
  const rows = RATING_CARD_MAPS.map(map => ({ ...map, stats: validStats(stats[map.key]) }))
  const totals = ratingTotals(stats)

  let y = 90
  text(X, y, 'ZAR KEBAB · ОТЗЫВЫ НА КАРТАХ', 28, '#7fa8ff', 800, 'start', 'letter-spacing="3"')
  if (date) {
    rect(WIDTH - X - 250, y - 38, 250, 52, 26, '#1c2a55', '#2e4380')
    text(WIDTH - X - 125, y - 3, date, 24, '#cfdbff', 700, 'middle')
  }

  y += 40
  rect(X, y, INNER, 250, 24, '#13224a', '#2a4a8f')
  text(X + 30, y + 50, 'НОВЫЕ ОТЗЫВЫ ЗА СУТКИ', 24, '#8fb0ff', 800, 'start', 'letter-spacing="2"')
  const tileWidth = (INNER - 60 - 3 * 16) / 4
  rows.forEach((row, index) => {
    const tx = X + 30 + index * (tileWidth + 16)
    const ty = y + 75
    const fresh = row.stats?.new || 0
    rect(tx, ty, tileWidth, 145, 18, fresh ? '#123b34' : '#1a2b58', fresh ? '#2fae7a' : '#2c4377')
    text(tx + 20, ty + 38, row.label, 24, '#ffffff', 700)
    text(tx + 20, ty + 100, fresh ? `+${fresh}` : row.stats ? '0' : '—', 58, fresh ? '#4be39a' : '#ffffff', 800)
    text(tx + 20, ty + 130, fresh ? `${fresh} ${plural(fresh, 'новый', 'новых', 'новых')}` : row.stats ? 'пока без новых' : 'нет данных', 19, '#9fb2dd')
  })

  y += 330
  text(X, y, totals.new ? `Сегодня +${totals.new} ${plural(totals.new, 'отзыв', 'отзыва', 'отзывов')}!` : 'Сегодня пока без новых отзывов', 56, '#ffffff', 800)
  y += 68
  text(X, y, 'Каждый отзыв поднимает нас выше на картах.', 30, '#5d9bff', 800)
  y += 46
  text(X, y, totals.new ? 'Отличная работа! Продолжаем в том же духе.' : 'Сегодня всё в наших руках: попросим гостей оценить нас.', 26, '#b8c6e8')

  y += 70
  text(X, y, 'РЕЙТИНГ НА КАРТАХ', 24, '#ffd36b', 800, 'start', 'letter-spacing="2"')
  y += 25
  for (const row of rows) {
    rect(X, y, INNER, 78, 18, row.bg, row.stroke)
    parts.push(`<circle cx="${X + 38}" cy="${y + 39}" r="11" fill="${row.stroke}"/>`)
    text(X + 64, y + 48, row.label, 30, '#ffffff', 700)
    const s = row.stats
    if (!s) {
      text(X + 330, y + 48, 'нет данных сегодня', 22, '#b8c6e8')
    } else {
      const counts = s.reviews !== s.ratings
        ? `${s.ratings} ${plural(s.ratings, 'оценка', 'оценки', 'оценок')} · ${s.reviews} ${plural(s.reviews, 'отзыв', 'отзыва', 'отзывов')}`
        : `${s.ratings} ${plural(s.ratings, 'отзыв', 'отзыва', 'отзывов')}`
      text(X + 330, y + 48, counts, 22, '#b8c6e8')
      for (let star = 0; star < 5; star += 1) {
        const fill = s.rating >= star + 0.75 ? 1 : s.rating >= star + 0.25 ? 0.5 : 0
        parts.push(`<polygon points="${starPoints(WIDTH - X - 300 + star * 30, y + 39, 13)}" fill="${fill ? '#ffc940' : '#3a4670'}" opacity="${fill === 0.5 ? 0.55 : 1}"/>`)
      }
      text(WIDTH - X - 30, y + 52, formatRating(s.rating), 40, '#ffffff', 800, 'end')
    }
    y += 92
  }

  y += 14
  rect(X, y, INNER, 180, 24, '#1a1f3d', '#c9a34a')
  text(X + 30, y + 50, 'ОБЩАЯ СТАТИСТИКА', 24, '#ffd36b', 800, 'start', 'letter-spacing="2"')
  text(X + 30, y + 110, totals.average === null ? '—' : formatRating(totals.average), 64, '#ffd36b', 800)
  text(X + 150, y + 110, 'средний рейтинг', 22, '#b8c6e8')
  text(X + 30, y + 150, `по ${totals.maps} ${plural(totals.maps, 'карте', 'картам', 'картам')}, с учётом числа оценок`, 20, '#8a97bd')
  text(WIDTH - X - 30, y + 110, String(totals.ratings), 64, '#ffd36b', 800, 'end')
  text(WIDTH - X - 30, y + 150, `${plural(totals.ratings, 'оценка', 'оценки', 'оценок')} · ${totals.reviews} ${plural(totals.reviews, 'отзыв', 'отзыва', 'отзывов')} с текстом`, 20, '#b8c6e8', 400, 'end')
  y += 250

  text(X, y, `Цель на сегодня: +${DAILY_REVIEW_GOAL} ${plural(DAILY_REVIEW_GOAL, 'отзыв', 'отзыва', 'отзывов')}`, 32, '#ffd36b', 800)
  y += 20
  for (const [plain, bold] of [
    ['Попросите гостя оценить нас ', 'при оплате'],
    ['Вкусно, чисто и быстро = ', '5 звёзд'],
    ['Гость доволен? ', 'Самое время попросить отзыв'],
  ]) {
    y += 62
    parts.push(`<circle cx="${X + 18}" cy="${y - 9}" r="7" fill="#ffd36b"/>`)
    parts.push(`<text x="${X + 44}" y="${y}" font-size="26" fill="#dfe7ff">${escape(plain)}<tspan font-weight="800" fill="#ffffff">${escape(bold)}</tspan></text>`)
    parts.push(`<line x1="${X + 44}" y1="${y + 22}" x2="${WIDTH - X}" y2="${y + 22}" stroke="#24345f" stroke-width="2"/>`)
  }
  y += 100
  text(X, y, 'Вместе сделаем Zar Kebab №1 на картах!', 34, '#5d9bff', 800)
  const height = y + 60

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}">
  <defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0d1a3d"/><stop offset="1" stop-color="#070d22"/></linearGradient></defs>
  <rect width="${WIDTH}" height="${height}" fill="url(#bg)"/>
  <rect x="20" y="20" width="${WIDTH - 40}" height="${height - 40}" rx="36" fill="none" stroke="#24407e" stroke-width="2"/>
  <g font-family="Noto Sans">
  ${parts.join('\n  ')}
  </g></svg>`
}

export async function renderMapsRatingsCard(input) {
  configurePayrollFonts()
  return sharp(Buffer.from(buildMapsRatingsCardSvg(input))).png().toBuffer()
}
