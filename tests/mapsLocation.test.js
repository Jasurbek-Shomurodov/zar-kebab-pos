import test from 'node:test'
import assert from 'node:assert/strict'
import {
  VENUE_ENTRANCE, MAX_ENTRANCE_DRIFT_M, checkEntrances, correctionText, distanceMeters, entranceVerdict,
  formatEntranceReport, parseTwoGisEntrance, parseYandexEntrance,
} from '../scripts/maps-location.mjs'
import { parseArgs } from '../scripts/maps-menu-sync.mjs'

// Trimmed from the live pages on 2026-12-03: 2GIS had the entrance inside the TC courtyard.
const TWO_GIS_WRONG = '"entrances":[{"geometry":{"normals":["LINESTRING(68.309696 41.577889,69.273834 41.31249)"],"points":["POINT(69.27383430383034 41.31248973372118)"],"vectors":["LINESTRING(69.273722 41.312521,69.273834 41.31249)"]},"id":"70030076505878188"}],"point":{"lat":41.312487,"lon":69.273846}'
const YANDEX_OK = '"coordinates":[69.273939,41.312592],"entrances":[{"coordinates":[69.27394943,41.31262805]}]'

test('distanceMeters measures metres between two points', () => {
  assert.equal(distanceMeters(VENUE_ENTRANCE, VENUE_ENTRANCE), 0)
  const d = distanceMeters({ lat: 41.312628, lon: 69.273949 }, { lat: 41.3126312, lon: 69.2739664 })
  assert.ok(d > 0.5 && d < 3, `Google pin is ~1.5 m from the Yandex entrance, got ${d}`)
})

test('parsers read the entrance and fall back to the pin', () => {
  assert.deepEqual(parseYandexEntrance(YANDEX_OK), { lon: 69.27394943, lat: 41.31262805, kind: 'entrance' })
  assert.deepEqual(parseYandexEntrance('"coordinates":[69.1,41.2]'), { lon: 69.1, lat: 41.2, kind: 'pin' })
  assert.deepEqual(parseTwoGisEntrance(TWO_GIS_WRONG), { lon: 69.27383430383034, lat: 41.31248973372118, kind: 'entrance' })
  assert.deepEqual(parseTwoGisEntrance('"point":{"lat":41.3,"lon":69.2}'), { lat: 41.3, lon: 69.2, kind: 'pin' })
  assert.equal(parseTwoGisEntrance('<html>captcha</html>'), null)
  assert.equal(parseYandexEntrance(''), null)
})

test('entranceVerdict flags the 2GIS courtyard entrance and passes Yandex', () => {
  const wrong = entranceVerdict('2gis', parseTwoGisEntrance(TWO_GIS_WRONG))
  assert.equal(wrong.status, 'wrong')
  assert.ok(wrong.distance > MAX_ENTRANCE_DRIFT_M)
  assert.match(wrong.fixUrl, /2gis\.uz\/tashkent\/firm\/70000001117461513\?feedback/)
  assert.match(wrong.note, /2ГИС: вход отмечен в \d+ м/)
  assert.match(wrong.correction, /Сайилгох/)
  assert.equal(entranceVerdict('yandex', parseYandexEntrance(YANDEX_OK)).status, 'ok')
  assert.equal(entranceVerdict('yandex', null).status, 'unchecked')
})

test('correctionText names the real entrance and its coordinates', () => {
  const text = correctionText({ lat: 41.31249, lon: 69.27383 })
  assert.match(text, /Zarkebab/)
  assert.match(text, /41\.31263, 69\.27395/)
})

test('checkEntrances checks only the maps asked for and survives a failed fetch', async () => {
  const pages = { 'yandex.uz': YANDEX_OK, '2gis.uz': TWO_GIS_WRONG }
  const fetchImpl = async url => ({ ok: true, text: async () => pages[new URL(url).hostname] })
  const results = await checkEntrances(['google', 'yandex', '2gis'], { fetchImpl })
  assert.deepEqual(results.map(r => [r.provider, r.status]), [['yandex', 'ok'], ['2gis', 'wrong']])
  const failing = await checkEntrances(['2gis'], { fetchImpl: async () => { throw new Error('offline') } })
  assert.equal(failing[0].status, 'unchecked')
  assert.match(formatEntranceReport(results), /2ГИС: WRONG/)
})

test('parseArgs accepts --skip-location', () => {
  assert.equal(parseArgs(['--skip-location']).skipLocation, true)
})
