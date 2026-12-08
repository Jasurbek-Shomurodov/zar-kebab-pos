// Every festive dasturxon page the site has. To add a holiday (Navruz, Eid, ...):
//   1. write its event in src/lib/<holiday>Content.js (see newYearContent.js and festiveTables.js),
//   2. add it to FESTIVE_EVENTS below,
//   3. route it in src/App.jsx with <FestivePage event={...} />, add the vercel.json rewrite,
//      the prerender entry (scripts/prerender-public-seo.mjs) and the sitemap line.
// The Telegram bot, the table picture and the Team request then work for it with no further code.
import { parseFestiveStart } from './festiveTables.js'
import { NEW_YEAR_EVENT } from './newYearContent.js'

export const FESTIVE_EVENTS = [NEW_YEAR_EVENT]

export function findFestiveEvent(eventId) {
  return FESTIVE_EVENTS.find(event => event.id === eventId) || null
}

// The holiday the home page is inviting guests to right now, if any.
export function activeFestiveEvent(now = Date.now()) {
  return FESTIVE_EVENTS.find(event => event.inSeason(now)) || null
}

export function parseFestiveStartCommand(text) {
  return parseFestiveStart(FESTIVE_EVENTS, text)
}
