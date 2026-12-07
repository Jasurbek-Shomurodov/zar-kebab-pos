import { getBearerToken, json, methodNotAllowed, readJson } from '../telegram/_lib/http.js'
import { getSupabaseAdmin } from '../telegram/_lib/supabaseAdmin.js'
import { isGoogleReviewBotConfigured, runGoogleReviewBot } from './_lib/runReviewBot.js'
import { runGoogleMenuSync } from './_lib/menuSync.js'
import { runGoogleContentAction } from './_lib/googleContent.js'
import { serveTwoGisMenuFeed, serveYandexMenuFeed, serveYandexMenuPhoto } from '../yandex-menu/_lib/yandexFeed.js'
import { createTeamReplyNotifier } from './_lib/teamNotifications.js'
import { googleDigestDate, loadHeldReviewDrafts, saveGoogleDigestPart } from './_lib/dailyDigest.js'

function requireCronSecret(req) {
  const expected = process.env.CRON_SECRET
  if (!expected || getBearerToken(req) !== expected) {
    throw Object.assign(new Error('Unauthorized'), { status: 401 })
  }
}

function requestTask(req) {
  const url = new URL(req.url || '/', 'https://www.zarkebab.uz')
  return String(url.searchParams.get('task') || 'reviews').trim()
}

async function recordPart(supabase, part, result, date) {
  try {
    await saveGoogleDigestPart(supabase, part, result, date)
  } catch (error) {
    console.error(`[google-reviews] could not record ${part} for the daily digest:`, error)
  }
}

export default async function handler(req, res) {
  // Public, no cron secret: Yandex Business fetches /yandex-menu.yml and its /yandex-photos/*.jpg; 2GIS fetches /2gis-menu.csv.
  if (requestTask(req) === 'yandex-feed') return serveYandexMenuFeed(req, res)
  if (requestTask(req) === '2gis-feed') return serveTwoGisMenuFeed(req, res)
  if (requestTask(req) === 'yandex-photo') return serveYandexMenuPhoto(req, res)
  if (!['GET', 'POST'].includes(req.method)) return methodNotAllowed(res, ['GET', 'POST'])
  try {
    requireCronSecret(req)
    const task = requestTask(req)
    // Posts and photos/videos (npm run maps:content): one action per POST, nothing recorded in the digest.
    if (task === 'content') {
      if (req.method !== 'POST') return methodNotAllowed(res, ['POST'])
      const body = req.body && typeof req.body === 'object' ? req.body : await readJson(req)
      return json(res, 200, { ok: true, task, ...await runGoogleContentAction(body) })
    }
    if (!['reviews', 'menu'].includes(task)) return json(res, 400, { ok: false, error: 'Unknown task' })
    if (!isGoogleReviewBotConfigured()) return json(res, 200, { ok: true, task, mode: 'disabled', found: 0 })
    const supabase = getSupabaseAdmin()
    const date = googleDigestDate()
    let result
    let failure = null
    try {
      // Menu sync: today's POS menu changes (prices, names, descriptions, photos) to Google Maps.
      // syncedAt lets npm run maps:menu skip Google when today's run already happened.
      result = task === 'menu'
        ? { ...await runGoogleMenuSync({ supabase }), syncedAt: new Date().toISOString() }
        : await runGoogleReviewBot({ heldDrafts: await loadHeldReviewDrafts(supabase), onPublished: createTeamReplyNotifier(supabase) })
    } catch (error) {
      failure = error
      result = { error: String(error?.message || error).slice(0, 500) }
    }
    await recordPart(supabase, task === 'menu' ? 'menu' : 'reviews', result, date)
    // The day's image is sent by the 08:00 morning run (295), inside the Team album.
    if (failure) throw failure
    return json(res, 200, { ok: true, task, ...result })
  } catch (error) {
    const status = Number(error?.status) || 500
    if (status >= 500) console.error('[google-reviews] run failed:', error)
    return json(res, status, { ok: false, error: error?.message || 'Google review bot failed' })
  }
}
