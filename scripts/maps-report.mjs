#!/usr/bin/env node
// One map's daily report to the Zar Kebab Team group (docs/agent/maps-sync.md "Daily map reports").
// The daily maps task runs each map in turn (menu, then reviews) and ends every map with this command,
// so staff see every map every day, also when nothing changed.
//
//   npm run maps:report -- --provider=yandex --input=day.json      send that map's report
//   npm run maps:report -- --provider=google                       Google: built from today's digest row
//   npm run maps:report -- --provider=google --input=day.json      Google with the daily task's own replies (no cron since 306)
//   npm run maps:report -- --all --dir=/tmp                        ONE message for every map (owner rule 2026-12-16):
//                                                                  reads <dir>/zar-maps-<map>.json per map in MAP_REPORTS
//   --dry-run                                                      print the message, send nothing (the card goes to /tmp/zar-maps-card.png)
//   --no-card                                                      with --all: skip the ratings card
// With --all, after the text report it sends the ratings card (api/telegram/_lib/mapsRatingsCardImage.js): the daily task
// runs this last, once every review is answered. Each day file may carry "stats" (read on the map's public page):
//   "stats": { "rating": 4.3, "ratings": 10, "reviews": 8, "new": 0 }   ("new" optional: else the change in reviews since
//   the last card, kept in ~/.zar-kebab/maps-ratings-state.json). Google comes from the API, Yandex falls back to its public page.
//
// Input JSON (Yandex, 2GIS, TripAdvisor; every field optional):
//   { "menu": null (reviews only, e.g. replies posted outside the daily run) or { "status": "updated|unchanged|skipped|failed", "offers": 182, "added": 1, "removed": 0,
//               "repriced": 2, "renamed": 0, "lines": ["+ Fanta 0.5 L 24 000"], "note": "why skipped" },
//     "replies": [{ "author": "Anna", "stars": 5, "text": "review", "reply": "our reply", "improve": "for 1–4★" }],
//     "flagged": [{ "author": "Евгений", "stars": 2, "date": "13.12", "text": "review", "improve": "what to check" }],
//     "blocked": "sign-in page" }
// Google already posts its own morning digest album; its report is sent only if that album was not.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadEnv, tashkentDate } from './maps-menu-sync.mjs'

// Adding a map = one entry here (+ its section in the daily task and the guide).
export const MAP_REPORTS = {
  google: { label: 'Google Maps', reviewsUrl: 'https://business.google.com/' },
  yandex: { label: 'Яндекс Карты', reviewsUrl: 'https://yandex.ru/sprav/34684464035/p/edit/reviews/' },
  '2gis': { label: '2GIS', reviewsUrl: 'https://account.2gis.com/orgs/70000001117461512/reviews' },
  tripadvisor: { label: 'TripAdvisor', reviewsUrl: 'https://www.tripadvisor.com/reviews?locationId=34843209' },
}

const MAX_MESSAGE = 4000
const MAX_TEXT = 300
// Our reply is shown whole (the sites cap owner replies well under this).
const MAX_REPLY = 1000

export function escapeHtml(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function clip(value, max = MAX_TEXT) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

function starDot(stars) {
  return stars >= 4 ? '🟢' : stars === 3 ? '🟡' : '🔴'
}

function plural(n, one, few, many) {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return one
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return few
  return many
}

export function menuLine(menu) {
  if (!menu) return 'Меню: не проверялось'
  const dishes = menu.offers ? ` (${menu.offers} ${plural(menu.offers, 'блюдо', 'блюда', 'блюд')})` : ''
  if (menu.status === 'updated') {
    const parts = [['добавлено', menu.added], ['убрано', menu.removed], ['новая цена', menu.repriced], ['переименовано', menu.renamed]]
      .filter(([, n]) => Number(n) > 0).map(([word, n]) => `${word} ${n}`)
    return `Меню: обновлено${dishes}${parts.length ? `: ${parts.join(', ')}` : ''}`
  }
  if (menu.status === 'unchanged') return `Меню: без изменений${dishes}`
  if (menu.status === 'failed') return `Меню: не обновлено${menu.note ? ` (${escapeHtml(clip(menu.note, 160))})` : ''}`
  return `Меню: пропущено${menu.note ? ` (${escapeHtml(clip(menu.note, 160))})` : ''}`
}

// One map's report as Telegram HTML (Russian, like the other Team reports).
export function buildMapReportMessage(provider, report = {}, { date = tashkentDate() } = {}) {
  const info = MAP_REPORTS[provider]
  if (!info) throw new Error(`Unknown map "${provider}"; known: ${Object.keys(MAP_REPORTS).join(', ')}`)
  // No menu part (a reply posted outside the daily run): the message is only the reviews.
  const lines = [`🗺 <b>${escapeHtml(info.label)} · ${escapeHtml(date)}</b>`]
  if (report.menu !== null) lines.push('', menuLine(report.menu))
  for (const line of (report.menu?.lines || []).slice(0, 8)) lines.push(`  ${escapeHtml(clip(line, 120))}`)
  if ((report.menu?.lines || []).length > 8) lines.push(`  …и ещё ${report.menu.lines.length - 8}`)

  const replies = report.replies || []
  const flagged = report.flagged || []
  lines.push('')
  if (!replies.length && !flagged.length) lines.push('Отзывы: новых нет')
  if (replies.length) {
    lines.push(`✅ <b>Ответили на ${replies.length} ${plural(replies.length, 'отзыв', 'отзыва', 'отзывов')}</b>`)
    for (const r of replies) {
      lines.push(`${starDot(r.stars)} ${'⭐'.repeat(Math.max(0, Math.min(5, r.stars || 0)))} ${escapeHtml(clip(r.author, 60))}`)
      if (r.text) lines.push(`«${escapeHtml(clip(r.text))}»`)
      if (r.reply) lines.push(`Наш ответ: ${escapeHtml(clip(r.reply, MAX_REPLY))}`)
      if (r.improve) lines.push(`Что улучшить: ${escapeHtml(clip(r.improve, 200))}`)
    }
  }
  if (flagged.length) {
    if (replies.length) lines.push('')
    lines.push(`⚠️ <b>Ждут ответа владельца: ${flagged.length}</b>`)
    for (const r of flagged) {
      lines.push(`${starDot(r.stars)} ${r.stars || '?'}/5 · ${escapeHtml(clip(r.author, 60))}${r.date ? ` · ${escapeHtml(r.date)}` : ''}`)
      if (r.text) lines.push(`«${escapeHtml(clip(r.text))}»`)
      if (r.improve) lines.push(`Что улучшить: ${escapeHtml(clip(r.improve, 200))}`)
    }
    lines.push(`Ответить: ${escapeHtml(info.reviewsUrl)}`)
  }
  if (report.blocked) lines.push('', `⛔ Не удалось проверить: ${escapeHtml(clip(report.blocked, 200))}`)

  let message = lines.join('\n')
  if (message.length > MAX_MESSAGE) message = `${message.slice(0, MAX_MESSAGE - 20)}\n…(сокращено)`
  return message
}

// Google's report from today's digest row (google_business_daily_digests): menu + review results.
export function googleReportFromDigest(row) {
  const menu = row?.menu
  const menuReport = !menu
    ? { status: 'failed', note: 'нет данных за сегодня' }
    : menu.error ? { status: 'failed', note: menu.error }
      : { status: menu.mode === 'published' ? 'updated' : 'unchanged', offers: Number(menu.items) || 0 }
  const results = Array.isArray(row?.reviews?.results) ? row.reviews.results : []
  const pick = status => results.filter(result => result.status === status)
  const asReview = result => ({
    author: result.reviewer || result.author || 'Гость', stars: Number(result.rating) || 0,
    text: result.comment || '', reply: result.reply || '',
  })
  return {
    menu: menuReport,
    replies: pick('published').map(asReview),
    flagged: pick('awaiting_approval').map(asReview),
    blocked: row?.reviews?.error ? 'ответы на отзывы не отправлены (ошибка)' : '',
  }
}

// Every map in one Team message: a header, then each map's section (its report without the per-map title).
// A map with no day file says it was not checked. Over Telegram's limit it splits between maps.
export function buildAllMapsMessages(reports = {}, { date = tashkentDate(), limit = MAX_MESSAGE } = {}) {
  const header = `🗺 <b>Карты Zar Kebab · ${escapeHtml(date)}</b>`
  const room = limit - header.length - 40
  const sections = Object.keys(MAP_REPORTS).map(provider => {
    const title = `<b>${escapeHtml(MAP_REPORTS[provider].label)}</b>`
    if (!reports[provider]) return `${title}\n⛔ Не проверено: нет данных за сегодня`
    const body = buildMapReportMessage(provider, reports[provider], { date }).split('\n').slice(1).join('\n')
    const section = `${title}${body}`
    return section.length > room ? `${section.slice(0, room - 15)}\n…(сокращено)` : section
  })
  const messages = []
  let current = header
  for (const section of sections) {
    const next = `${current}\n\n${section}`
    if (next.length > limit && current !== header) {
      messages.push(current)
      current = `${header} (продолжение)\n\n${section}`
    } else current = next
  }
  messages.push(current.length > limit ? `${current.slice(0, limit - 20)}\n…(сокращено)` : current)
  return messages
}

// The daily task's day files: <dir>/zar-maps-<map>.json; a missing or unreadable one is left out.
export function readDayFiles(dir) {
  const reports = {}
  for (const provider of Object.keys(MAP_REPORTS)) {
    const path = resolve(dir, `zar-maps-${provider}.json`)
    if (!existsSync(path)) continue
    try {
      reports[provider] = JSON.parse(readFileSync(path, 'utf8'))
    } catch {
      reports[provider] = { menu: undefined, blocked: 'файл отчёта не читается' }
    }
  }
  return reports
}

export const RATINGS_STATE_PATH = resolve(homedir(), '.zar-kebab', 'maps-ratings-state.json')
export const YANDEX_ORG_URL = 'https://yandex.uz/maps/org/34684464035/'

// Yandex public org page: "ratingData":{"ratingCount":79,"ratingValue":5,"reviewCount":62}.
export function parseYandexRating(html) {
  const match = String(html).match(/"ratingData":\{"ratingCount":(\d+),"ratingValue":([\d.]+),"reviewCount":(\d+)\}/)
  return match ? { rating: Number(match[2]), ratings: Number(match[1]), reviews: Number(match[3]) } : null
}

// Each map's card stats: the day file's numbers (or a fetched fallback); "new" is given, else the rise in
// reviews since the last card's state, never negative, 0 when there is no state yet.
export function ratingStatsFromReports(reports = {}, fetched = {}, state = {}) {
  const stats = {}
  for (const provider of Object.keys(MAP_REPORTS)) {
    const own = reports[provider]?.stats
    const base = own && Number(own.rating) > 0 ? own : fetched[provider]
    if (!base) continue
    const reviews = Number(base.reviews ?? base.ratings)
    const previous = Number(state[provider]?.reviews)
    const hasGiven = own?.new !== undefined && own?.new !== null && Number.isFinite(Number(own.new))
    const fresh = hasGiven ? Number(own.new) : Number.isFinite(previous) ? reviews - previous : 0
    stats[provider] = { rating: Number(base.rating), ratings: Number(base.ratings), reviews, new: Math.max(0, fresh) }
  }
  return stats
}

function readRatingsState(path = RATINGS_STATE_PATH) {
  try {
    return JSON.parse(readFileSync(path, 'utf8')).maps || {}
  } catch {
    return {}
  }
}

function writeRatingsState(stats, path = RATINGS_STATE_PATH) {
  const maps = { ...readRatingsState(path) }
  for (const [provider, row] of Object.entries(stats)) maps[provider] = { rating: row.rating, ratings: row.ratings, reviews: row.reviews }
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, `${JSON.stringify({ updatedAt: new Date().toISOString(), maps }, null, 2)}\n`)
}

// Fallbacks for maps whose day file has no stats: Google from the Business API, Yandex from its public page.
async function fetchRatingFallbacks(reports) {
  const fetched = {}
  if (!(Number(reports.google?.stats?.rating) > 0)) {
    try {
      loadEnv()
      const { getGoogleAccessToken, getGoogleBusinessConfig, listReviewsForReply } = await import('../api/google-reviews/_lib/googleBusiness.js')
      const config = getGoogleBusinessConfig()
      const result = await listReviewsForReply(config, await getGoogleAccessToken(config), { limit: 1 })
      if (result.averageRating && result.totalReviewCount) {
        fetched.google = { rating: Math.round(result.averageRating * 10) / 10, ratings: result.totalReviewCount, reviews: result.totalReviewCount }
      }
    } catch (error) {
      console.error(`Google rating not read: ${error.message}`)
    }
  }
  if (!(Number(reports.yandex?.stats?.rating) > 0)) {
    try {
      const response = await fetch(YANDEX_ORG_URL, { headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36' } })
      const parsed = parseYandexRating(await response.text())
      if (parsed) fetched.yandex = parsed
    } catch (error) {
      console.error(`Yandex rating not read: ${error.message}`)
    }
  }
  return fetched
}

async function sendRatingsCard(reports, { dryRun = false } = {}) {
  const { renderMapsRatingsCard, ratingCardCaption } = await import('../api/telegram/_lib/mapsRatingsCardImage.js')
  const { formatLongDate } = await import('../src/lib/dateFormat.js')
  const stats = ratingStatsFromReports(reports, await fetchRatingFallbacks(reports), readRatingsState())
  const date = formatLongDate(tashkentDate(), 'ru', '', { includeYear: false })
  const png = await renderMapsRatingsCard({ stats, date })
  const caption = ratingCardCaption(stats, date)
  if (dryRun) {
    writeFileSync('/tmp/zar-maps-card.png', png)
    console.log(`Ratings card written to /tmp/zar-maps-card.png\n${caption}`)
    return
  }
  const supabase = await adminSupabase()
  const { loadGoogleTeamTarget } = await import('../api/google-reviews/_lib/teamNotifications.js')
  const { sendTelegramPhoto } = await import('../api/telegram/_lib/telegram.js')
  const chatId = await loadGoogleTeamTarget(supabase)
  if (!chatId) throw new Error('Team group target is disabled or missing; card not sent')
  const response = await sendTelegramPhoto(chatId, png, { filename: 'zar-maps-reviews.png', caption })
  writeRatingsState(stats)
  console.log(`Sent the ratings card to the Team group (message ${response?.result?.message_id ?? '?'}).`)
}

export function parseReportArgs(argv) {
  const args = { provider: '', input: '', dryRun: false, force: false, all: false, dir: '', card: true }
  for (const arg of argv) {
    if (arg === '--all') args.all = true
    else if (arg === '--no-card') args.card = false
    else if (arg.startsWith('--dir=')) args.dir = arg.slice('--dir='.length).trim()
    else if (arg.startsWith('--provider=')) args.provider = arg.slice('--provider='.length).trim()
    else if (arg.startsWith('--input=')) args.input = arg.slice('--input='.length).trim()
    else if (arg === '--dry-run') args.dryRun = true
    else if (arg === '--force') args.force = true
    else throw new Error(`Unknown argument ${arg}`)
  }
  if (args.all) {
    if (!args.dir) throw new Error('--all needs --dir=<folder with zar-maps-<map>.json files>')
    return args
  }
  if (!MAP_REPORTS[args.provider]) throw new Error(`--provider must be one of ${Object.keys(MAP_REPORTS).join(', ')}`)
  if (args.provider !== 'google' && !args.input) throw new Error('--input=<file.json> is required for this map')
  return args
}

async function adminSupabase() {
  loadEnv()
  const { getSupabaseAdmin } = await import('../api/telegram/_lib/supabaseAdmin.js')
  return getSupabaseAdmin()
}

async function sendToTeam(message) {
  const supabase = await adminSupabase()
  const { loadGoogleTeamTarget } = await import('../api/google-reviews/_lib/teamNotifications.js')
  const { sendTelegramMessage } = await import('../api/telegram/_lib/telegram.js')
  const chatId = await loadGoogleTeamTarget(supabase)
  if (!chatId) throw new Error('Team group target is disabled or missing; nothing sent')
  const response = await sendTelegramMessage(chatId, message, { disable_web_page_preview: true })
  return response?.result?.message_id ?? '?'
}

async function main() {
  const args = parseReportArgs(process.argv.slice(2))
  if (args.all) {
    const reports = readDayFiles(args.dir)
    const messages = buildAllMapsMessages(reports)
    if (args.dryRun) console.log(messages.join('\n\n-----\n\n'))
    else for (const message of messages) console.log(`Sent the all-maps report to the Team group (message ${await sendToTeam(message)}).`)
    if (args.card) await sendRatingsCard(reports, { dryRun: args.dryRun })
    return
  }
  let report
  if (args.provider === 'google' && !args.input) {
    const supabase = await adminSupabase()
    const { googleDigestDate } = await import('../api/google-reviews/_lib/dailyDigest.js')
    const { data, error } = await supabase.from('google_business_daily_digests')
      .select('digest_date, menu, reviews, sent_at').eq('digest_date', googleDigestDate()).maybeSingle()
    if (error) throw error
    if (data?.sent_at && !args.force) {
      console.log('Google: the morning digest album is already in the Team group; no extra message.')
      return
    }
    report = googleReportFromDigest(data)
  } else {
    report = JSON.parse(readFileSync(resolve(process.cwd(), args.input), 'utf8'))
  }
  const message = buildMapReportMessage(args.provider, report)
  if (args.dryRun) {
    console.log(message)
    return
  }
  console.log(`Sent the ${MAP_REPORTS[args.provider].label} report to the Team group (message ${await sendToTeam(message)}).`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(`\nMap report failed: ${error.message}`)
    process.exitCode = 1
  })
}
