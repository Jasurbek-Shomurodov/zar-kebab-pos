import test from 'node:test'
import assert from 'node:assert/strict'
import { buildMapsRatingsCardSvg, ratingCardCaption, ratingTotals, validStats } from '../api/telegram/_lib/mapsRatingsCardImage.js'

const stats = {
  google: { rating: 4.8, ratings: 289, reviews: 289, new: 2 },
  yandex: { rating: 5, ratings: 79, reviews: 62, new: 1 },
  '2gis': { rating: 4.3, ratings: 10, reviews: 8, new: 0 },
  tripadvisor: { rating: 5, ratings: 6, reviews: 6, new: 0 },
}

test('totals weight the average by each map\'s ratings and add up new reviews', () => {
  const totals = ratingTotals(stats)
  assert.equal(totals.ratings, 384)
  assert.equal(totals.reviews, 365)
  assert.equal(totals.new, 3)
  assert.equal(totals.maps, 4)
  assert.ok(Math.abs(totals.average - 1855.2 / 384) < 1e-9)
})

test('a map without usable numbers is left out of the totals and shown as no data', () => {
  assert.equal(validStats({ rating: 0, ratings: 5 }), null)
  assert.equal(validStats(undefined), null)
  const partial = { ...stats, tripadvisor: undefined }
  assert.equal(ratingTotals(partial).maps, 3)
  assert.match(buildMapsRatingsCardSvg({ stats: partial, date: '21 декабря' }), /нет данных сегодня/)
})

test('the card shows every map, the totals and the daily goal, escaped as SVG text', () => {
  const svg = buildMapsRatingsCardSvg({ stats, date: '21 декабря' })
  for (const label of ['Google', 'Яндекс', '2ГИС', 'TripAdvisor', 'Сегодня +3 отзыва!', '384', '4,8', '79 оценок · 62 отзыва', 'Цель на сегодня: +2 отзыва']) assert.ok(svg.includes(label), label)
  assert.doesNotMatch(svg, /cost|себестоим/i)
})

test('caption names the maps with new reviews and a quiet day says so', () => {
  assert.equal(ratingCardCaption(stats, '21 декабря'), '⭐ Zar Kebab: отзывы на картах · 21 декабря. Новых: +3 (Google +2, Яндекс +1). Средний рейтинг 4,8 · 384 оценки. Цель на сегодня: +2 отзыва!')
  assert.match(ratingCardCaption({ google: { ...stats.google, new: 0 } }), /Новых отзывов пока нет\./)
})

test('with the day\'s map data the card shows each menu status but no review text', async () => {
  const { wrapText } = await import('../api/telegram/_lib/mapsRatingsCardImage.js')
  const maps = {
    google: { menu: 'Меню: без изменений (143 блюда)' },
    yandex: { menu: 'Меню: обновлено (186 блюд): добавлено 1', menuChanged: true, menuLines: ['+ Fanta 0.5 L 24 000'] },
    '2gis': { menu: 'Меню: без изменений (170 блюд)', blocked: 'страница входа & капча' },
  }
  const svg = buildMapsRatingsCardSvg({ stats, date: '24 декабря', maps })
  for (const label of ['Меню на картах', 'Без изменений (143 блюда)', 'Обновлено (186 блюд): добавлено 1', '+ Fanta 0.5 L 24 000', 'Не удалось проверить: страница входа &amp; капча', 'Не проверено: нет данных за сегодня']) assert.ok(svg.includes(label), label)
  assert.doesNotMatch(svg, /Наш ответ|Ответили на/)
  const lines = wrapText('слово '.repeat(200), 22, 900, 3)
  assert.equal(lines.length, 3)
  assert.ok(lines[2].endsWith('…'))
  assert.deepEqual(wrapText('коротко', 22, 900), ['коротко'])
})

test('the menu section closes the card, after the goal', () => {
  const svg = buildMapsRatingsCardSvg({ stats, date: '24 декабря', maps: { google: { menu: 'Меню: без изменений (143 блюда)' } } })
  assert.ok(svg.indexOf('Меню на картах') > svg.indexOf('Вместе сделаем Zar Kebab №1 на картах!'))
  assert.doesNotMatch(buildMapsRatingsCardSvg({ stats }), /Меню на картах/)
})
