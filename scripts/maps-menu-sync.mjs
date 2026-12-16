#!/usr/bin/env node
// Maps menu sync: one command keeps the POS menu on every map (docs/agent/maps-sync.md).
//   Google Maps  API: the 04:20 cron publishes it; this run triggers it only if today's run is missing.
//   Yandex Maps  file: builds deliverables/yandex-menu-regular.yml for the cabinet upload (no write API).
//   2GIS         link: 2GIS refetches /2gis-menu.csv daily; this run builds deliverables/2gis-menu.csv to check it.
//   TripAdvisor  file: builds deliverables/tripadvisor-menu.pdf (English, tourist prices; from Supabase, since the
//                live feed is Russian) and its JSON baseline for the cabinet's Upload menu (no write API).
// deliverables/maps-sync-state.json remembers when each map was last updated and with which menu, so a
// map already up to date is skipped (--force redoes it). Add a map to PROVIDER_INFO and FILE_MAPS.
//
//   npm run maps:menu                   all maps (npm run yandex:menu is the same command)
//   --provider=google|yandex|2gis|tripadvisor|all   which maps (default all); comma lists work: --provider=yandex,2gis
//   --force                             update even maps the state file says are up to date
//   --from-db                           build from Supabase with this checkout's feed code (.env.local service key)
//   --dry-run                           report the diff only, write nothing
//   --out=path                          write the Yandex file somewhere else
//   --uploaded                          after the cabinet upload: send the change report to the Team group
//   --note="text"                       extra line for the report image (Yandex/2GIS review replies, profile); repeatable
// The report also carries today's Google review replies (google_business_daily_digests.reviews).
//   --image=path                        also save the report PNG (preview it before sending)
//   --text                              send the old text report instead of the PNG
//   --skip-location                     skip the entrance check (scripts/maps-location.mjs)
//   --no-team                           with --uploaded: record the state but send no image (the daily task sends one all-maps report)
//
// Run in a terminal, the script waits for the upload and then sends the report itself (Ctrl+C skips it).
// The baselines are the committed deliverables files: commit them after each upload.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { fileURLToPath } from 'node:url'
import {
  TRIPADVISOR_MENU_NAME, TRIPADVISOR_MENU_URL, buildTripAdvisorMenu, buildTripAdvisorMenuPdf, tripAdvisorMenuJson, tripAdvisorOfferCount,
  tripAdvisorOffers,
} from '../api/_lib/tripAdvisorMenu.js'
import { buildTwoGisMenuCsv, parseTwoGisCsv } from '../api/_lib/twoGisMenu.js'
import { checkEntrances, formatEntranceReport } from './maps-location.mjs'

export const FEED_URL = 'https://www.zarkebab.uz/yandex-menu.yml'
export const CABINET_URL = 'https://yandex.ru/sprav/34684464035/p/edit/price-lists/'
export const DEFAULT_OUT = 'deliverables/yandex-menu-regular.yml'
export const TWO_GIS_OUT = 'deliverables/2gis-menu.csv'
export const TWO_GIS_FEED_URL = 'https://www.zarkebab.uz/2gis-menu.csv'
export const TWO_GIS_CABINET_URL = 'https://account.2gis.com/'
export const TRIPADVISOR_OUT = 'deliverables/tripadvisor-menu.json'
export const TRIPADVISOR_PDF = 'deliverables/tripadvisor-menu.pdf'
export const STATE_FILE = 'deliverables/maps-sync-state.json'
// Every map this command keeps in sync. mode: api (we publish), upload (cabinet file), link (map fetches our URL).
export const PROVIDER_INFO = {
  google: { label: 'Google Maps', mode: 'api' },
  yandex: { label: 'Яндекс Карты', mode: 'upload' },
  '2gis': { label: '2ГИС', mode: 'link' },
  tripadvisor: { label: 'TripAdvisor', mode: 'upload' },
}
export const PROVIDERS = Object.keys(PROVIDER_INFO)
export const PROVIDER_LABELS = Object.fromEntries(PROVIDERS.map(key => [key, PROVIDER_INFO[key].label]))
// Yandex warns on longer descriptions; the cut keeps the ellipsis inside the limit.
export const MAX_DESCRIPTION = 250

const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" }

export function decodeXml(value) {
  return String(value).replace(/&(amp|lt|gt|quot|apos);/g, entity => ENTITIES[entity])
}

export function encodeXml(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

// Offer id, decoded name and price for every <offer> in a YML price list.
export function parseOffers(yml) {
  const offers = []
  for (const match of String(yml).matchAll(/<offer id="([^"]*)">([\s\S]*?)<\/offer>/g)) {
    const body = match[2]
    offers.push({
      id: decodeXml(match[1]),
      name: decodeXml(body.match(/<name>([\s\S]*?)<\/name>/)?.[1] || ''),
      price: Number(body.match(/<price>([\s\S]*?)<\/price>/)?.[1]) || 0,
    })
  }
  return offers
}

// Offers keyed by id: ids are POS item (and variant) ids, so a renamed dish is one change, not two.
export function diffOffers(previous, next) {
  const before = new Map(previous.map(offer => [offer.id, offer]))
  const after = new Map(next.map(offer => [offer.id, offer]))
  const added = next.filter(offer => !before.has(offer.id))
  const removed = previous.filter(offer => !after.has(offer.id))
  const repriced = []
  const renamed = []
  for (const offer of next) {
    const old = before.get(offer.id)
    if (!old) continue
    if (old.price !== offer.price) repriced.push({ id: offer.id, name: offer.name, from: old.price, to: offer.price })
    if (old.name !== offer.name) renamed.push({ id: offer.id, from: old.name, to: offer.name })
  }
  return { added, removed, repriced, renamed }
}

export function trimText(text, max = MAX_DESCRIPTION) {
  const chars = [...text]
  if (chars.length <= max) return text
  const cut = chars.slice(0, max - 1).join('')
  const space = cut.lastIndexOf(' ')
  const base = space > max / 2 ? cut.slice(0, space) : cut
  return `${base.replace(/[\s,.;:—–-]+$/u, '')}…`
}

// Shortens over-long descriptions at a word boundary; lengths count the decoded text Yandex shows.
export function trimDescriptions(yml, max = MAX_DESCRIPTION) {
  let trimmed = 0
  const output = String(yml).replace(/<description>([\s\S]*?)<\/description>/g, (whole, raw) => {
    const text = decodeXml(raw)
    const short = trimText(text, max)
    if (short === text) return whole
    trimmed += 1
    return `<description>${encodeXml(short)}</description>`
  })
  return { yml: output, trimmed }
}

export function formatPrice(value) {
  return `${Math.round(value).toLocaleString('ru-RU').replace(/ /g, ' ')} сум`
}

export function formatReport(diff) {
  const lines = []
  const section = (title, rows) => {
    if (!rows.length) return
    lines.push(`${title} (${rows.length}):`, ...rows.map(row => `  ${row}`))
  }
  section('Added', diff.added.map(offer => `+ ${offer.name} — ${formatPrice(offer.price)}`))
  section('Removed', diff.removed.map(offer => `- ${offer.name} — ${formatPrice(offer.price)}`))
  section('Repriced', diff.repriced.map(row => `~ ${row.name}: ${formatPrice(row.from)} → ${formatPrice(row.to)}`))
  section('Renamed', diff.renamed.map(row => `~ ${row.from} → ${row.to}`))
  return lines.length ? lines.join('\n') : 'No menu changes since the last upload.'
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[char]))
}

// Russian Team-group message sent once the upload is live in the Yandex cabinet.
export function buildTeamMessage(diff, offers, { limit = 4000 } = {}) {
  const lines = [
    '🗺 <b>Меню Zar Kebab обновлено в Яндекс Картах</b>',
    `Позиций в прайс-листе: ${offers}`,
  ]
  const section = (title, rows) => {
    if (!rows.length) return
    lines.push('', `<b>${title} (${rows.length}):</b>`, ...rows.map(escapeHtml))
  }
  section('Добавлено', diff.added.map(offer => `➕ ${offer.name} — ${formatPrice(offer.price)}`))
  section('Удалено', diff.removed.map(offer => `➖ ${offer.name} — ${formatPrice(offer.price)}`))
  section('Новая цена', diff.repriced.map(row => `💰 ${row.name}: ${formatPrice(row.from)} → ${formatPrice(row.to)}`))
  section('Новое название', diff.renamed.map(row => `✏️ ${row.from} → ${row.to}`))
  if (lines.length === 2) lines.push('', 'Изменений в меню нет.')
  const text = lines.join('\n')
  if (text.length <= limit) return text
  // Telegram caps a message at 4096 characters; cut at a line and say so.
  const cut = text.slice(0, limit - 40)
  return `${cut.slice(0, cut.lastIndexOf('\n'))}\n…и ещё изменения (полный список в файле)`
}

export function hasChanges(diff) {
  return Object.values(diff).some(rows => rows.length > 0)
}

function loadEnvFile(path) {
  if (!existsSync(path)) return
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq === -1) continue
    const key = trimmed.slice(0, eq).trim()
    let value = trimmed.slice(eq + 1).trim()
    if (/^(["']).*\1$/.test(value)) value = value.slice(1, -1)
    if (!process.env[key]) process.env[key] = value
  }
}

async function fetchLiveFeed() {
  let response
  try {
    response = await fetch(FEED_URL, { headers: { 'Cache-Control': 'no-cache' } })
  } catch (error) {
    throw new Error(`could not reach ${FEED_URL} (${error.cause?.code || error.message}); check the network or use --from-db`)
  }
  if (!response.ok) throw new Error(`${FEED_URL} answered ${response.status}`)
  return response.text()
}

export function loadEnv() {
  loadEnvFile(resolve(process.cwd(), '.env.local'))
  loadEnvFile(resolve(process.cwd(), '.env'))
}

async function buildFromDb() {
  loadEnv()
  const { getSupabaseAdmin } = await import('../api/telegram/_lib/supabaseAdmin.js')
  const { loadPosMenu } = await import('../api/_lib/posMenu.js')
  const { buildYandexMenuYml } = await import('../api/yandex-menu/_lib/yandexFeed.js')
  const { categories, items } = await loadPosMenu(getSupabaseAdmin())
  return buildYandexMenuYml(categories, items).yml
}

// Business date in Tashkent, YYYY-MM-DD.
export function tashkentDate(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

// Short caption under the report PNG; the image carries the full list.
export function buildTeamCaption(diff, maps) {
  const counts = [
    diff.removed.length && `удалено ${diff.removed.length}`,
    diff.added.length && `добавлено ${diff.added.length}`,
    diff.repriced.length && `новая цена ${diff.repriced.length}`,
    diff.renamed.length && `новое название ${diff.renamed.length}`,
  ].filter(Boolean)
  const list = (Array.isArray(maps) ? maps : [{ label: PROVIDER_LABELS.yandex, offers: maps }])
  const totals = list.map(map => `${map.label}: ${map.offers}${map.status ? ` (${map.status})` : ''}`).join('\n')
  return `🗺 <b>Карты: меню Zar Kebab</b>\n${totals}\n${counts.length ? counts.join(', ') : 'Изменений в меню нет'}`
}

// Menu fingerprint for the state file; the YML catalog date changes on every build, so it is ignored.
export function contentHash(text) {
  return createHash('sha1').update(String(text).replace(/<yml_catalog date="[^"]*">/, '<yml_catalog>')).digest('hex').slice(0, 16)
}

// "сегодня в 04:20" or "26 ноября в 09:15", Tashkent time.
export function formatSyncedAt(iso, now = new Date()) {
  if (!iso) return ''
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return ''
  const time = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Asia/Tashkent', hour: '2-digit', minute: '2-digit' }).format(at)
  if (tashkentDate(at) === tashkentDate(now)) return `сегодня в ${time}`
  const day = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Asia/Tashkent', day: 'numeric', month: 'long' }).format(at)
  return `${day} в ${time}`
}

// A map needs no new upload when the state file holds this exact menu for it.
export function isUpToDate(entry, hash) {
  return Boolean(entry?.syncedAt && entry.hash && entry.hash === hash)
}

export function recordSync(state, provider, { hash, offers, at = new Date().toISOString() }) {
  return { ...state, [provider]: { syncedAt: at, hash, offers } }
}

// Google's 04:20 cron writes its result to google_business_daily_digests.menu for the Tashkent day.
export function googleStatusFromDigest(row) {
  const menu = row?.menu
  if (!menu || menu.error || !['published', 'unchanged'].includes(menu.mode)) {
    return { synced: false, error: menu?.error || '', offers: Number(menu?.items) || 0 }
  }
  return { synced: true, mode: menu.mode, syncedAt: menu.syncedAt || row.updated_at || '', offers: Number(menu.items) || 0 }
}

// Google review replies from the same digest row (the 04:10 cron answers them): one line for the report.
export function googleReviewsNote(reviews) {
  const results = Array.isArray(reviews?.results) ? reviews.results : []
  if (!reviews || reviews.error) return reviews?.error ? 'Google: ответы на отзывы не отправлены (ошибка)' : ''
  const count = status => results.filter(result => result.status === status).length
  const parts = [`ответили на ${count('published')}`]
  if (count('awaiting_approval')) parts.push(`${count('awaiting_approval')} ждут ответа владельца`)
  if (count('failed') || count('deferred')) parts.push(`${count('failed') + count('deferred')} отложено`)
  return results.length ? `Google отзывы: ${parts.join(', ')}` : 'Google отзывы: новых нет'
}

// 2GIS CSV rows as the {id, name, price} offers the diff works with.
export function twoGisOffers(csv) {
  return parseTwoGisCsv(csv).map(row => ({ id: row.id, name: row.name, price: Number(row.price) || 0 }))
}

async function renderReportImage(report) {
  const { renderMapsSyncImage } = await import('../api/telegram/_lib/mapsMenuSyncImage.js')
  return renderMapsSyncImage({ ...report, date: tashkentDate() })
}

// Same Team group as the Google Maps menu sync (telegram_notification_targets.team_events, env fallback).
// Sends one PNG with a short caption; falls back to the text report if the image cannot be rendered.
// report: { diff, maps: [{ label, offers, previous }], notes }
async function sendTeamReport(report, { text = false } = {}) {
  loadEnv()
  const { getSupabaseAdmin } = await import('../api/telegram/_lib/supabaseAdmin.js')
  const { loadGoogleTeamTarget } = await import('../api/google-reviews/_lib/teamNotifications.js')
  const { sendTelegramMessage, sendTelegramPhoto } = await import('../api/telegram/_lib/telegram.js')
  const chatId = await loadGoogleTeamTarget(getSupabaseAdmin())
  if (!chatId) {
    console.log('Team group target is disabled or missing; nothing sent.')
    return
  }
  let image = null
  if (!text) {
    try {
      image = await renderReportImage(report)
    } catch (error) {
      console.log(`Could not render the report image (${error.message}); sending text instead.`)
    }
  }
  const response = image
    ? await sendTelegramPhoto(chatId, image, { caption: buildTeamCaption(report.diff, report.maps), filename: `maps-menu-${tashkentDate()}.png` })
    : await sendTelegramMessage(chatId, buildTeamMessage(report.diff, report.maps[0]?.offers ?? 0))
  console.log(`Sent the ${image ? 'image' : 'text'} report to the Team group (message ${response?.result?.message_id ?? '?'}).`)
}

async function saveReportImage(path, report) {
  writeFileSync(path, await renderReportImage(report))
  console.log(`Saved the report image to ${path}.`)
}

// The committed file is what the map had before this upload.
function committedUpload(path = DEFAULT_OUT) {
  try {
    return execFileSync('git', ['show', `HEAD:${path}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  } catch {
    return ''
  }
}

async function waitForUpload() {
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  try {
    await rl.question('\nPress Enter once the uploads are live to notify the Team group (Ctrl+C to skip)… ')
    return true
  } catch {
    return false
  } finally {
    rl.close()
  }
}

// xmllint ships with macOS; elsewhere a missing binary only skips the check.
function validateXml(path) {
  try {
    execFileSync('xmllint', ['--noout', path], { stdio: ['ignore', 'ignore', 'pipe'] })
    return 'valid'
  } catch (error) {
    if (error.code === 'ENOENT') return 'skipped (xmllint not installed)'
    throw new Error(`xmllint rejected ${path}:\n${error.stderr?.toString() || error.message}`)
  }
}

export function parseArgs(argv) {
  const args = {
    fromDb: false, dryRun: false, uploaded: false, force: false, out: DEFAULT_OUT,
    notes: [], image: '', text: false, skipLocation: false, noTeam: false, providers: [...PROVIDERS],
  }
  for (const arg of argv) {
    if (arg === '--from-db') args.fromDb = true
    else if (arg === '--uploaded') args.uploaded = true
    else if (arg === '--dry-run') args.dryRun = true
    else if (arg === '--force') args.force = true
    else if (arg === '--text') args.text = true
    else if (arg === '--skip-location') args.skipLocation = true
    else if (arg === '--no-team') args.noTeam = true
    else if (arg.startsWith('--out=')) args.out = arg.slice('--out='.length)
    else if (arg.startsWith('--note=')) args.notes.push(arg.slice('--note='.length).trim())
    else if (arg.startsWith('--image=')) args.image = arg.slice('--image='.length)
    else if (arg.startsWith('--provider=')) {
      const values = arg.slice('--provider='.length).toLowerCase().split(',').map(value => value.trim()).filter(Boolean)
      for (const value of values) {
        if (value !== 'all' && !PROVIDERS.includes(value)) throw new Error(`Unknown provider ${value} (${PROVIDERS.join(', ')} or all)`)
      }
      args.providers = values.includes('all') ? [...PROVIDERS] : PROVIDERS.filter(key => values.includes(key))
    } else throw new Error(`Unknown option ${arg}`)
  }
  return args
}

function readIfExists(path) {
  return existsSync(path) ? readFileSync(path, 'utf8') : ''
}

export function loadState(path = resolve(process.cwd(), STATE_FILE)) {
  try {
    return JSON.parse(readIfExists(path) || '{}')
  } catch {
    return {}
  }
}

function saveState(state) {
  writeFileSync(resolve(process.cwd(), STATE_FILE), `${JSON.stringify(state, null, 2)}\n`)
}

// Maps fed a file: its committed baseline (what the map got last time) and how to read offers from it.
export const FILE_MAPS = {
  yandex: { path: DEFAULT_OUT, parse: parseOffers },
  '2gis': { path: TWO_GIS_OUT, parse: twoGisOffers },
  tripadvisor: { path: TRIPADVISOR_OUT, parse: tripAdvisorOffers },
}

// One file-based map's offers now and at the last committed upload.
function providerState(provider, current, outPath) {
  const { path, parse } = FILE_MAPS[provider]
  const previous = parse(committedUpload(path) || readIfExists(provider === 'yandex' ? outPath : resolve(process.cwd(), path)))
  const offers = parse(current)
  return {
    provider, label: PROVIDER_LABELS[provider], offers: offers.length, previous: previous.length,
    diff: diffOffers(previous, offers), hash: contentHash(current),
  }
}

// The image lists the Yandex diff (the full menu); 2GIS differs only by the categories it forbids.
export function buildReport(states, notes = []) {
  const main = states.find(state => state.provider === 'yandex') || states.find(state => state.diff) || states[0]
  const empty = { added: [], removed: [], repriced: [], renamed: [] }
  return {
    diff: main?.diff || empty,
    maps: states.map(({ label, offers, previous, status }) => ({ label, offers, previous: previous ?? offers, status: status || '' })),
    notes,
  }
}

// TripAdvisor gets English names, which only the POS holds (the live feed is Russian), so it always reads Supabase.
async function buildTripAdvisorFromDb() {
  const { loadPosMenu } = await import('../api/_lib/posMenu.js')
  const { categories, items } = await loadPosMenu(await adminSupabase())
  const menu = buildTripAdvisorMenu(categories, items)
  // An upload replaces the published menu once approved, so an empty one is never written.
  if (!tripAdvisorOfferCount(menu)) throw new Error('the TripAdvisor menu has no dishes; refusing to write it')
  return tripAdvisorMenuJson(menu)
}

export function tripAdvisorUploadSteps(pdfPath = resolve(process.cwd(), TRIPADVISOR_PDF)) {
  return [
    `Upload it in Chrome: ${TRIPADVISOR_MENU_URL}`,
    '  1. Upload menu (AI-powered).',
    `  2. Menu name: ${TRIPADVISOR_MENU_NAME}`,
    `  3. Choose the PDF: ${pdfPath}`,
    '  4. Review the draft TripAdvisor builds (names, prices, sections).',
    '  5. Publish (an unreviewed draft publishes itself after 14 days).',
  ].join('\n')
}

async function adminSupabase() {
  loadEnv()
  const { getSupabaseAdmin } = await import('../api/telegram/_lib/supabaseAdmin.js')
  return getSupabaseAdmin()
}

async function loadGoogleStatus() {
  const supabase = await adminSupabase()
  const { googleDigestDate } = await import('../api/google-reviews/_lib/dailyDigest.js')
  const { data, error } = await supabase.from('google_business_daily_digests')
    .select('digest_date, menu, reviews, updated_at').eq('digest_date', googleDigestDate()).maybeSingle()
  if (error) throw error
  return { ...googleStatusFromDigest(data), reviewsNote: googleReviewsNote(data?.reviews) }
}

// Google publishes from the server (it holds the Google credentials): ask it to run now.
// Google publishes from this Mac with the GOOGLE_BUSINESS_* keys in .env.local (no cron since 306), and the
// result is recorded in today's digest row exactly as the server run did, so the next run skips Google.
async function triggerGoogleSync() {
  const supabase = await adminSupabase()
  const { runGoogleMenuSync } = await import('../api/google-reviews/_lib/menuSync.js')
  const { saveGoogleDigestPart } = await import('../api/google-reviews/_lib/dailyDigest.js')
  let result
  try {
    result = { ...await runGoogleMenuSync({ supabase }), syncedAt: new Date().toISOString() }
  } catch (error) {
    await saveGoogleDigestPart(supabase, 'menu', { error: String(error?.message || error).slice(0, 500) }).catch(() => {})
    throw error
  }
  await saveGoogleDigestPart(supabase, 'menu', result)
  return result
}

async function syncGoogle(args, state) {
  const label = PROVIDER_LABELS.google
  let status
  try {
    status = await loadGoogleStatus()
  } catch (error) {
    console.log(`\n${label}: could not read today's run (${error.message}).`)
    return { provider: 'google', label, offers: state.google?.offers || 0, status: 'не проверено' }
  }
  if (status.synced && !args.force) {
    console.log(`\n${label}: already updated ${formatSyncedAt(status.syncedAt)} (${status.mode}); skipped.`)
    return { provider: 'google', label, offers: status.offers, status: `обновлено ${formatSyncedAt(status.syncedAt)}`, syncedAt: status.syncedAt, reviewsNote: status.reviewsNote }
  }
  if (args.dryRun) {
    console.log(`\n${label}: not updated today${status.error ? ` (last error: ${status.error})` : ''}; a real run would trigger it.`)
    return { provider: 'google', label, offers: status.offers, status: 'не обновлено сегодня', reviewsNote: status.reviewsNote }
  }
  try {
    const result = await triggerGoogleSync()
    const at = result.syncedAt || new Date().toISOString()
    console.log(`\n${label}: ${result.mode || 'done'}, ${result.items ?? '?'} items.`)
    return { provider: 'google', label, offers: Number(result.items) || 0, status: `обновлено ${formatSyncedAt(at)}`, syncedAt: at, reviewsNote: status.reviewsNote }
  } catch (error) {
    console.log(`\n${label}: update failed (${error.message}).`)
    return { provider: 'google', label, offers: status.offers, status: 'ошибка обновления', reviewsNote: status.reviewsNote }
  }
}

// Flags a map whose entrance drifted from the real one; the warning also goes on the Team report.
async function entranceNotes(args) {
  if (args.skipLocation) return []
  const results = await checkEntrances(args.providers)
  if (!results.length) return []
  console.log(formatEntranceReport(results))
  return results.filter(result => result.status === 'wrong').map(result => result.note)
}

// Review lines the maps themselves report (Google today); Yandex and 2GIS replies come in as --note.
function reviewNotes(states) {
  const notes = states.map(state => state.reviewsNote).filter(Boolean)
  for (const note of notes) console.log(`\n${note}.`)
  return notes
}

function fileStatus(entry, upToDate) {
  if (upToDate) return `без изменений с ${formatSyncedAt(entry.syncedAt)}`
  return 'ждёт обновления'
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const outPath = resolve(process.cwd(), args.out)
  const twoGisPath = resolve(process.cwd(), TWO_GIS_OUT)
  const wants = provider => args.providers.includes(provider)
  let state = loadState()

  if (args.uploaded) {
    const states = []
    if (wants('google')) {
      const google = await loadGoogleStatus().catch(() => ({ synced: false, offers: state.google?.offers || 0 }))
      if (google.synced) state = recordSync(state, 'google', { hash: 'api', offers: google.offers, at: google.syncedAt })
      states.push({ provider: 'google', label: PROVIDER_LABELS.google, offers: google.offers, status: google.synced ? `обновлено ${formatSyncedAt(google.syncedAt)}` : 'не обновлено сегодня', reviewsNote: google.reviewsNote })
    }
    for (const [provider, path, file] of [['yandex', outPath, args.out], ['2gis', twoGisPath, TWO_GIS_OUT], ['tripadvisor', resolve(process.cwd(), TRIPADVISOR_OUT), TRIPADVISOR_OUT]]) {
      if (!wants(provider)) continue
      if (!existsSync(path)) throw new Error(`${file} does not exist; run npm run maps:menu first.`)
      const current = providerState(provider, readFileSync(path, 'utf8'), outPath)
      const already = isUpToDate(state[provider], current.hash)
      if (!already) state = recordSync(state, provider, { hash: current.hash, offers: current.offers })
      states.push({ ...current, status: already ? fileStatus(state[provider], true) : `обновлено ${formatSyncedAt(state[provider].syncedAt)}` })
    }
    saveState(state)
    const report = buildReport(states, [...reviewNotes(states), ...args.notes, ...await entranceNotes(args)])
    console.log(formatReport(report.diff))
    if (args.image) await saveReportImage(resolve(process.cwd(), args.image), report)
    if (args.noTeam) console.log('--no-team: the menu-diff image was not sent (the daily task sends one all-maps report).')
    else await sendTeamReport(report, { text: args.text })
    console.log(`Commit ${STATE_FILE} and the deliverables files so the next run compares against them.`)
    return
  }

  const states = []
  if (wants('google')) {
    const google = await syncGoogle(args, state)
    if (google.syncedAt) state = recordSync(state, 'google', { hash: 'api', offers: google.offers, at: google.syncedAt })
    states.push(google)
  }

  const fileMaps = ['yandex', '2gis'].filter(wants)
  const pending = []
  const contents = {}
  let trimmed = 0
  if (fileMaps.length) {
    console.log(args.fromDb ? '\nBuilding the price lists from Supabase…' : `\nDownloading ${FEED_URL}…`)
    const source = args.fromDb ? await buildFromDb() : await fetchLiveFeed()
    const { yml, trimmed: cut } = trimDescriptions(source)
    trimmed = cut
    // Each upload replaces the whole list on the map, so an empty file would wipe the menu.
    if (!parseOffers(yml).length) throw new Error('The price list has no offers; refusing to write it.')
    const { csv, offers: twoGisCount } = buildTwoGisMenuCsv(source)
    if (wants('2gis') && !twoGisCount) throw new Error('The 2GIS price list has no offers; refusing to write it.')
    Object.assign(contents, { yandex: yml, '2gis': csv })
  }
  if (wants('tripadvisor')) {
    try {
      contents.tripadvisor = await buildTripAdvisorFromDb()
      fileMaps.push('tripadvisor')
    } catch (error) {
      console.log(`\n${PROVIDER_LABELS.tripadvisor}: could not build the menu (${error.message}); skipped.`)
      states.push({ provider: 'tripadvisor', label: PROVIDER_LABELS.tripadvisor, offers: state.tripadvisor?.offers || 0, status: 'ошибка сборки' })
    }
  }
  if (fileMaps.length) {
    for (const provider of fileMaps) {
      const current = providerState(provider, contents[provider], outPath)
      const upToDate = !args.force && isUpToDate(state[provider], current.hash)
      const extra = provider === 'yandex' ? `; ${trimmed} description(s) trimmed to ${MAX_DESCRIPTION} characters` : ''
      console.log(`\n${current.label}: ${current.offers} offers (last upload: ${current.previous})${extra}.`)
      if (upToDate) console.log(`  Already up to date since ${formatSyncedAt(state[provider].syncedAt)}; nothing to upload.`)
      else console.log(formatReport(current.diff))
      states.push({ ...current, status: fileStatus(state[provider], upToDate) })
      if (!upToDate) pending.push({ provider, contents: contents[provider] })
    }
  }
  const notes = [...reviewNotes(states), ...args.notes, ...await entranceNotes(args)]
  const report = buildReport(states, notes)

  if (args.image) await saveReportImage(resolve(process.cwd(), args.image), report)
  if (args.dryRun) {
    console.log('\nDry run: nothing written.')
    return
  }
  saveState(state)
  for (const { provider, contents } of pending) {
    if (provider === 'yandex') {
      writeFileSync(outPath, contents)
      console.log(`\nWrote ${args.out} — XML ${validateXml(outPath)}.`)
      console.log(`Upload it in Chrome: ${CABINET_URL}`)
      console.log('  Загрузить XLS/YML → choose the file → wait for "Прайс-лист успешно загружен, список товаров обновлен".')
    } else if (provider === '2gis') {
      writeFileSync(twoGisPath, contents)
      console.log(`\nWrote ${TWO_GIS_OUT}. 2GIS refetches ${TWO_GIS_FEED_URL} by itself (up to a day); no upload needed.`)
    } else {
      const menu = JSON.parse(contents)
      writeFileSync(resolve(process.cwd(), TRIPADVISOR_OUT), contents)
      writeFileSync(resolve(process.cwd(), TRIPADVISOR_PDF), await buildTripAdvisorMenuPdf(menu))
      console.log(`\nWrote ${TRIPADVISOR_PDF} (${tripAdvisorOfferCount(menu)} dishes) and its baseline ${TRIPADVISOR_OUT}.`)
      console.log(tripAdvisorUploadSteps())
    }
  }
  if (!pending.length) {
    console.log('\nEvery map is up to date; nothing to upload.')
    return
  }
  if (process.stdin.isTTY && await waitForUpload()) {
    for (const { provider, contents } of pending) state = recordSync(state, provider, { hash: contentHash(contents), offers: states.find(item => item.provider === provider).offers })
    saveState(state)
    await sendTeamReport(buildReport(states.map(item => (pending.some(p => p.provider === item.provider) ? { ...item, status: `обновлено ${formatSyncedAt(new Date().toISOString())}` } : item)), notes), { text: args.text })
  } else {
    const only = args.providers.length < PROVIDERS.length ? ` --provider=${args.providers.join(',')}` : ''
    console.log(`\nAfter the uploads, run: npm run maps:menu -- --uploaded${only}`)
  }
  console.log(`Then commit ${STATE_FILE} and the deliverables files so the next run compares against them.`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(`\nMaps menu sync failed: ${error.message}`)
    process.exitCode = 1
  })
}
