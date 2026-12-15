import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { MAP_REPORTS, buildMapReportMessage, escapeHtml, googleReportFromDigest, menuLine, parseReportArgs } from '../scripts/maps-report.mjs'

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
  assert.deepEqual(parseReportArgs(['--provider=google', '--dry-run']), { provider: 'google', input: '', dryRun: true, force: false })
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
