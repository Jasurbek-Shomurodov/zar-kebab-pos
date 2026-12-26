import sharp from 'sharp'
import { formatGroupedNumber } from '../../../src/lib/formatCurrency.js'
import { FESTIVE_EVENTS, findFestiveEvent } from '../../../src/lib/festiveEvents.js'
import { buildFestiveTable, festiveCopy, festivePublicItems, festiveTable } from '../../../src/lib/festiveTables.js'
import { localizedItemText } from '../../../src/lib/publicSeo.js'
import { configurePayrollFonts } from './payrollReportImage.js'
import { drawableText } from '../../../src/lib/drawableText.js'
import { callTelegramApi, escapeTelegramHtml, sendTelegramMessage, sendTelegramPhoto } from './telegram.js'

// A guest who taps "Send this dasturxon to Telegram" on a festive page (/new-year today, Navruz and
// other holidays next) opens the bot with /start <code>_<table>_<guests>_<lang>. The bot answers
// with a picture of that table (dishes, how many guests, totals at live menu prices) and posts the
// same request to the Team group. Every holiday in src/lib/festiveEvents.js is served by this file,
// and so is the catering calculator (/catering), which is an event of the same engine.
// Only public menu data is read: names, photos and selling prices, never costs.

const WIDTH = 1080
const PAD = 64
const HEADER_HEIGHT = 300
const ROW_HEIGHT = 124
const PHOTO = 92
const NAME_MAX_CHARS = 30
const NOTE_MAX_CHARS = 78
const PHOTO_TIMEOUT_MS = 4000
// One instance remembers recent requests so a guest who taps twice does not flood the Team group.
const TEAM_REPEAT_WINDOW_MS = 10 * 60_000
const recentTeamRequests = new Map()

const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c])

function wrap(text, maxChars, maxLines = 2) {
  const lines = []
  let current = ''
  for (const word of String(text || '').split(/\s+/).filter(Boolean)) {
    const candidate = current ? `${current} ${word}` : word
    if ([...candidate].length > maxChars && current) {
      lines.push(current)
      current = word
    } else {
      current = candidate
    }
  }
  if (current) lines.push(current)
  if (lines.length <= maxLines) return lines.length ? lines : ['']
  const kept = lines.slice(0, maxLines)
  kept[maxLines - 1] = `${[...kept[maxLines - 1]].slice(0, maxChars - 1).join('').trimEnd()}…`
  return kept
}

// The event a parsed /start command belongs to; the first registered holiday when it names none.
function eventOf(source) {
  return findFestiveEvent(source?.eventId) || FESTIVE_EVENTS[0]
}

function tableTitle(event, tableId, lang) {
  return festiveCopy(event, lang).tables[tableId]?.[0] || ''
}

// The ornament across the top of the picture, by the event's `decor`.
const DECOR = {
  garland: () => `<path d="M0 6 Q540 96 1080 6" fill="none" stroke="#D9A866" stroke-opacity="0.4" stroke-width="2"/>${Array.from({ length: 12 }, (_, index) => {
    const x = 60 + index * 87
    const y = 22 + Math.sin((index / 11) * Math.PI) * 26
    return `<circle cx="${x}" cy="${y.toFixed(1)}" r="${index % 2 ? 6 : 8}" fill="#D9A866" fill-opacity="${index % 3 === 0 ? 0.95 : index % 3 === 1 ? 0.6 : 0.35}"/>`
  }).join('')}`,
}

// `photos` maps a dish key to a data: URI; a dish without one gets a plain tile.
export function buildFestiveTableImageSvg(built, { eventId, tableId, lang = 'ru', photos = {}, now = Date.now() } = {}) {
  const event = eventOf({ eventId })
  const copy = festiveCopy(event, lang)
  const money = amount => `${formatGroupedNumber(amount)} ${copy.currency}`
  const guestsWord = copy.guestsUnit(built.guests).replace(/^\d+\s*/, '')
  const noteLines = wrap(copy.priceNote, NOTE_MAX_CHARS, 4)
  const rowsTop = HEADER_HEIGHT
  const totalsTop = rowsTop + built.rows.length * ROW_HEIGHT + 36
  const noteTop = totalsTop + 150
  const footerTop = noteTop + noteLines.length * 32 + 28
  const height = footerTop + 96
  const right = WIDTH - PAD

  const rows = built.rows.map((row, index) => {
    const y = rowsTop + index * ROW_HEIGHT
    const nameLines = wrap(localizedItemText(row.item, 'name', lang), NAME_MAX_CHARS)
    const nameY = nameLines.length > 1 ? y + 40 : y + 54
    const photo = photos[row.key]
    return `
  <clipPath id="photo${index}"><rect x="${PAD}" y="${y + 16}" width="${PHOTO}" height="${PHOTO}" rx="20"/></clipPath>
  ${photo
    ? `<image href="${photo}" x="${PAD}" y="${y + 16}" width="${PHOTO}" height="${PHOTO}" preserveAspectRatio="xMidYMid slice" clip-path="url(#photo${index})"/>`
    : `<rect x="${PAD}" y="${y + 16}" width="${PHOTO}" height="${PHOTO}" rx="20" fill="#2E241A"/>`}
  ${nameLines.map((line, lineIndex) => `<text x="${PAD + PHOTO + 28}" y="${nameY + lineIndex * 36}" font-size="30" font-weight="600" fill="#F6EDE0">${escape(line)}</text>`).join('')}
  <text x="${PAD + PHOTO + 28}" y="${nameY + nameLines.length * 36}" font-size="23" fill="#B9A994">${escape(`${row.quantity} × ${money(row.price)}`)}</text>
  <text x="${right}" y="${y + 72}" text-anchor="end" font-size="30" font-weight="700" fill="#F6EDE0">${escape(money(row.total))}</text>
  <rect x="${PAD}" y="${y + ROW_HEIGHT - 1}" width="${WIDTH - PAD * 2}" height="1" fill="#3A2E22"/>`
  }).join('')

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}">
  <rect width="${WIDTH}" height="${height}" fill="#17110C"/>
  <g font-family="Noto Sans">
  ${DECOR[event.decor]?.() || ''}
  <text x="${PAD}" y="118" font-size="22" font-weight="700" letter-spacing="5" fill="#D9A866">ZAR KEBAB · ${event.yearFor(now)}</text>
  <text x="${PAD}" y="184" font-size="56" font-weight="800" fill="#FFF8EE">${escape(copy.bot.imageTitle)}</text>
  <text x="${PAD}" y="236" font-size="34" font-weight="600" fill="#D9A866">${escape(tableTitle(event, tableId, lang))}</text>
  <rect x="${right - 232}" y="92" width="232" height="164" rx="32" fill="#2A1E15" stroke="#D9A866" stroke-opacity="0.55" stroke-width="2"/>
  <text x="${right - 116}" y="190" text-anchor="middle" font-size="92" font-weight="800" fill="#D9A866">${built.guests}</text>
  <text x="${right - 116}" y="232" text-anchor="middle" font-size="26" font-weight="600" fill="#F6EDE0">${escape(guestsWord)}</text>
  <rect x="${PAD}" y="${rowsTop - 1}" width="${WIDTH - PAD * 2}" height="1" fill="#3A2E22"/>
  ${rows}
  <text x="${PAD}" y="${totalsTop + 44}" font-size="24" fill="#B9A994">${escape(copy.perGuest)}</text>
  <text x="${PAD}" y="${totalsTop + 92}" font-size="36" font-weight="700" fill="#F6EDE0">${escape(money(built.perGuest))}</text>
  <text x="${right}" y="${totalsTop + 32}" text-anchor="end" font-size="24" fill="#B9A994">${escape(copy.total)}</text>
  <text x="${right}" y="${totalsTop + 100}" text-anchor="end" font-size="64" font-weight="800" fill="#D9A866">${escape(money(built.total))}</text>
  ${noteLines.map((line, index) => `<text x="${PAD}" y="${noteTop + index * 32}" font-size="22" fill="#B9A994">${escape(line)}</text>`).join('')}
  <rect x="0" y="${footerTop}" width="${WIDTH}" height="96" fill="#2A1E15"/>
  <text x="${WIDTH / 2}" y="${footerTop + 58}" text-anchor="middle" font-size="26" font-weight="600" fill="#F6EDE0">${escape(copy.bot.imageFooter)}</text>
  </g></svg>`
}

async function loadDishPhoto(url, fetchImpl) {
  if (!/^https:\/\//.test(String(url || ''))) return ''
  try {
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(PHOTO_TIMEOUT_MS) })
    if (!response.ok) return ''
    const thumbnail = await sharp(Buffer.from(await response.arrayBuffer()))
      .resize(PHOTO * 2, PHOTO * 2, { fit: 'cover' })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 82 })
      .toBuffer()
    return `data:image/jpeg;base64,${thumbnail.toString('base64')}`
  } catch {
    // A missing photo never blocks the request: the row keeps a plain tile.
    return ''
  }
}

export async function loadFestiveDishPhotos(rows, fetchImpl = fetch) {
  const entries = await Promise.all(rows.map(async row => [row.key, await loadDishPhoto(row.item.image_url, fetchImpl)]))
  return Object.fromEntries(entries.filter(([, photo]) => photo))
}

export async function renderFestiveTableImage(built, options) {
  configurePayrollFonts()
  return sharp(Buffer.from(drawableText(buildFestiveTableImageSvg(built, options)))).png({ compressionLevel: 9 }).toBuffer()
}

function guestName(user) {
  return [user?.first_name, user?.last_name].filter(Boolean).join(' ') || user?.username || `Telegram ${user?.id || ''}`.trim()
}

function guestLink(user) {
  const name = `<a href="tg://user?id=${Number(user?.id) || 0}">${escapeTelegramHtml(guestName(user))}</a>`
  return user?.username ? `${name} (@${escapeTelegramHtml(user.username)})` : name
}

export function buildFestiveTeamCaption(built, { eventId, tableId, lang, user }) {
  const event = eventOf({ eventId })
  const money = amount => `${formatGroupedNumber(amount)} UZS`
  return [
    `${event.team.emoji} <b>${escapeTelegramHtml(event.team.title)}</b>`,
    `${escapeTelegramHtml(event.team.tableLabel || 'Дастархан')}: ${escapeTelegramHtml(tableTitle(event, tableId, 'ru'))} · ${escapeTelegramHtml(event.copy.ru.guestsUnit(built.guests))}`,
    `Итого по меню: ${money(built.total)} (на гостя ${money(built.perGuest)})`,
    `Гость: ${guestLink(user)}`,
    `Язык гостя: ${String(lang || 'ru').toUpperCase()}`,
    escapeTelegramHtml(event.team.followUp || 'Свяжитесь с гостем, чтобы уточнить дату и время.'),
  ].join('\n')
}

export function buildFestiveContactMessage(message) {
  return [
    '📞 <b>Гость оставил номер для заявки с сайта</b>',
    `Гость: ${guestLink(message.from)}`,
    `Телефон: ${escapeTelegramHtml(message.contact?.phone_number || '')}`,
  ].join('\n')
}

export async function loadTeamChatId(supabase, env = process.env) {
  const { data, error } = await supabase.from('telegram_notification_targets')
    .select('chat_id, is_enabled').eq('target_key', 'team_events').maybeSingle()
  if (error) throw error
  if (data && !data.is_enabled) return ''
  return String(data?.chat_id || env.TELEGRAM_TEAM_CHAT_ID || '').trim()
}

const teamRequestKey = (userId, command) => `${userId}:${eventOf(command).id}:${command.tableId}:${command.guests}`

// True the first time a guest sends this exact table within the window.
export function claimTeamRequest(userId, command, now = Date.now(), seen = recentTeamRequests) {
  for (const [key, time] of seen) if (now - time > TEAM_REPEAT_WINDOW_MS) seen.delete(key)
  const key = teamRequestKey(userId, command)
  if (seen.has(key)) return false
  seen.set(key, now)
  return true
}

export async function handleFestiveStart(supabase, message, command, { fetchImpl = fetch, now = Date.now() } = {}) {
  const event = eventOf(command)
  const copy = festiveCopy(event, command.lang)
  const table = festiveTable(event, command.tableId)
  // The same prices the public menu shows: tourist prices when the owner turned them on for the site.
  const [{ data, error }, prices] = await Promise.all([
    supabase.rpc('get_public_menu_data'),
    supabase.rpc('public_menu_price_settings'),
  ])
  const built = error ? { rows: [] } : buildFestiveTable(event, table, command.guests, festivePublicItems(data?.items, prices?.error ? null : prices?.data))
  if (!built.rows.length) {
    if (error) console.error('[telegram/festive] menu read failed:', error)
    await sendTelegramMessage(message.chat.id, escapeTelegramHtml(copy.bot.unavailable))
    return { sent: false }
  }

  const photos = await loadFestiveDishPhotos(built.rows, fetchImpl)
  const imageOptions = { eventId: event.id, tableId: table.id, photos, now }
  const guestImage = await renderFestiveTableImage(built, { ...imageOptions, lang: command.lang })
  await sendTelegramPhoto(message.chat.id, guestImage, {
    caption: escapeTelegramHtml(copy.bot.caption),
    filename: `zar-kebab-${event.id}.png`,
    replyMarkup: {
      keyboard: [[{ text: copy.bot.sharePhone, request_contact: true }]],
      resize_keyboard: true,
      one_time_keyboard: true,
    },
  })

  if (!claimTeamRequest(message.from.id, command, now)) return { sent: true, team: 'repeat' }
  try {
    const teamChatId = await loadTeamChatId(supabase)
    if (!teamChatId) return { sent: true, team: 'no_target' }
    const teamImage = command.lang === 'ru'
      ? guestImage
      : await renderFestiveTableImage(built, { ...imageOptions, lang: 'ru' })
    await sendTelegramPhoto(teamChatId, teamImage, {
      caption: buildFestiveTeamCaption(built, { eventId: event.id, tableId: table.id, lang: command.lang, user: message.from }),
      filename: `zar-kebab-${event.id}.png`,
    })
    return { sent: true, team: 'sent' }
  } catch (teamError) {
    // The guest already has the table; let them try again so the Team group still hears about it.
    recentTeamRequests.delete(teamRequestKey(message.from.id, command))
    console.error('[telegram/festive] team notification failed:', teamError)
    return { sent: true, team: 'failed' }
  }
}

// The guest pressed "Send my phone number" under the table picture.
export async function handleFestiveContact(supabase, message) {
  const copy = festiveCopy(FESTIVE_EVENTS[0], message.from?.language_code)
  const teamChatId = await loadTeamChatId(supabase)
  if (teamChatId) await sendTelegramMessage(teamChatId, buildFestiveContactMessage(message))
  await callTelegramApi('sendMessage', {
    chat_id: message.chat.id,
    text: copy.bot.thanks,
    reply_markup: { remove_keyboard: true },
  })
}
