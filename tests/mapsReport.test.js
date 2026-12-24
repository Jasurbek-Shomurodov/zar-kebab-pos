import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { MAP_REPORTS, buildMapReportMessage, escapeHtml, googleReportFromDigest, menuLine, parseReportArgs, parseYandexRating, ratingStatsFromReports } from '../scripts/maps-report.mjs'

const date = '14.12.2026'

test('every map the daily task loops has a report entry with a reviews link', () => {
  assert.deepEqual(Object.keys(MAP_REPORTS).sort(), ['2gis', 'google', 'tripadvisor', 'yandex'])
  for (const info of Object.values(MAP_REPORTS)) assert.match(info.reviewsUrl, /^https:\/\//)
})

test('a quiet day still produces a report: menu unchanged, no new reviews', () => {
  const message = buildMapReportMessage('tripadvisor', { menu: { status: 'unchanged', offers: 182 } }, { date })
  assert.equal(message, '🗺 <b>TripAdvisor · 14.12.2026</b>\n\nМеню: без изменений (182 блюда)\n\nОтзывы: новых нет')
})

test('replies and flagged reviews are listed, with what to improve and where to answer', () => {
  const message = buildMapReportMessage('2gis', {
    menu: { status: 'updated', offers: 181, added: 1, repriced: 2, lines: ['+ Fanta 0.5 L 24 000'] },
    replies: [{ author: 'Anna', stars: 5, text: 'Очень вкусно', reply: 'Спасибо, что выбрали Zar Kebab!' }],
    flagged: [{ author: 'Евгений', stars: 2, date: '13.12', text: 'Долго ждали', improve: 'скорость подачи в вечерние часы' }],
  }, { date })
  assert.match(message, /Меню: обновлено \(181 блюдо\): добавлено 1, новая цена 2/)
  assert.match(message, /\+ Fanta 0\.5 L 24 000/)
  assert.match(message, /✅ <b>Ответили на 1 отзыв<\/b>\n🟢 ⭐⭐⭐⭐⭐ Anna\n«Очень вкусно»\nНаш ответ: Спасибо, что выбрали Zar Kebab!/)
  assert.match(message, /⚠️ <b>Ждут ответа владельца: 1<\/b>\n🔴 2\/5 · Евгений · 13\.12\n«Долго ждали»\nЧто улучшить: скорость подачи в вечерние часы/)
  assert.match(message, /Ответить: https:\/\/account\.2gis\.com\/orgs\/70000001117461512\/reviews/)
})

test('review text is escaped for Telegram HTML and long text is clipped', () => {
  assert.equal(escapeHtml('<b>&'), '&lt;b&gt;&amp;')
  const message = buildMapReportMessage('yandex', { replies: [{ author: '<x>', stars: 5, text: 'a'.repeat(500) }] }, { date })
  assert.match(message, /&lt;x&gt;/)
  assert.doesNotMatch(message, /<x>/)
  assert.match(message, /a{299}…/)
  assert.ok(buildMapReportMessage('yandex', { replies: Array.from({ length: 40 }, () => ({ author: 'A', stars: 5, text: 'b'.repeat(300), reply: 'c'.repeat(300) })) }, { date }).length <= 4000)
})

test('a skipped or failed menu and a blocked cabinet say why', () => {
  assert.equal(menuLine({ status: 'skipped', note: 'черновик на проверке' }), 'Меню: пропущено (черновик на проверке)')
  assert.equal(menuLine({ status: 'failed', note: 'feed 500' }), 'Меню: не обновлено (feed 500)')
  assert.equal(menuLine(undefined), 'Меню: не проверялось')
  assert.match(buildMapReportMessage('yandex', { blocked: 'страница входа' }, { date }), /⛔ Не удалось проверить: страница входа/)
})

test('Google is built from the daily digest row: published replies and drafts awaiting the owner', () => {
  const report = googleReportFromDigest({
    menu: { mode: 'unchanged', items: 180 },
    reviews: { results: [
      { rating: 5, comment: 'Great', reply: 'Thank you from Zar Kebab', status: 'published' },
      { rating: 3, comment: 'Slow', reply: 'draft', status: 'awaiting_approval' },
      { rating: 5, comment: 'x', status: 'deferred' },
    ] },
  })
  assert.deepEqual(report.menu, { status: 'unchanged', offers: 180 })
  assert.equal(report.replies.length, 1)
  assert.equal(report.flagged[0].stars, 3)
  assert.equal(googleReportFromDigest(null).menu.status, 'failed')
  assert.equal(googleReportFromDigest({ menu: { error: 'quota' } }).menu.note, 'quota')
})

test('arguments: a known map is required, and every map but Google needs its day file', () => {
  assert.deepEqual(parseReportArgs(['--provider=google', '--dry-run']), { provider: 'google', input: '', dryRun: true, force: false, all: false, dir: '', card: true })
  assert.equal(parseReportArgs(['--provider=tripadvisor', '--input=day.json']).input, 'day.json')
  assert.throws(() => parseReportArgs(['--provider=yandex']), /--input/)
  assert.throws(() => parseReportArgs(['--provider=bing', '--input=x']), /--provider must be one of/)
  assert.throws(() => parseReportArgs(['--provider=yandex', '--input=x', '--send-all']), /Unknown argument/)
})

test('npm run maps:report runs the script', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(pkg.scripts['maps:report'], 'node scripts/maps-report.mjs')
})

test('a reviews-only report (menu: null) skips the menu line and shows our whole reply', () => {
  const reply = 'Спасибо! '.repeat(45)
  const message = buildMapReportMessage('2gis', { menu: null, replies: [{ author: 'Евгений Т', stars: 1, text: 'Холодный кофе', reply, improve: 'температура кофе' }] }, { date })
  assert.doesNotMatch(message, /Меню:/)
  assert.ok(message.startsWith('🗺 <b>2GIS · 14.12.2026</b>\n\n✅ <b>Ответили на 1 отзыв</b>\n🔴 ⭐ Евгений Т'))
  assert.ok(message.includes(`Наш ответ: ${reply.trim()}\nЧто улучшить: температура кофе`))
})

test('--all sends one message for every map, in map order, and says when a map was not checked', async () => {
  const { buildAllMapsMessages, readDayFiles } = await import('../scripts/maps-report.mjs')
  const messages = buildAllMapsMessages({
    google: { menu: { status: 'unchanged', offers: 147 }, replies: [] },
    yandex: { menu: { status: 'unchanged', offers: 188 }, replies: [{ author: 'Ann', stars: 5, text: 'Вкусно', reply: 'Спасибо!' }] },
    '2gis': { menu: { status: 'unchanged', offers: 173 } },
  }, { date: '2026-12-16' })
  assert.equal(messages.length, 1)
  const [message] = messages
  assert.match(message, /^🗺 <b>Карты Zar Kebab · 2026-12-16<\/b>/)
  const order = ['Google Maps', 'Яндекс Карты', '2GIS', 'TripAdvisor'].map(label => message.indexOf(`<b>${label}</b>`))
  assert.ok(order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1])), 'every map once, in order')
  assert.match(message, /Меню: без изменений \(188 блюд\)/)
  assert.match(message, /Наш ответ: Спасибо!/)
  assert.match(message, /<b>TripAdvisor<\/b>\n⛔ Не проверено: нет данных за сегодня$/)
  assert.equal(message.match(/🗺/g).length, 1, 'one header, not one per map')
  assert.deepEqual(readDayFiles('/nonexistent-dir'), {})
})

test('--all splits between maps only when Telegram\'s limit is passed', async () => {
  const { buildAllMapsMessages } = await import('../scripts/maps-report.mjs')
  const long = Array.from({ length: 6 }, (_, i) => ({ author: `G${i}`, stars: 5, text: 'x'.repeat(280), reply: 'y'.repeat(600) }))
  const messages = buildAllMapsMessages({ google: { menu: { status: 'unchanged' }, replies: long }, yandex: { menu: { status: 'unchanged' }, replies: long } }, { date: '2026-12-16' })
  assert.ok(messages.length >= 2)
  assert.ok(messages.every(message => message.length <= 4000))
  assert.match(messages[1], /\(продолжение\)/)
})

test('--all needs a folder', () => {
  assert.throws(() => parseReportArgs(['--all']), /--dir/)
  const args = parseReportArgs(['--all', '--dir=/tmp'])
  assert.equal(args.all, true)
  assert.equal(args.dir, '/tmp')
})

test('--all sends the ratings card unless --no-card', () => {
  assert.equal(parseReportArgs(['--all', '--dir=/tmp']).card, true)
  assert.equal(parseReportArgs(['--all', '--dir=/tmp', '--no-card']).card, false)
})

test('Yandex rating is read from the public org page data', () => {
  assert.deepEqual(parseYandexRating('x"ratingData":{"ratingCount":79,"ratingValue":4.9,"reviewCount":62}y'), { rating: 4.9, ratings: 79, reviews: 62 })
  assert.equal(parseYandexRating('<html>captcha</html>'), null)
})

test('card stats: day-file numbers win, new reviews come from the file or the rise since the last card', () => {
  const stats = ratingStatsFromReports(
    { '2gis': { stats: { rating: 4.3, ratings: 10, reviews: 8 } }, tripadvisor: { stats: { rating: 5, ratings: 6, reviews: 6, new: 1 } }, yandex: { menu: {} } },
    { google: { rating: 4.8, ratings: 291, reviews: 291 }, yandex: { rating: 5, ratings: 79, reviews: 62 } },
    { google: { reviews: 289 }, '2gis': { reviews: 9 }, tripadvisor: { reviews: 5 } },
  )
  assert.deepEqual(stats.google, { rating: 4.8, ratings: 291, reviews: 291, new: 2 })
  assert.equal(stats.yandex.new, 0, 'no earlier state: no guessed rise')
  assert.equal(stats['2gis'].new, 0, 'a drop (removed review) never counts as negative')
  assert.equal(stats.tripadvisor.new, 1)
  assert.equal(ratingStatsFromReports({}, {}, {}).google, undefined)
})

test('the card gets each map menu status, reviews go as their own messages, the caption links waiting reviews', async () => {
  const { cardMapsFromReports, dailyCardCaption, buildReviewMessages } = await import('../scripts/maps-report.mjs')
  const reports = {
    google: { menu: { status: 'unchanged', offers: 143 }, replies: [{ author: 'Anna', stars: 5, text: 'Отлично', reply: 'Спасибо!' }] },
    yandex: { menu: { status: 'updated', offers: 186, added: 1, lines: ['+ Fanta'] }, flagged: [{ author: 'Евгений', stars: 2, text: 'Долго' }] },
    '2gis': { menu: { status: 'unchanged', offers: 170 }, replies: [], flagged: [] },
    tripadvisor: { menu: null, replies: [] },
    unknown: { menu: { status: 'unchanged' } },
  }
  const maps = cardMapsFromReports(reports)
  assert.deepEqual(Object.keys(maps), ['google', 'yandex', '2gis', 'tripadvisor'])
  assert.equal(maps.google.menu, 'Меню: без изменений (143 блюда)')
  assert.equal(maps.google.replies, undefined)
  assert.equal(maps.yandex.menuChanged, true)
  assert.deepEqual(maps.yandex.menuLines, ['+ Fanta'])
  assert.equal(maps.tripadvisor.menu, '')
  const [message, ...rest] = buildReviewMessages(reports, { date: '2026-12-24' })
  assert.equal(rest.length, 0)
  for (const part of ['Отзывы на картах · 2026-12-24', 'Google Maps', '«Отлично»', 'Наш ответ: Спасибо!', 'Яндекс Карты', 'Ждут ответа владельца: 1']) assert.ok(message.includes(part), part)
  assert.doesNotMatch(message, /Меню|2GIS|TripAdvisor/)
  assert.deepEqual(buildReviewMessages({ google: { menu: { status: 'unchanged' }, replies: [] } }), [])
  const caption = dailyCardCaption('⭐ base', { yandex: { flagged: [{}] }, google: { flagged: [] } })
  assert.equal(caption, `⭐ base\nОтветить (Яндекс Карты): ${MAP_REPORTS.yandex.reviewsUrl}`)
})

test('review messages split only between whole reviews, so long days lose none', async () => {
  const { buildReviewMessages, withoutReviews, buildAllMapsMessages } = await import('../scripts/maps-report.mjs')
  const long = Array.from({ length: 6 }, (_, i) => ({ author: `Гость ${i}`, stars: 2, text: 'т'.repeat(300), reply: `ответ ${i} & ${'о'.repeat(990)}`, improve: 'у'.repeat(200) }))
  const reports = { yandex: { menu: { status: 'unchanged' }, replies: long, flagged: [{ author: 'Ева', stars: 1, text: 'плохо' }] } }
  const messages = buildReviewMessages(reports, { date: '2026-12-24' })
  assert.ok(messages.length > 1)
  for (const message of messages) {
    assert.ok(message.length <= 4000, `${message.length}`)
    assert.equal((message.match(/<b>/g) || []).length, (message.match(/<\/b>/g) || []).length)
    assert.doesNotMatch(message, /сокращено/)
  }
  const all = messages.join('\n')
  for (let i = 0; i < 6; i += 1) assert.ok(all.includes(`ответ ${i} &amp; `), `review ${i}`)
  assert.ok(all.includes('Ждут ответа владельца: 1') && all.includes('Ответить: https://yandex.ru/sprav/'))
  const fallback = buildAllMapsMessages(withoutReviews(reports), { date: '2026-12-24' }).join('\n')
  assert.match(fallback, /Отзывы: отправлены отдельными сообщениями выше/)
  assert.doesNotMatch(fallback, /Наш ответ/)
})
