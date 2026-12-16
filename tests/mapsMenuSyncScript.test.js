import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  MAX_DESCRIPTION, buildReport, buildTeamCaption, buildTeamMessage, diffOffers, hasChanges, formatReport, parseArgs, parseOffers,
  tashkentDate, trimDescriptions, trimText, twoGisOffers, PROVIDERS, PROVIDER_INFO, contentHash, formatSyncedAt, isUpToDate, recordSync,
  googleStatusFromDigest, googleReviewsNote, FILE_MAPS, TRIPADVISOR_OUT, TRIPADVISOR_PDF, tripAdvisorUploadSteps,
} from '../scripts/maps-menu-sync.mjs'
import { buildMapsSyncImageSvg, wrapLine } from '../api/telegram/_lib/mapsMenuSyncImage.js'

const offer = (id, name, price, description = '') => [
  `      <offer id="${id}">`,
  `        <name>${name}</name>`,
  `        <price>${price}</price>`,
  description && `        <description>${description}</description>`,
  '      </offer>',
].filter(Boolean).join('\n')

test('parseOffers reads ids, decoded names and prices', () => {
  const yml = [offer('zk-beef', 'Шашлык &amp; лук', 35000), offer('cola-1l', 'Кока-Кола 1L', 25000)].join('\n')
  assert.deepEqual(parseOffers(yml), [
    { id: 'zk-beef', name: 'Шашлык & лук', price: 35000 },
    { id: 'cola-1l', name: 'Кока-Кола 1L', price: 25000 },
  ])
})

test('diffOffers keys by offer id so renames and reprices are single changes', () => {
  const before = [
    { id: 'a', name: 'Плов', price: 40000 },
    { id: 'b', name: 'Вода', price: 5000 },
    { id: 'c', name: 'Чай', price: 8000 },
  ]
  const after = [
    { id: 'a', name: 'Плов', price: 45000 },
    { id: 'c', name: 'Чай зелёный', price: 8000 },
    { id: 'd', name: 'Самса', price: 12000 },
  ]
  const diff = diffOffers(before, after)
  assert.deepEqual(diff.added.map(row => row.id), ['d'])
  assert.deepEqual(diff.removed.map(row => row.id), ['b'])
  assert.deepEqual(diff.repriced, [{ id: 'a', name: 'Плов', from: 40000, to: 45000 }])
  assert.deepEqual(diff.renamed, [{ id: 'c', from: 'Чай', to: 'Чай зелёный' }])
  const report = formatReport(diff)
  assert.match(report, /\+ Самса — 12 000 сум/)
  assert.match(report, /~ Плов: 40 000 сум → 45 000 сум/)
  assert.equal(formatReport(diffOffers(after, after)), 'No menu changes since the last upload.')
})

test('long descriptions are cut at a word boundary within the Yandex limit', () => {
  const long = `${'слово '.repeat(80)}конец`
  const short = trimText(long)
  assert.ok([...short].length <= MAX_DESCRIPTION)
  assert.ok(short.endsWith('…'))
  assert.doesNotMatch(short, /\s…$/)
  assert.equal(trimText('коротко'), 'коротко')
})

test('trimDescriptions measures decoded text and re-encodes the result', () => {
  const longText = `Говядина &amp; лук ${'на углях '.repeat(40)}`
  const yml = [offer('a', 'A', 1, longText), offer('b', 'B', 2, 'Говядина &amp; лук')].join('\n')
  const { yml: output, trimmed } = trimDescriptions(yml)
  assert.equal(trimmed, 1)
  assert.match(output, /<description>Говядина &amp; лук на углях/)
  assert.match(output, /<description>Говядина &amp; лук<\/description>/)
  for (const [, raw] of output.matchAll(/<description>([\s\S]*?)<\/description>/g)) {
    assert.ok([...raw.replace(/&amp;/g, '&')].length <= MAX_DESCRIPTION)
  }
})

test('the last uploaded file already fits the description limit', () => {
  const yml = readFileSync(new URL('../deliverables/yandex-menu-regular.yml', import.meta.url), 'utf8')
  assert.ok(parseOffers(yml).length > 0)
  assert.equal(trimDescriptions(yml).trimmed, 0)
})

test('parseArgs accepts the documented options only', () => {
  const defaults = { notes: [], image: '', text: false, skipLocation: false, noTeam: false, force: false, providers: ['google', 'yandex', '2gis', 'tripadvisor'] }
  assert.deepEqual(parseArgs([]), { fromDb: false, dryRun: false, uploaded: false, out: 'deliverables/yandex-menu-regular.yml', ...defaults })
  assert.deepEqual(parseArgs(['--from-db', '--dry-run', '--uploaded', '--out=/tmp/x.yml']), { fromDb: true, dryRun: true, uploaded: true, out: '/tmp/x.yml', ...defaults })
  assert.throws(() => parseArgs(['--forse']), /Unknown option/)
  assert.equal(parseArgs(['--uploaded', '--no-team']).noTeam, true)
  assert.deepEqual(parseArgs(['--provider=2gis']).providers, ['2gis'])
  assert.deepEqual(parseArgs(['--provider=Yandex']).providers, ['yandex'])
  assert.deepEqual(parseArgs(['--provider=all']).providers, ['google', 'yandex', '2gis', 'tripadvisor'])
  assert.deepEqual(parseArgs(['--provider=2gis,yandex']).providers, ['yandex', '2gis'])
  assert.deepEqual(parseArgs(['--provider=google']).providers, ['google'])
  assert.equal(parseArgs(['--force']).force, true)
  assert.deepEqual(parseArgs(['--provider=TripAdvisor']).providers, ['tripadvisor'])
  assert.deepEqual(parseArgs(['--provider=tripadvisor,yandex']).providers, ['yandex', 'tripadvisor'])
  assert.throws(() => parseArgs(['--provider=foursquare']), /Unknown provider/)
})

test('npm run maps:menu runs the sync script and yandex:menu stays an alias for the scheduled task', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(pkg.scripts['maps:menu'], 'node scripts/maps-menu-sync.mjs')
  assert.equal(pkg.scripts['yandex:menu'], pkg.scripts['maps:menu'])
})

test('2GIS CSV offers feed the same diff and the report keeps one tile per map', () => {
  const before = twoGisOffers('name;price;id\nПлов;40000;a1\n"Сет ""Пельмени""";55000;b2\n')
  const after = twoGisOffers('name;price;id\nПлов;45000;a1\n')
  assert.deepEqual(before[1], { id: 'b2', name: 'Сет "Пельмени"', price: 55000 })
  const diff = diffOffers(before, after)
  const empty = { added: [], removed: [], repriced: [], renamed: [] }
  const report = buildReport([
    { provider: 'yandex', label: 'Яндекс Карты', offers: 179, previous: 179, diff: empty },
    { provider: '2gis', label: '2ГИС', offers: after.length, previous: before.length, diff },
  ], ['note'])
  assert.deepEqual(report.maps.map(map => map.label), ['Яндекс Карты', '2ГИС'])
  assert.equal(report.diff, empty, 'the Yandex diff is the menu diff')
  const twoGisOnly = buildReport([{ provider: '2gis', label: '2ГИС', offers: 1, previous: 2, diff }])
  assert.equal(twoGisOnly.diff.removed[0].name, 'Сет "Пельмени"')
})

test('the Team group report is Russian, escaped and lists every change', () => {
  const diff = {
    added: [{ id: 'd', name: 'Самса <новая>', price: 12000 }],
    removed: [{ id: 'b', name: 'Вода', price: 5000 }],
    repriced: [{ id: 'a', name: 'Плов', from: 40000, to: 45000 }],
    renamed: [{ id: 'c', from: 'Чай', to: 'Чай зелёный' }],
  }
  const text = buildTeamMessage(diff, 179)
  assert.match(text, /^🗺 <b>Меню Zar Kebab обновлено в Яндекс Картах<\/b>/)
  assert.match(text, /Позиций в прайс-листе: 179/)
  assert.match(text, /➕ Самса &lt;новая&gt; — 12 000 сум/)
  assert.match(text, /➖ Вода — 5 000 сум/)
  assert.match(text, /💰 Плов: 40 000 сум → 45 000 сум/)
  assert.match(text, /✏️ Чай → Чай зелёный/)
  assert.ok(hasChanges(diff))
})

test('an unchanged upload still reports, and long reports fit one Telegram message', () => {
  const empty = { added: [], removed: [], repriced: [], renamed: [] }
  assert.match(buildTeamMessage(empty, 179), /Изменений в меню нет\./)
  assert.equal(hasChanges(empty), false)
  const many = { ...empty, added: Array.from({ length: 300 }, (_, i) => ({ id: String(i), name: `Блюдо номер ${i}`, price: 10000 })) }
  const text = buildTeamMessage(many, 300)
  assert.ok(text.length <= 4000)
  assert.match(text, /…и ещё изменения/)
})

test('parseArgs collects report notes, the image path and the text fallback', () => {
  const args = parseArgs(['--uploaded', '--note=Все отзывы с ответом', '--note= Профиль проверен ', '--image=out.png', '--text'])
  assert.equal(args.uploaded, true)
  assert.deepEqual(args.notes, ['Все отзывы с ответом', 'Профиль проверен'])
  assert.equal(args.image, 'out.png')
  assert.equal(args.text, true)
})

test('buildTeamCaption counts the changes and tashkentDate uses the Tashkent business day', () => {
  const diff = { added: [{}], removed: [{}, {}], repriced: [], renamed: [] }
  const caption = buildTeamCaption(diff, [
    { label: 'Google Maps', offers: 140, status: 'обновлено сегодня в 04:20' },
    { label: 'Яндекс Карты', offers: 177 }, { label: '2ГИС', offers: 164 },
  ])
  assert.match(caption, /Google Maps: 140 \(обновлено сегодня в 04:20\)\nЯндекс Карты: 177\n2ГИС: 164\nудалено 2, добавлено 1$/)
  assert.match(buildTeamCaption({ added: [], removed: [], repriced: [], renamed: [] }, 179), /Яндекс Карты: 179\nИзменений в меню нет/)
  assert.equal(tashkentDate(new Date('2026-11-25T19:30:00Z')), '2026-11-26')
})

test('maps sync image lists changes and notes in Russian, escaped, with public data only', () => {
  const diff = {
    added: [{ id: 'a', name: 'Самса & чай', price: 12000 }],
    removed: [{ id: 'b', name: 'Окрошка', price: 25000 }],
    repriced: [{ id: 'c', name: 'Плов', from: 40000, to: 45000 }],
    renamed: [],
  }
  const maps = [{ label: 'Яндекс Карты', offers: 179, previous: 179 }, { label: '2ГИС', offers: 166, previous: 168 }]
  const svg = buildMapsSyncImageSvg({ diff, maps, date: '2026-11-26', notes: ['Все отзывы с ответом'] })
  assert.match(svg, /ZAR KEBAB · ЯНДЕКС КАРТЫ · 2ГИС/)
  assert.match(svg, />179</)
  assert.match(svg, />166 \(–2\)</)
  assert.doesNotMatch(svg, /\u2212/)
  assert.match(svg, /Меню обновлено/)
  assert.match(svg, /УДАЛЕНО \(1\)/)
  assert.match(svg, /Окрошка — 25 000 сум/)
  assert.match(svg, /Самса &amp; чай/)
  assert.match(svg, /Плов: 40 000 сум → 45 000 сум/)
  assert.match(svg, /ОТЗЫВЫ И ПРОФИЛЬ/)
  assert.doesNotMatch(svg, /НОВОЕ НАЗВАНИЕ|себестоим|cost/i)
  const empty = buildMapsSyncImageSvg({ diff: { added: [], removed: [], repriced: [], renamed: [] }, maps: [{ label: '2ГИС', offers: 5, previous: 5 }], date: '2026-11-26' })
  assert.match(empty, /Изменений в меню нет\./)
  assert.match(empty, /Меню проверено/)
})

test('wrapLine keeps long dish names on several lines without cutting words', () => {
  const lines = wrapLine('Очень длинное название блюда '.repeat(4), 30)
  assert.ok(lines.length > 1)
  assert.ok(lines.every(line => [...line].length <= 30))
})

test('every map has a label and a mode, and every file-fed map has a committed baseline', () => {
  assert.deepEqual(PROVIDERS, ['google', 'yandex', '2gis', 'tripadvisor'])
  assert.deepEqual(PROVIDER_INFO.tripadvisor, { label: 'TripAdvisor', mode: 'upload' })
  for (const key of PROVIDERS) {
    assert.ok(PROVIDER_INFO[key].label)
    assert.ok(['api', 'upload', 'link'].includes(PROVIDER_INFO[key].mode))
    if (PROVIDER_INFO[key].mode !== 'api') assert.ok(FILE_MAPS[key]?.path && FILE_MAPS[key]?.parse, key)
  }
})

test('TripAdvisor: the JSON baseline feeds the shared diff and the run prints the upload steps', () => {
  assert.equal(TRIPADVISOR_OUT, 'deliverables/tripadvisor-menu.json')
  assert.equal(TRIPADVISOR_PDF, 'deliverables/tripadvisor-menu.pdf')
  const menu = items => JSON.stringify({ sections: [{ name: 'Kebab', items }] })
  const before = FILE_MAPS.tripadvisor.parse(menu([{ id: 'a', name: 'Beef kebab', price: 42000 }, { id: 'b', name: 'Tea', price: 10000 }]))
  const after = FILE_MAPS.tripadvisor.parse(menu([{ id: 'a', name: 'Beef kebab', price: 48000 }]))
  const diff = diffOffers(before, after)
  assert.deepEqual(diff.repriced, [{ id: 'a', name: 'Beef kebab', from: 42000, to: 48000 }])
  assert.deepEqual(diff.removed.map(row => row.id), ['b'])
  assert.deepEqual(FILE_MAPS.tripadvisor.parse('not json'), [])
  assert.equal(contentHash(menu([])), contentHash(menu([])), 'the baseline has no build date')
  const steps = tripAdvisorUploadSteps('/x/tripadvisor-menu.pdf')
  assert.match(steps, /tripadvisor\.com\/menu\?locationId=34843209/)
  assert.match(steps, /Upload menu[\s\S]*Zar Kebab – Main Menu[\s\S]*\/x\/tripadvisor-menu\.pdf[\s\S]*Review the draft[\s\S]*Publish/)
})

test('the report image fits four map tiles, TripAdvisor included', () => {
  const empty = { added: [], removed: [], repriced: [], renamed: [] }
  const maps = [
    { label: 'Google Maps', offers: 139, previous: 139 }, { label: 'Яндекс Карты', offers: 181, previous: 179 },
    { label: '2ГИС', offers: 166, previous: 166 }, { label: 'TripAdvisor', offers: 175, previous: 0, status: 'ждёт обновления' },
  ]
  const svg = buildMapsSyncImageSvg({ diff: empty, maps, date: '2026-12-11' })
  assert.match(svg, /font-size="17"[^>]*>ZAR KEBAB · GOOGLE MAPS · ЯНДЕКС КАРТЫ · 2ГИС · TRIPADVISOR</)
  assert.match(svg, />TripAdvisor</)
  assert.match(svg, /font-size="36" font-weight="700" fill="#2a1d14">181 \(\+2\)</)
})

test('the state file skips a map only when it already holds this exact menu', () => {
  const a = '<yml_catalog date="2026-11-26T04:00:00+00:00"><offer id="1"/></yml_catalog>'
  const b = '<yml_catalog date="2026-11-27T04:00:00+00:00"><offer id="1"/></yml_catalog>'
  assert.equal(contentHash(a), contentHash(b), 'the catalog date is not a menu change')
  assert.notEqual(contentHash(a), contentHash(a.replace('id="1"', 'id="2"')))
  const state = recordSync({}, 'yandex', { hash: contentHash(a), offers: 1, at: '2026-11-27T04:15:00.000Z' })
  assert.deepEqual(state.yandex, { syncedAt: '2026-11-27T04:15:00.000Z', hash: contentHash(a), offers: 1 })
  assert.equal(isUpToDate(state.yandex, contentHash(b)), true)
  assert.equal(isUpToDate(state.yandex, contentHash('other')), false)
  assert.equal(isUpToDate(undefined, contentHash(a)), false)
})

test('formatSyncedAt speaks Tashkent time, today or a date', () => {
  const now = new Date('2026-11-27T07:00:00Z')
  assert.equal(formatSyncedAt('2026-11-26T23:20:00Z', now), 'сегодня в 04:20')
  assert.equal(formatSyncedAt('2026-11-26T04:15:00Z', now), '26 ноября в 09:15')
  assert.equal(formatSyncedAt('', now), '')
  assert.equal(formatSyncedAt('nope', now), '')
})

test("Google counts as synced only when today's cron run published or found no change", () => {
  assert.deepEqual(googleStatusFromDigest({ menu: { mode: 'published', items: 140, syncedAt: '2026-11-26T23:20:00Z' }, updated_at: 'x' }),
    { synced: true, mode: 'published', syncedAt: '2026-11-26T23:20:00Z', offers: 140 })
  assert.equal(googleStatusFromDigest({ menu: { mode: 'unchanged', items: 1 }, updated_at: '2026-11-26T23:21:00Z' }).syncedAt, '2026-11-26T23:21:00Z')
  assert.equal(googleStatusFromDigest({ menu: { error: 'quota' } }).synced, false)
  assert.equal(googleStatusFromDigest(null).synced, false)
})

test('googleReviewsNote sums up the day\'s Google review replies for the report', () => {
  const results = [{ status: 'published' }, { status: 'published' }, { status: 'awaiting_approval' }, { status: 'deferred' }]
  assert.equal(googleReviewsNote({ results }), 'Google отзывы: ответили на 2, 1 ждут ответа владельца, 1 отложено')
  assert.equal(googleReviewsNote({ results: [] }), 'Google отзывы: новых нет')
  assert.equal(googleReviewsNote(null), '')
  assert.match(googleReviewsNote({ error: 'quota' }), /ошибка/)
})
