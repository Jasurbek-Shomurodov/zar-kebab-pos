// Entrance check for the maps menu sync (docs/agent/maps-sync.md): reads where Yandex Maps and 2GIS put
// Zar Kebab's entrance on their public pages and flags any map that is more than MAX_ENTRANCE_DRIFT_M away
// from the real one. Neither map has a write API for this, so a wrong entrance is reported with the fix
// link and a ready-made correction text; the owner (or Claude in Chrome) submits it.

// The real entrance: north side of TC Zarafshan, from Sayilgoh street, then the 2nd floor.
// Yandex shows it at 41.312628, 69.273949 and Google pins the place at 41.312631, 69.273966.
export const VENUE_ENTRANCE = { lat: 41.312628, lon: 69.273949 }
export const ENTRANCE_DESCRIPTION = 'с северной стороны ТЦ Зарафшан, со стороны улицы Сайилгох, затем 2 этаж'
export const MAX_ENTRANCE_DRIFT_M = 10

export const LOCATION_SOURCES = {
  yandex: {
    label: 'Яндекс Карты',
    url: 'https://yandex.uz/maps/org/34684464035/',
    fixUrl: 'https://yandex.ru/sprav/34684464035/p/edit/',
  },
  '2gis': {
    label: '2ГИС',
    url: 'https://2gis.uz/tashkent/firm/70000001117461513',
    // Opens "Нашли ошибку в данных?"; the entrance is the "Вход в здание" section.
    fixUrl: 'https://2gis.uz/tashkent/firm/70000001117461513?feedback',
  },
}

const NUMBER = '(-?\\d+(?:\\.\\d+)?)'

// Metres between two {lat, lon} points (haversine).
export function distanceMeters(a, b) {
  const rad = value => (value * Math.PI) / 180
  const dLat = rad(b.lat - a.lat)
  const dLon = rad(b.lon - a.lon)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2
  return 2 * 6371000 * Math.asin(Math.sqrt(h))
}

// Yandex org page: the first "entrances" entry is the org's own; the org pin is the fallback.
export function parseYandexEntrance(html) {
  const text = String(html)
  const entrance = text.match(new RegExp(`"entrances":\\[\\{"coordinates":\\[${NUMBER},${NUMBER}`))
  if (entrance) return { lon: Number(entrance[1]), lat: Number(entrance[2]), kind: 'entrance' }
  const pin = text.match(new RegExp(`"coordinates":\\[${NUMBER},${NUMBER}`))
  return pin ? { lon: Number(pin[1]), lat: Number(pin[2]), kind: 'pin' } : null
}

// 2GIS firm page: the firm's first entrance POINT; the firm point is the fallback.
export function parseTwoGisEntrance(html) {
  const text = String(html)
  const entrance = text.match(new RegExp(`"entrances":\\[\\{"geometry":\\{[^}]*?"points":\\["POINT\\(${NUMBER} ${NUMBER}\\)`))
  if (entrance) return { lon: Number(entrance[1]), lat: Number(entrance[2]), kind: 'entrance' }
  const point = text.match(new RegExp(`"point":\\{"lat":${NUMBER},"lon":${NUMBER}`))
  return point ? { lat: Number(point[1]), lon: Number(point[2]), kind: 'pin' } : null
}

const PARSERS = { yandex: parseYandexEntrance, '2gis': parseTwoGisEntrance }

// Russian text for the map's "report an error" form.
export function correctionText(found, reference = VENUE_ENTRANCE) {
  const distance = Math.round(distanceMeters(found, reference))
  return [
    `Вход в ресторан Zarkebab указан неверно (примерно в ${distance} м от настоящего).`,
    `Настоящий вход ${ENTRANCE_DESCRIPTION}.`,
    `Координаты входа: ${reference.lat.toFixed(5)}, ${reference.lon.toFixed(5)}. Так же вход отмечен на Яндекс Картах и Google Maps.`,
  ].join(' ')
}

// One map's verdict: ok, wrong (with distance and fix) or unchecked (page unreachable or changed).
export function entranceVerdict(provider, found, { reference = VENUE_ENTRANCE, maxDrift = MAX_ENTRANCE_DRIFT_M } = {}) {
  const source = LOCATION_SOURCES[provider]
  if (!found) return { provider, label: source.label, status: 'unchecked', note: `${source.label}: вход не проверен` }
  const distance = Math.round(distanceMeters(found, reference))
  if (distance <= maxDrift) return { provider, label: source.label, status: 'ok', distance, found, note: '' }
  return {
    provider, label: source.label, status: 'wrong', distance, found, fixUrl: source.fixUrl, correction: correctionText(found, reference),
    note: `⚠️ ${source.label}: вход отмечен в ${distance} м от настоящего, нужна правка`,
  }
}

async function fetchPage(url, fetchImpl = fetch) {
  const response = await fetchImpl(url, { headers: { 'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'ru' } })
  if (!response.ok) throw new Error(`${url} answered ${response.status}`)
  return response.text()
}

export async function checkEntrances(providers, { fetchImpl = fetch } = {}) {
  const results = []
  for (const provider of providers.filter(key => LOCATION_SOURCES[key])) {
    let found = null
    try {
      found = PARSERS[provider](await fetchPage(LOCATION_SOURCES[provider].url, fetchImpl))
    } catch {
      found = null
    }
    results.push(entranceVerdict(provider, found))
  }
  return results
}

export function formatEntranceReport(results) {
  const lines = ['\nEntrance check:']
  for (const result of results) {
    if (result.status === 'ok') lines.push(`  ${result.label}: OK (${result.distance} m from the real entrance).`)
    else if (result.status === 'unchecked') lines.push(`  ${result.label}: could not read the page; not checked.`)
    else {
      lines.push(`  ${result.label}: WRONG, ${result.distance} m from the real entrance (${result.found.lat}, ${result.found.lon}).`)
      lines.push(`    Fix: ${result.fixUrl}`)
      lines.push(`    Text: ${result.correction}`)
    }
  }
  return lines.join('\n')
}
